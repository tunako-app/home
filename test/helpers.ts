import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OpenFgaClient } from '@openfga/sdk';
import {
  type AppId,
  buildEvent,
  Db,
  type EventType,
  Fga,
  Nats,
  subjectForType,
  TUNAKO_CONFIG,
  type TunakoConfig,
  TunakoModule,
  type Tuple,
} from '@tunako/nest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { HomeCards } from '../src/cards';
import { AUDIT_DURABLE, BACKUP_DURABLE, DEPARTED_DURABLE, PRIVACY_DURABLE } from '../src/consumers';
import { HomeModule } from '../src/home.module';

// Real Postgres, NATS JetStream and OpenFGA (`npm run stack:services` in the platform repository). A test
// owns what it creates: a database, a stream, an OpenFGA store, all thrown away at the end, so tests never
// touch what the running stack uses. Same pattern as services/hub/test/helpers.ts.
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres';
const FGA_URL = process.env.TEST_OPENFGA_URL ?? 'http://127.0.0.1:5180';
const PLATFORM = process.env.PLATFORM_DIR ?? join(__dirname, '..', '..', 'platform');
const MODEL = JSON.parse(readFileSync(join(PLATFORM, 'stack/openfga/model.json'), 'utf8'), (_k, v) =>
  v === null ? undefined : v,
);

export const waitFor = async (cond: () => Promise<boolean> | boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('waitFor timed out');
};

export type TestHome = Awaited<ReturnType<typeof startHome>>;

/** A tiny stand-in for another app's `/api/todo`: answers what the test gives it and records the token it saw. */
export async function fakeApp(answer: (auth: string | undefined) => { status: number; body?: unknown }) {
  const seen: Array<string | undefined> = [];
  const server: Server = createServer((req, res) => {
    seen.push(req.headers.authorization);
    const { status, body } = answer(req.headers.authorization);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seen,
    close: () => new Promise((r) => server.close(r)),
  };
}

/** Home as a real HTTP server on a free port, with its own database, stream and OpenFGA store. */
export async function startHome(opts: { enabled?: AppId[]; appUrls?: Record<string, string> } = {}) {
  const id = randomBytes(4).toString('hex');
  const dbName = `home_test_${id}`;
  const storeName = `home-test-${id}`;

  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const fgaAdmin = new OpenFgaClient({ apiUrl: FGA_URL });
  const storeId = (await fgaAdmin.createStore({ name: storeName })).id;
  await new OpenFgaClient({ apiUrl: FGA_URL, storeId }).writeAuthorizationModel(MODEL);

  // Tunako ID stand-in: a JWKS endpoint and a key to sign tokens with.
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const jwks: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));

  const m = await Test.createTestingModule({
    imports: [
      TunakoModule.forRoot({
        app: 'home',
        migrationsDir: join(__dirname, '..', 'migrations'),
        cards: HomeCards,
        config: {
          databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
          natsStream: `TEST_${id}`,
          natsSubjectPrefix: `tunakotest${id}`,
          openfgaUrl: FGA_URL,
          openfgaStoreName: storeName,
          oidcJwksUrl: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`,
          relay: false,
          ...(opts.enabled ? { enabledApps: opts.enabled } : {}),
        },
      }),
      HomeModule,
    ],
  }).compile();
  const app: INestApplication = m.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['config.json'] });
  const cfg = app.get<TunakoConfig>(TUNAKO_CONFIG);
  Object.assign(cfg.appUrls, opts.appUrls ?? {});
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  const nats = app.get(Nats);
  const fga = app.get(Fga);
  const db = app.get(Db);
  const token = (userId: string) =>
    new SignJWT({ name: userId, org: 'acme' })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(cfg.oidcIssuer)
      .setAudience(cfg.oidcResource)
      .setSubject(userId)
      .setExpirationTime('10m')
      .sign(privateKey);
  return {
    app,
    url,
    cfg,
    db,
    nats,
    fga,
    token,
    /** `fetch` as `userId`; the JSON body (or null) comes back with the status. */
    async call(userId: string, method: string, path: string, body?: unknown) {
      const res = await fetch(`${url}${path}`, {
        method,
        headers: { Authorization: `Bearer ${await token(userId)}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    async grant(t: Tuple[]) {
      await fga.write(t);
    },
    event<T extends EventType>(type: T, subject: string, data: never, actor = 'system') {
      return buildEvent({ org: 'acme', app: type.split('.')[2], type, subject, actor, data });
    },
    async publish(event: ReturnType<typeof buildEvent>) {
      const { js } = await nats.ready();
      await js.publish(subjectForType(event.type, cfg.natsSubjectPrefix), JSON.stringify(event), {
        msgID: event.id,
      });
    },
    /** The four durables have handled everything published so far. */
    async drained() {
      const { jsm } = await nats.ready();
      const last = (await jsm.streams.info(cfg.natsStream)).state.last_seq;
      await waitFor(async () => {
        const infos = await Promise.all(
          [AUDIT_DURABLE, PRIVACY_DURABLE, BACKUP_DURABLE, DEPARTED_DURABLE].map((d) =>
            jsm.consumers.info(cfg.natsStream, d),
          ),
        );
        return (
          infos.every((i) => i.num_pending === 0 && i.num_ack_pending === 0) &&
          infos[0].delivered.stream_seq >= last
        );
      });
    },
    async stop() {
      await app.close();
      await new Promise((r) => jwks.close(r));
      await new OpenFgaClient({ apiUrl: FGA_URL, storeId }).deleteStore();
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await a.end();
    },
  };
}

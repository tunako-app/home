import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { APP_IDS } from '@tunako/contracts';
import { Apps, type AuthUser, Db, Outbox, TUNAKO_CONFIG, type TunakoConfig } from '@tunako/nest';
import type { PoolClient } from 'pg';
import { Journal } from './journal';
import { bad, isObject } from './validate';
import { Who } from './who';

export interface PrivacyRequest {
  id: string;
  urn: string;
  kind: 'access' | 'erasure';
  subjectUserId: string;
  status: 'collecting' | 'ready' | 'closed';
  note: string | null;
  createdBy: string;
  createdAt: string;
  closedAt: string | null;
  collection: Array<{ app: string; status: string; summary: string | null; exportFileUrn: string | null }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The privacy request queue. Opening one publishes `home.privacy.requested`; every app enabled at that
 * moment starts `pending` and flips when its `<app>.privacy.reported` arrives (consumers.ts). `ready`
 * means nobody is pending any more (a failed or partial answer counts as an answer: the admin reads it).
 * Home answers for itself in the same transaction, since its data (pins, layout, preferences, push
 * subscriptions) is in its own database.
 */
@Injectable()
export class Privacy {
  constructor(
    private readonly db: Db,
    private readonly outbox: Outbox,
    private readonly apps: Apps,
    private readonly journal: Journal,
    private readonly who: Who,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  private urn(id: string) {
    return `urn:tunako:${this.cfg.org}:home:request:${id}`;
  }

  async open(user: AuthUser, body: unknown): Promise<PrivacyRequest> {
    if (!isObject(body)) return bad('body must be an object');
    const { kind, subjectUserId, note } = body;
    if (kind !== 'access' && kind !== 'erasure') bad('kind must be access or erasure');
    if (typeof subjectUserId !== 'string' || !subjectUserId) bad('subjectUserId is required');
    if (note !== undefined && typeof note !== 'string') bad('note must be a text');
    if (!(await this.who.isMember(subjectUserId as string))) throw new BadRequestException('Unknown user');
    const id = randomUUID();
    await this.db.tx(async (c) => {
      await c.query(
        'INSERT INTO privacy_requests (id, kind, subject_user_id, note, created_by) VALUES ($1, $2, $3, $4, $5)',
        [id, kind, subjectUserId, note ?? null, user.id],
      );
      const home = await this.answerForHome(c, kind as string, subjectUserId as string);
      for (const app of APP_IDS) {
        const [status, summary] =
          app === 'home'
            ? ['done', home]
            : this.apps.isEnabled(app)
              ? ['pending', null]
              : ['not-enabled', null];
        await c.query(
          'INSERT INTO privacy_collection (request_id, app, status, summary) VALUES ($1, $2, $3, $4)',
          [id, app, status, summary],
        );
      }
      await this.settle(c, id);
      // Same transaction as the request: either both exist or neither does.
      await this.outbox.add(
        c,
        'app.tunako.home.privacy.requested',
        this.urn(id),
        {
          requestUrn: this.urn(id),
          kind: kind as 'access' | 'erasure',
          subjectUserId: subjectUserId as string,
          refs: [],
        },
        user.id,
      );
    });
    return this.get(id);
  }

  /** Access: say what Home holds. Erasure: erase it now. */
  private async answerForHome(c: PoolClient, kind: string, userId: string): Promise<string> {
    const tables = ['pins', 'layouts', 'notification_prefs', 'push_subscriptions'];
    const counts: string[] = [];
    for (const t of tables) {
      const q =
        kind === 'erasure' ? `DELETE FROM ${t} WHERE user_id = $1` : `SELECT 1 FROM ${t} WHERE user_id = $1`;
      const { rowCount } = await c.query(q, [userId]);
      counts.push(`${t.replace('_', ' ')}: ${rowCount ?? 0}`);
    }
    return `${kind === 'erasure' ? 'Erased' : 'Holds'} ${counts.join(', ')}`;
  }

  /** collecting -> ready once nobody is pending. */
  async settle(c: Pick<PoolClient, 'query'>, id: string): Promise<void> {
    await c.query(
      `UPDATE privacy_requests SET status = 'ready'
       WHERE id = $1 AND status = 'collecting'
         AND NOT EXISTS (SELECT 1 FROM privacy_collection WHERE request_id = $1 AND status = 'pending')`,
      [id],
    );
  }

  /** An app's answer. Unknown request ids and apps that were not enabled at opening are ignored. */
  async reported(
    c: PoolClient,
    app: string,
    d: { requestUrn: string; status: string; summary: string; exportFileUrn: string | null },
  ): Promise<void> {
    const id = d.requestUrn.split(':').pop() ?? '';
    if (!UUID.test(id)) return;
    await c.query(
      `UPDATE privacy_collection SET status = $3, summary = $4, export_file_urn = $5
       WHERE request_id = $1 AND app = $2 AND status <> 'not-enabled'`,
      [id, app, d.status, d.summary, d.exportFileUrn],
    );
    await this.settle(c, id);
  }

  async list(status?: string): Promise<PrivacyRequest[]> {
    if (status !== undefined && !['collecting', 'ready', 'closed'].includes(status)) bad('unknown status');
    const { rows } = await this.db.query<{ id: string }>(
      'SELECT id FROM privacy_requests WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC, id',
      [status ?? null],
    );
    return Promise.all(rows.map((r) => this.get(r.id)));
  }

  async get(id: string): Promise<PrivacyRequest> {
    if (!UUID.test(id)) throw new NotFoundException('Unknown request');
    const { rows } = await this.db.query(
      `SELECT id, kind, subject_user_id, status, note, created_by, created_at, closed_at
       FROM privacy_requests WHERE id = $1`,
      [id],
    );
    const r = rows[0];
    if (!r) throw new NotFoundException('Unknown request');
    const col = await this.db.query(
      'SELECT app, status, summary, export_file_urn FROM privacy_collection WHERE request_id = $1',
      [id],
    );
    const order = (a: string) => APP_IDS.indexOf(a as never);
    return {
      id,
      urn: this.urn(id),
      kind: r.kind,
      subjectUserId: r.subject_user_id,
      status: r.status,
      note: r.note,
      createdBy: r.created_by,
      createdAt: new Date(r.created_at).toISOString(),
      closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null,
      collection: col.rows
        .sort((a, b) => order(a.app) - order(b.app))
        .map((c) => ({ app: c.app, status: c.status, summary: c.summary, exportFileUrn: c.export_file_urn })),
    };
  }

  async close(user: AuthUser, id: string, body: unknown): Promise<PrivacyRequest> {
    const note = isObject(body) ? body.note : undefined;
    if (note !== undefined && typeof note !== 'string') bad('note must be a text');
    await this.get(id); // 404 first
    await this.db.tx(async (c) => {
      const { rows } = await c.query('SELECT status FROM privacy_requests WHERE id = $1 FOR UPDATE', [id]);
      if (rows[0].status === 'closed') return; // idempotent
      const pending = await c.query(
        "SELECT 1 FROM privacy_collection WHERE request_id = $1 AND status = 'pending' LIMIT 1",
        [id],
      );
      if (pending.rowCount) throw new ConflictException('An app has not answered yet');
      await c.query(
        "UPDATE privacy_requests SET status = 'closed', closed_at = now(), note = COALESCE($2, note) WHERE id = $1",
        [id, note ?? null],
      );
      await this.journal.record(c, 'app.tunako.home.request.closed', `request:${id}`, user.id);
    });
    return this.get(id);
  }
}

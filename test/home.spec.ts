import { randomUUID } from 'node:crypto';
import type { AppId } from '@tunako/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeApp, startHome, type TestHome, waitFor } from './helpers';

const member = (u: string) => ({ user: `user:${u}`, relation: 'member', object: 'organization:acme' });
const item = (n: string, due: string | null) => ({
  urn: `urn:tunako:acme:people:leave:${n}`,
  title: n,
  due,
  actions: [],
});

// Only a few apps run: the rest of the manifest is "disabled" for these tests.
const ENABLED: AppId[] = ['drive', 'home', 'people', 'id', 'tasks', 'forms', 'mail'];

describe('home (real Postgres, JetStream, OpenFGA)', () => {
  let home: TestHome;
  const apps: Array<Awaited<ReturnType<typeof fakeApp>>> = [];

  beforeAll(async () => {
    // people and tasks answer; drive fails; forms does not implement the widget; mail is a dead address; id is empty.
    const people = await fakeApp(() => ({
      status: 200,
      body: {
        count: 5,
        items: [item('p-late', '2026-12-20T09:00:00Z'), item('p-soon', '2026-12-12T09:00:00Z')],
      },
    }));
    const tasks = await fakeApp(() => ({
      status: 200,
      body: { count: 2, items: [item('t-none', null), item('t-mid', '2026-12-15T09:00:00Z')] },
    }));
    const drive = await fakeApp(() => ({ status: 500 }));
    const forms = await fakeApp(() => ({ status: 404 }));
    const id = await fakeApp(() => ({ status: 200, body: { count: 0, items: [] } }));
    apps.push(people, tasks, drive, forms, id);
    home = await startHome({
      enabled: ENABLED,
      appUrls: {
        people: people.url,
        tasks: tasks.url,
        drive: drive.url,
        forms: forms.url,
        id: id.url,
        mail: 'http://127.0.0.1:1',
      },
    });
    await home.grant([
      ...['alice', 'bob', 'carol'].map(member),
      { user: 'user:alice', relation: 'admin', object: 'organization:acme' },
      { user: 'user:alice', relation: 'member', object: 'team:ops' },
      { user: 'user:bob', relation: 'member', object: 'team:sales' },
    ]);
  });
  afterAll(async () => {
    await home?.stop();
    await Promise.all(apps.map((a) => a.close()));
  });

  it('health and config.json come with the kit, config lists the enabled apps', async () => {
    expect((await (await fetch(`${home.url}/api/health`)).json()).app).toBe('home');
    const cfg = await (await fetch(`${home.url}/config.json`)).json();
    expect(cfg.app).toBe('home');
    expect(cfg.clientId).toBe('home-web');
    expect(cfg.enabled).toEqual(['drive', 'home', 'people', 'id', 'tasks', 'forms', 'mail']);
  });

  it('refuses a call without a token', async () => {
    expect((await fetch(`${home.url}/api/me/pins`)).status).toBe(401);
  });

  describe('pins and layout belong to the caller', () => {
    it('keeps each user their own pins, in order', async () => {
      expect((await home.call('alice', 'GET', '/api/me/pins')).body).toEqual({ apps: [] });
      expect((await home.call('alice', 'PUT', '/api/me/pins', { apps: ['tasks', 'drive'] })).body).toEqual({
        apps: ['tasks', 'drive'],
      });
      await home.call('bob', 'PUT', '/api/me/pins', { apps: ['people'] });
      expect((await home.call('alice', 'GET', '/api/me/pins')).body).toEqual({ apps: ['tasks', 'drive'] });
      expect((await home.call('bob', 'GET', '/api/me/pins')).body).toEqual({ apps: ['people'] });
      expect((await home.call('carol', 'GET', '/api/me/pins')).body).toEqual({ apps: [] });
    });

    it('refuses a disabled app, an unknown one and a duplicate', async () => {
      expect((await home.call('alice', 'PUT', '/api/me/pins', { apps: ['chat'] })).status).toBe(400);
      expect((await home.call('alice', 'PUT', '/api/me/pins', { apps: ['nope'] })).status).toBe(400);
      expect((await home.call('alice', 'PUT', '/api/me/pins', { apps: ['tasks', 'tasks'] })).status).toBe(
        400,
      );
      expect((await home.call('alice', 'GET', '/api/me/pins')).body.apps).toEqual(['tasks', 'drive']);
    });

    it('never answers a pin of an app that was disabled since', async () => {
      await home.db.query('UPDATE pins SET apps = $2 WHERE user_id = $1', ['bob', ['chat', 'people']]);
      expect((await home.call('bob', 'GET', '/api/me/pins')).body).toEqual({ apps: ['people'] });
    });

    it('keeps each user their own layout, default until saved, reset on delete', async () => {
      const def = (await home.call('alice', 'GET', '/api/me/layout')).body;
      expect(def.widgets.map((w: { kind: string }) => w.kind)).toContain('todo');
      const mine = {
        widgets: [
          { id: 'a', kind: 'todo', size: 'large' },
          { id: 'b', kind: 'for-you', size: 'small', config: { x: 1 } },
        ],
      };
      expect((await home.call('alice', 'PUT', '/api/me/layout', mine)).body).toEqual(mine);
      expect((await home.call('alice', 'GET', '/api/me/layout')).body).toEqual(mine);
      expect((await home.call('bob', 'GET', '/api/me/layout')).body).toEqual(def);
      expect((await home.call('alice', 'DELETE', '/api/me/layout')).status).toBe(204);
      expect((await home.call('alice', 'GET', '/api/me/layout')).body).toEqual(def);
    });

    it('refuses a duplicate widget id and an unknown size', async () => {
      const dup = {
        widgets: [
          { id: 'a', kind: 'todo', size: 'small' },
          { id: 'a', kind: 'x', size: 'small' },
        ],
      };
      expect((await home.call('alice', 'PUT', '/api/me/layout', dup)).status).toBe(400);
      expect(
        (
          await home.call('alice', 'PUT', '/api/me/layout', {
            widgets: [{ id: 'a', kind: 'x', size: 'huge' }],
          })
        ).status,
      ).toBe(400);
    });
  });

  describe('to do', () => {
    it('merges by due date, undated last, and lists the apps that did not answer', async () => {
      const { status, body } = await home.call('alice', 'GET', '/api/todo');
      expect(status).toBe(200);
      expect(body.items.map((i: { title: string }) => i.title)).toEqual([
        'p-soon',
        't-mid',
        'p-late',
        't-none',
      ]);
      expect(body.items.map((i: { app: string }) => i.app)).toEqual(['people', 'tasks', 'people', 'tasks']);
      expect(body.count).toBe(7); // the sum of the apps' own counts, not of the items
      // drive answered 500 and mail is unreachable. forms answered 404: not implemented, not "down".
      expect(body.unavailable.sort()).toEqual(['drive', 'mail']);
    });

    it('calls the apps with the token of the caller, not one of its own', async () => {
      const subOf = (auth?: string) =>
        JSON.parse(Buffer.from((auth ?? '').split('.')[1], 'base64url').toString()).sub;
      await home.call('bob', 'GET', '/api/todo');
      expect(subOf(apps[0].seen.at(-1))).toBe('bob');
      await home.call('carol', 'GET', '/api/todo');
      expect(subOf(apps[0].seen.at(-1))).toBe('carol');
    });

    it('cuts at limit and does not ask a disabled app', async () => {
      const { body } = await home.call('alice', 'GET', '/api/todo?limit=2');
      expect(body.items).toHaveLength(2);
      expect((await home.call('alice', 'GET', '/api/todo?limit=0')).status).toBe(400);
    });

    it('skips an app that is not enabled', async () => {
      // chat is not in ENABLED: even with a URL that would answer, it is never called.
      const spy = await fakeApp(() => ({ status: 200, body: { count: 9, items: [] } }));
      home.cfg.appUrls.chat = spy.url;
      const { body } = await home.call('alice', 'GET', '/api/todo');
      expect(spy.seen).toHaveLength(0);
      expect(body.count).toBe(7);
      await spy.close();
    });
  });

  describe('tiles', () => {
    it('shows a tile only to the groups it names, everybody when it names none', async () => {
      const all = (
        await home.call('alice', 'POST', '/api/admin/tiles', {
          name: 'Intranet',
          url: 'https://intranet.example.com',
        })
      ).body;
      const ops = (
        await home.call('alice', 'POST', '/api/admin/tiles', {
          name: 'ERP',
          url: 'https://erp.example.com',
          groupIds: ['ops'],
        })
      ).body;
      const both = (
        await home.call('alice', 'POST', '/api/admin/tiles', {
          name: 'CRM-ext',
          url: 'https://x.example.com',
          groupIds: ['sales', 'ops'],
        })
      ).body;
      const sales = (
        await home.call('alice', 'POST', '/api/admin/tiles', {
          name: 'Quotes',
          url: 'https://q.example.com',
          groupIds: ['sales'],
        })
      ).body;
      const names = async (u: string) =>
        (await home.call(u, 'GET', '/api/tiles')).body.map((t: { name: string }) => t.name);
      expect(await names('alice')).toEqual(['Intranet', 'ERP', 'CRM-ext']); // in ops
      expect(await names('bob')).toEqual(['Intranet', 'CRM-ext', 'Quotes']); // in sales
      expect(await names('carol')).toEqual(['Intranet']); // in no group
      expect([all, ops, both, sales].map((t) => t.position)).toEqual([0, 1, 2, 3]);
    });

    it('is for admins only, and checks the address', async () => {
      expect(
        (await home.call('bob', 'POST', '/api/admin/tiles', { name: 'x', url: 'https://x.example.com' }))
          .status,
      ).toBe(403);
      expect((await home.call('bob', 'GET', '/api/admin/tiles')).status).toBe(403);
      expect(
        (await home.call('alice', 'POST', '/api/admin/tiles', { name: 'x', url: 'javascript:alert(1)' }))
          .status,
      ).toBe(400);
      expect(
        (await home.call('alice', 'POST', '/api/admin/tiles', { name: '', url: 'https://x.example.com' }))
          .status,
      ).toBe(400);
    });

    it('changes and removes a tile', async () => {
      const t = (
        await home.call('alice', 'POST', '/api/admin/tiles', { name: 'Old', url: 'https://old.example.com' })
      ).body;
      const patched = await home.call('alice', 'PATCH', `/api/admin/tiles/${t.id}`, {
        name: 'New',
        groupIds: ['ops'],
      });
      expect(patched.body).toMatchObject({ name: 'New', url: 'https://old.example.com/', groupIds: ['ops'] });
      expect(
        (await home.call('alice', 'PATCH', `/api/admin/tiles/${randomUUID()}`, { name: 'x' })).status,
      ).toBe(404);
      expect((await home.call('alice', 'DELETE', `/api/admin/tiles/${t.id}`)).status).toBe(204);
      expect((await home.call('alice', 'DELETE', `/api/admin/tiles/${t.id}`)).status).toBe(204);
    });
  });

  describe('notification preferences and push', () => {
    const prefs = {
      apps: { tasks: { bell: true, push: false, mail: true } },
      default: { bell: true, push: true, mail: false },
      digest: 'daily',
      quietHours: { enabled: true, from: '22:00', to: '07:00', timezone: 'Europe/Paris' },
    };

    it('starts at the organization defaults and keeps each person their own', async () => {
      const builtin = (await home.call('carol', 'GET', '/api/me/notification-preferences')).body;
      expect(builtin.digest).toBe('none');
      const orgDefaults = { ...prefs, digest: 'hourly', quietHours: { enabled: false } };
      expect((await home.call('bob', 'PUT', '/api/admin/notification-defaults', orgDefaults)).status).toBe(
        403,
      );
      expect((await home.call('alice', 'PUT', '/api/admin/notification-defaults', orgDefaults)).status).toBe(
        200,
      );
      expect((await home.call('carol', 'GET', '/api/me/notification-preferences')).body.digest).toBe(
        'hourly',
      );
      expect((await home.call('alice', 'PUT', '/api/me/notification-preferences', prefs)).body).toEqual(
        prefs,
      );
      expect((await home.call('alice', 'GET', '/api/me/notification-preferences')).body).toEqual(prefs);
      expect((await home.call('carol', 'GET', '/api/me/notification-preferences')).body.digest).toBe(
        'hourly',
      );
      expect((await home.call('alice', 'DELETE', '/api/me/notification-preferences')).status).toBe(204);
      expect((await home.call('alice', 'GET', '/api/me/notification-preferences')).body.digest).toBe(
        'hourly',
      );
    });

    it('refuses an unknown app, bad hours, a bad digest', async () => {
      const put = (p: unknown) => home.call('alice', 'PUT', '/api/me/notification-preferences', p);
      expect((await put({ ...prefs, apps: { nope: { bell: true, push: true, mail: true } } })).status).toBe(
        400,
      );
      expect(
        (await put({ ...prefs, quietHours: { enabled: true, from: '25:00', to: '07:00' } })).status,
      ).toBe(400);
      expect(
        (
          await put({
            ...prefs,
            quietHours: { enabled: true, from: '22:00', to: '07:00', timezone: 'Mars/Base' },
          })
        ).status,
      ).toBe(400);
      expect((await put({ ...prefs, digest: 'weekly' })).status).toBe(400);
    });

    it('registers a phone once, lists only mine, removes only mine', async () => {
      const sub = { platform: 'android', endpoint: 'fcm-token-1', deviceName: 'Pixel' };
      const first = (await home.call('alice', 'POST', '/api/me/push-subscriptions', sub)).body;
      const again = (await home.call('alice', 'POST', '/api/me/push-subscriptions', sub)).body;
      expect(again.id).toBe(first.id);
      expect(first).toMatchObject({ platform: 'android', deviceName: 'Pixel' });
      expect(first.endpoint).toBeUndefined(); // the token is not echoed back
      expect((await home.call('bob', 'GET', '/api/me/push-subscriptions')).body).toEqual([]);
      expect((await home.call('bob', 'DELETE', `/api/me/push-subscriptions/${first.id}`)).status).toBe(204);
      expect((await home.call('alice', 'GET', '/api/me/push-subscriptions')).body).toHaveLength(1);
      expect((await home.call('alice', 'DELETE', `/api/me/push-subscriptions/${first.id}`)).status).toBe(204);
      expect((await home.call('alice', 'GET', '/api/me/push-subscriptions')).body).toEqual([]);
      expect(
        (await home.call('alice', 'POST', '/api/me/push-subscriptions', { platform: 'palm', endpoint: 'x' }))
          .status,
      ).toBe(400);
    });
  });

  describe('privacy requests', () => {
    // Its own Home where every enabled app is one that answers `privacy.reported` today (id, people, drive).
    let ph: TestHome;
    beforeAll(async () => {
      ph = await startHome({ enabled: ['id', 'home', 'drive', 'people'] });
      await ph.grant([
        ...['alice', 'bob', 'carol'].map(member),
        { user: 'user:alice', relation: 'admin', object: 'organization:acme' },
      ]);
    });
    afterAll(() => ph?.stop());

    const reported = (app: string, requestUrn: string, status: 'done' | 'failed' | 'partial', extra = {}) =>
      ph.event(`app.tunako.${app}.privacy.reported` as never, requestUrn, {
        requestUrn,
        app,
        status,
        summary: `${app} says ${status}`,
        exportFileUrn: null,
        refs: [],
        ...extra,
      } as never);

    it('opens a request, publishes the event, and tracks each app until ready, then closes', async () => {
      const opened = await ph.call('alice', 'POST', '/api/admin/privacy-requests', {
        kind: 'access',
        subjectUserId: 'bob',
        note: 'letter of 3 Dec',
      });
      expect(opened.status).toBe(201);
      const req = opened.body;
      expect(req).toMatchObject({
        kind: 'access',
        status: 'collecting',
        subjectUserId: 'bob',
        createdBy: 'alice',
      });
      const byApp = Object.fromEntries(
        req.collection.map((c: { app: string; status: string }) => [c.app, c.status]),
      );
      expect(byApp).toMatchObject({
        home: 'done',
        id: 'pending',
        people: 'pending',
        drive: 'pending',
        chat: 'not-enabled',
        vault: 'not-enabled',
      });
      // Home's own answer is in the summary.
      expect(req.collection.find((c: { app: string }) => c.app === 'home').summary).toContain('Holds');

      // The event is in the outbox, in the same transaction as the request.
      const { rows } = await ph.db.query(
        "SELECT envelope FROM outbox WHERE type = 'app.tunako.home.privacy.requested'",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].envelope.data).toMatchObject({
        requestUrn: req.urn,
        kind: 'access',
        subjectUserId: 'bob',
      });
      expect(rows[0].envelope.tunakoactor).toBe('alice');

      // Not ready, so not closable.
      expect((await ph.call('alice', 'POST', `/api/admin/privacy-requests/${req.id}/close`, {})).status).toBe(
        409,
      );

      await ph.publish(reported('id', req.urn, 'done'));
      await ph.publish(reported('people', req.urn, 'partial', { summary: 'kept payslips by law' }));
      await ph.drained();
      const mid = (await ph.call('alice', 'GET', `/api/admin/privacy-requests/${req.id}`)).body;
      expect(mid.status).toBe('collecting');
      expect(mid.collection.find((c: { app: string }) => c.app === 'people')).toMatchObject({
        status: 'partial',
        summary: 'kept payslips by law',
      });

      const file = 'urn:tunako:acme:drive:file:export1';
      await ph.publish(reported('drive', req.urn, 'done', { exportFileUrn: file }));
      await ph.drained();
      const ready = (await ph.call('alice', 'GET', `/api/admin/privacy-requests/${req.id}`)).body;
      expect(ready.status).toBe('ready');
      expect(ready.collection.find((c: { app: string }) => c.app === 'drive').exportFileUrn).toBe(file);

      const list = (await ph.call('alice', 'GET', '/api/admin/privacy-requests?status=ready')).body;
      expect(list.map((r: { id: string }) => r.id)).toContain(req.id);
      expect(
        (await ph.call('alice', 'GET', '/api/admin/privacy-requests?status=collecting')).body.map(
          (r: { id: string }) => r.id,
        ),
      ).not.toContain(req.id);

      const closed = await ph.call('alice', 'POST', `/api/admin/privacy-requests/${req.id}/close`, {
        note: 'sent by post',
      });
      expect(closed.body).toMatchObject({ status: 'closed', note: 'sent by post' });
      expect(closed.body.closedAt).toBeTruthy();
      expect(
        (await ph.call('alice', 'POST', `/api/admin/privacy-requests/${req.id}/close`, {})).body.note,
      ).toBe('sent by post'); // idempotent
    });

    it('ignores an answer for a request it does not know, and an app that was not enabled', async () => {
      const unknown = `urn:tunako:acme:home:request:${randomUUID()}`;
      await ph.publish(reported('drive', unknown, 'done'));
      const req = (
        await ph.call('alice', 'POST', '/api/admin/privacy-requests', {
          kind: 'access',
          subjectUserId: 'carol',
        })
      ).body;
      await ph.publish(reported('vault', req.urn, 'done')); // vault is not enabled here
      await ph.drained();
      const after = (await ph.call('alice', 'GET', `/api/admin/privacy-requests/${req.id}`)).body;
      expect(after.collection.find((c: { app: string }) => c.app === 'vault').status).toBe('not-enabled');
    });

    it('erases what Home holds about the person for an erasure request', async () => {
      await ph.call('carol', 'PUT', '/api/me/pins', { apps: ['drive'] });
      await ph.call('carol', 'POST', '/api/me/push-subscriptions', {
        platform: 'web',
        endpoint: 'https://push.example.com/c',
      });
      const req = (
        await ph.call('alice', 'POST', '/api/admin/privacy-requests', {
          kind: 'erasure',
          subjectUserId: 'carol',
        })
      ).body;
      expect(req.collection.find((c: { app: string }) => c.app === 'home').summary).toContain('Erased');
      expect((await ph.call('carol', 'GET', '/api/me/pins')).body).toEqual({ apps: [] });
      expect((await ph.call('carol', 'GET', '/api/me/push-subscriptions')).body).toEqual([]);
    });

    it('is for admins, about a known user, with a valid kind', async () => {
      expect(
        (
          await ph.call('bob', 'POST', '/api/admin/privacy-requests', {
            kind: 'access',
            subjectUserId: 'alice',
          })
        ).status,
      ).toBe(403);
      expect((await ph.call('bob', 'GET', '/api/admin/privacy-requests')).status).toBe(403);
      expect(
        (
          await ph.call('alice', 'POST', '/api/admin/privacy-requests', {
            kind: 'access',
            subjectUserId: 'ghost',
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await ph.call('alice', 'POST', '/api/admin/privacy-requests', {
            kind: 'copy',
            subjectUserId: 'bob',
          })
        ).status,
      ).toBe(400);
      expect((await ph.call('alice', 'GET', `/api/admin/privacy-requests/${randomUUID()}`)).status).toBe(404);
    });
  });

  describe('backup status', () => {
    const backup = (status: 'ok' | 'failed', finishedAt: Date, message: string | null = null) =>
      home.event('app.tunako.drive.backup.reported', 'urn:tunako:acme:drive:backup:b1', {
        app: 'drive',
        status,
        startedAt: new Date(finishedAt.getTime() - 90_000).toISOString(),
        finishedAt: finishedAt.toISOString(),
        sizeBytes: 1024,
        message,
        refs: [],
      } as never);

    it('shows the last report of an app and alerts on a failure', async () => {
      await home.publish(backup('ok', new Date(Date.now() - 3_600_000)));
      await home.drained();
      let [b] = (await home.call('alice', 'GET', '/api/admin/backups')).body;
      expect(b).toMatchObject({
        app: 'drive',
        status: 'ok',
        durationSeconds: 90,
        sizeBytes: 1024,
        alert: false,
      });

      await home.publish(backup('failed', new Date(), 'disk full'));
      await home.drained();
      [b] = (await home.call('alice', 'GET', '/api/admin/backups')).body;
      expect(b).toMatchObject({ status: 'failed', message: 'disk full', alert: true });
    });

    it('does not let an older report replace a newer one, and alerts on a stale success', async () => {
      await home.publish(backup('ok', new Date(Date.now() - 3 * 3_600_000)));
      await home.drained();
      expect((await home.call('alice', 'GET', '/api/admin/backups')).body[0].status).toBe('failed');
      await home.db.query(
        "UPDATE backups SET status = 'ok', finished_at = now() - interval '2 days', started_at = now() - interval '2 days'",
      );
      expect((await home.call('alice', 'GET', '/api/admin/backups')).body[0].alert).toBe(true);
    });

    it('is for admins only', async () => {
      expect((await home.call('bob', 'GET', '/api/admin/backups')).status).toBe(403);
    });
  });

  describe('audit journal', () => {
    it('records every event, searchable by app, type, actor and subject, latest first, paged', async () => {
      const file = (n: string) => `urn:tunako:acme:drive:file:${n}`;
      for (const n of ['a1', 'a2', 'a3']) {
        await home.publish(
          home.event(
            'app.tunako.drive.file.trashed',
            file(n),
            { itemUrn: file(n), name: n, ownerId: 'bob', refs: [] } as never,
            'bob',
          ),
        );
      }
      await home.publish(
        home.event(
          'app.tunako.id.user.enabled',
          'urn:tunako:acme:id:user:bob',
          { userUrn: 'urn:tunako:acme:id:user:bob', userId: 'bob', refs: [] } as never,
          'alice',
        ),
      );
      await home.drained();
      const q = async (qs: string) => (await home.call('alice', 'GET', `/api/admin/audit?${qs}`)).body;
      const trashed = await q('type=app.tunako.drive.file.trashed');
      expect(trashed.items.map((i: { subject: string }) => i.subject)).toEqual([
        file('a3'),
        file('a2'),
        file('a1'),
      ]);
      expect(trashed.items[0]).toMatchObject({ app: 'drive', actorId: 'bob' });
      expect((await q('actorId=alice&app=id')).items).toHaveLength(1);
      expect((await q(`subject=${file('a2')}`)).items).toHaveLength(1);
      const ids: string[] = [];
      let cursor = '';
      do {
        const page = await q(`app=drive&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        expect(page.items.length).toBeLessThanOrEqual(2);
        ids.push(...page.items.map((i: { id: string }) => i.id));
        cursor = page.nextCursor ?? '';
      } while (cursor);
      expect(ids.length).toBeGreaterThanOrEqual(3);
      expect(new Set(ids).size).toBe(ids.length); // no entry twice, none skipped
      expect(ids).toEqual([...ids].sort((a, b) => Number(b) - Number(a)));
      expect((await q('from=2999-01-01T00:00:00Z')).items).toEqual([]);
      expect((await home.call('bob', 'GET', '/api/admin/audit')).status).toBe(403);
      expect((await home.call('alice', 'GET', '/api/admin/audit?limit=999')).status).toBe(400);
    });

    it('does not show the events of an app that is not enabled', async () => {
      const urn = 'urn:tunako:acme:chat:message:m1';
      await home.publish(
        home.event(
          'app.tunako.chat.message.created',
          urn,
          {
            messageUrn: urn,
            channelUrn: 'urn:tunako:acme:chat:channel:c',
            authorId: 'bob',
            text: 'hi',
            refs: [],
          } as never,
          'bob',
        ),
      );
      await home.drained();
      expect((await home.call('alice', 'GET', `/api/admin/audit?subject=${urn}`)).body.items).toEqual([]);
      const { rows } = await home.db.query('SELECT 1 FROM audit WHERE subject = $1', [urn]);
      expect(rows).toHaveLength(1); // kept: enabling chat later shows its history
    });

    it('keeps 12 months by default, and the admin setting purges what is older at once', async () => {
      expect((await home.call('alice', 'GET', '/api/admin/settings')).body).toEqual({
        auditRetentionMonths: 12,
      });
      await home.db.query(
        "INSERT INTO audit (event_id, at, app, type, subject, actor_id) VALUES ('old1', now() - interval '20 months', 'drive', 'app.tunako.drive.file.trashed', 'urn:tunako:acme:drive:file:old', 'bob'), ('mid1', now() - interval '8 months', 'drive', 'app.tunako.drive.file.trashed', 'urn:tunako:acme:drive:file:mid', 'bob')",
      );
      const subjects = async () =>
        (
          await home.db.query(
            "SELECT subject FROM audit WHERE event_id IN ('old1', 'mid1') ORDER BY event_id",
          )
        ).rows.map((r) => r.subject.split(':').pop());
      expect(await subjects()).toEqual(['mid', 'old']);
      expect((await home.call('bob', 'PUT', '/api/admin/settings', { auditRetentionMonths: 6 })).status).toBe(
        403,
      );
      expect(
        (await home.call('alice', 'PUT', '/api/admin/settings', { auditRetentionMonths: 0 })).status,
      ).toBe(400);
      expect(
        (await home.call('alice', 'PUT', '/api/admin/settings', { auditRetentionMonths: 12 })).body,
      ).toEqual({ auditRetentionMonths: 12 });
      expect(await subjects()).toEqual(['mid']);
      await home.call('alice', 'PUT', '/api/admin/settings', { auditRetentionMonths: 6 });
      expect(await subjects()).toEqual([]);
      // Home's own change is in the journal, with the admin as actor.
      const own = (
        await home.call(
          'alice',
          'GET',
          '/api/admin/audit?type=app.tunako.home.settings.changed&subject=urn:tunako:acme:home:settings:audit',
        )
      ).body;
      expect(own.items[0]).toMatchObject({
        actorId: 'alice',
        subject: 'urn:tunako:acme:home:settings:audit',
      });
    });
  });

  describe('departures', () => {
    it('erases pins, layout, preferences and push subscriptions of a departed user only', async () => {
      for (const u of ['erin', 'carol']) {
        await home.call(u, 'PUT', '/api/me/pins', { apps: ['tasks'] });
        await home.call(u, 'PUT', '/api/me/layout', { widgets: [{ id: 'a', kind: 'todo', size: 'small' }] });
        await home.call(u, 'POST', '/api/me/push-subscriptions', {
          platform: 'web',
          endpoint: `https://p.example.com/${u}`,
        });
      }
      const urn = 'urn:tunako:acme:id:user:erin';
      // A plain suspension keeps everything, a departure erases it.
      await home.publish(
        home.event('app.tunako.id.user.disabled', urn, {
          userUrn: urn,
          userId: 'erin',
          reason: 'suspended',
          refs: [],
        } as never),
      );
      await home.drained();
      // The kit refuses a disabled user's token (401), so the suspension is checked in the table.
      const kept = await home.db.query('SELECT apps FROM pins WHERE user_id = $1', ['erin']);
      expect(kept.rows[0].apps).toEqual(['tasks']);
      await home.publish(
        home.event('app.tunako.id.user.disabled', urn, {
          userUrn: urn,
          userId: 'erin',
          reason: 'departed',
          refs: [],
        } as never),
      );
      await waitFor(
        async () =>
          (await home.db.query('SELECT 1 FROM pins WHERE user_id = $1', ['erin'])).rows.length === 0,
      );
      const subs = await home.db.query('SELECT 1 FROM push_subscriptions WHERE user_id = $1', ['erin']);
      expect(subs.rows).toEqual([]);
      expect((await home.call('carol', 'GET', '/api/me/pins')).body.apps).toEqual(['tasks']);
    });
  });

  describe('admin apps list', () => {
    it('lists the sixteen apps in bar order with state, locks and links', async () => {
      const { status, body } = await home.call('alice', 'GET', '/api/admin/apps');
      expect(status).toBe(200);
      expect(body).toHaveLength(16);
      const by = (id: string) => body.find((a: { id: string }) => a.id === id);
      expect(by('home')).toMatchObject({ enabled: true, locked: true });
      expect(by('id')).toMatchObject({ enabled: true, locked: true });
      expect(by('mail')).toMatchObject({ enabled: true, locked: false, requires: ['drive'] });
      expect(by('vault')).toMatchObject({ enabled: false, locked: false });
      expect(by('devices').requires).toEqual(['vault', 'id']);
      expect((await home.call('bob', 'GET', '/api/admin/apps')).status).toBe(403);
    });
  });

  it('answers 404 { urn, missing } for a request card', async () => {
    const urn = 'urn:tunako:acme:home:request:9d2f';
    const res = await home.call('alice', 'GET', `/api/refs/describe?urn=${encodeURIComponent(urn)}`);
    expect(res).toEqual({ status: 404, body: { urn, missing: true } });
  });
});

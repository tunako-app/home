import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Apps, Db, TUNAKO_CONFIG, type TunakoConfig } from '@tunako/nest';

/** A pool or a transaction's client: all Journal needs is `query(text, params)`. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

export interface AuditEntry {
  id: string;
  at: string;
  app: string;
  type: string;
  subject: string;
  actorId: string;
}

export interface AuditFilters {
  actorId?: string;
  app?: string;
  type?: string;
  subject?: string;
  from?: string;
  to?: string;
  limit?: string;
  cursor?: string;
}

export const DEFAULT_RETENTION_MONTHS = 12;
const HOUR_MS = 3_600_000;

/**
 * The unified audit journal. Every event on the stream lands here (consumers.ts), and so does each change
 * an admin makes in Home itself (those are rows only, never published). Kept for the retention setting;
 * a row of an app that is not enabled stays in the table but is not shown, like the hub does.
 */
@Injectable()
export class Journal implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: Db,
    private readonly apps: Apps,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  onModuleInit(): void {
    void this.purge().catch(() => undefined);
    this.timer = setInterval(() => void this.purge().catch(() => undefined), HOUR_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Writes one row; the same event id twice is one row. */
  async add(
    q: Queryable,
    e: { eventId: string; at: string; type: string; subject: string; actorId: string },
  ): Promise<void> {
    await q.query(
      `INSERT INTO audit (event_id, at, app, type, subject, actor_id) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (event_id) DO NOTHING`,
      [e.eventId, e.at, e.type.split('.')[2], e.type, e.subject, e.actorId],
    );
  }

  /** An admin's change in Home: type `app.tunako.home.<thing>.<verb>`, subject a Home URN. */
  record(q: Queryable, type: string, what: string, actorId: string): Promise<void> {
    const subject = `urn:tunako:${this.cfg.org}:home:${what}`;
    return this.add(q, { eventId: randomUUID(), at: new Date().toISOString(), type, subject, actorId });
  }

  async retentionMonths(): Promise<number> {
    const { rows } = await this.db.query<{ value: number }>(
      "SELECT value FROM settings WHERE key = 'audit_retention_months'",
    );
    return rows[0]?.value ?? DEFAULT_RETENTION_MONTHS;
  }

  async purge(): Promise<number> {
    const months = await this.retentionMonths();
    const res = await this.db.query('DELETE FROM audit WHERE at < now() - make_interval(months => $1)', [
      months,
    ]);
    return res.rowCount ?? 0;
  }

  async search(f: AuditFilters): Promise<{ items: AuditEntry[]; nextCursor: string | null }> {
    const limit = f.limit === undefined ? 50 : Number(f.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200)
      throw new BadRequestException('limit must be 1 to 200');
    const where: string[] = ['app = ANY($1)'];
    const params: unknown[] = [this.apps.enabled];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (f.actorId) add('actor_id = ?', f.actorId);
    if (f.app) add('app = ?', f.app);
    if (f.type) add('type = ?', f.type);
    if (f.subject) add('subject = ?', f.subject);
    for (const [key, sql] of [
      ['from', 'at >= ?'],
      ['to', 'at <= ?'],
    ] as const) {
      const v = f[key];
      if (v === undefined) continue;
      if (Number.isNaN(Date.parse(v))) throw new BadRequestException(`${key} must be a date-time`);
      add(sql, v);
    }
    if (f.cursor !== undefined) {
      if (!/^\d+$/.test(f.cursor)) throw new BadRequestException('bad cursor');
      add('seq < ?', f.cursor);
    }
    params.push(limit + 1);
    const { rows } = await this.db.query<{ seq: string } & Omit<AuditEntry, 'id'>>(
      `SELECT seq::text, at, app, type, subject, actor_id AS "actorId" FROM audit
       WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT $${params.length}`,
      params,
    );
    const page = rows.slice(0, limit);
    const items = page.map((r) => ({ ...r, id: r.seq, at: new Date(r.at).toISOString() }));
    for (const i of items) delete (i as { seq?: string }).seq;
    return { items, nextCursor: rows.length > limit ? page[page.length - 1].seq : null };
  }
}

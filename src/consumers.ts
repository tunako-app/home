import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Events, TUNAKO_CONFIG, type TunakoConfig, type TunakoEvent } from '@tunako/nest';
import type { PoolClient } from 'pg';
import { Journal } from './journal';
import { Privacy } from './privacy';

export const AUDIT_DURABLE = 'home-audit';
export const PRIVACY_DURABLE = 'home-privacy';
export const BACKUP_DURABLE = 'home-backup';
export const DEPARTED_DURABLE = 'home-departed';

/**
 * Four durable consumers: the audit journal (everything, `tunako.>`), the privacy answers, the backup
 * reports and the departures. Matching is on the subject (`tunako.*.privacy.reported`), not on a list of
 * apps, so an app that starts reporting needs no change here. The app comes from the event type, never
 * from the data an app wrote about itself.
 */
@Injectable()
export class HomeConsumers implements OnModuleInit {
  constructor(
    private readonly events: Events,
    private readonly journal: Journal,
    private readonly privacy: Privacy,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    const p = this.cfg.natsSubjectPrefix;
    await this.events.subscribe({
      durable: AUDIT_DURABLE,
      subjects: [`${p}.>`],
      handler: (e, tx) =>
        this.journal.add(tx, {
          eventId: e.id,
          at: e.time,
          type: e.type,
          subject: e.subject,
          actorId: e.tunakoactor,
        }),
    });
    await this.events.subscribe({
      durable: PRIVACY_DURABLE,
      subjects: [`${p}.*.privacy.reported`],
      handler: (e, tx) => this.privacyReported(e, tx),
    });
    await this.events.subscribe({
      durable: BACKUP_DURABLE,
      subjects: [`${p}.*.backup.reported`],
      handler: (e, tx) => this.backupReported(e, tx),
    });
    await this.events.subscribe({
      durable: DEPARTED_DURABLE,
      subjects: ['app.tunako.id.user.disabled'],
      handler: (e, tx) => this.departed(e, tx),
    });
  }

  async privacyReported(e: TunakoEvent, tx: PoolClient): Promise<void> {
    if (!e.type.endsWith('.privacy.reported')) return;
    await this.privacy.reported(tx, e.type.split('.')[2], e.data as never);
  }

  /** The newest finish wins, so a redelivered old report does not overwrite a newer one. */
  async backupReported(e: TunakoEvent, tx: PoolClient): Promise<void> {
    if (!e.type.endsWith('.backup.reported')) return;
    const d = e.data as {
      status: string;
      startedAt: string;
      finishedAt: string;
      sizeBytes: number | null;
      message: string | null;
    };
    await tx.query(
      `INSERT INTO backups (app, status, started_at, finished_at, size_bytes, message)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (app) DO UPDATE SET status = excluded.status, started_at = excluded.started_at,
         finished_at = excluded.finished_at, size_bytes = excluded.size_bytes, message = excluded.message
       WHERE excluded.finished_at >= backups.finished_at`,
      [e.type.split('.')[2], d.status, d.startedAt, d.finishedAt, d.sizeBytes, d.message],
    );
  }

  /** A departed user's pins, layout, preferences and push subscriptions are erased (spec section 7). */
  async departed(e: TunakoEvent, tx: PoolClient): Promise<void> {
    if (e.type !== 'app.tunako.id.user.disabled' || e.data.reason !== 'departed') return;
    for (const table of ['pins', 'layouts', 'notification_prefs', 'push_subscriptions']) {
      await tx.query(`DELETE FROM ${table} WHERE user_id = $1`, [e.data.userId]);
    }
  }
}

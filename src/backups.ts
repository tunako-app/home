import { Injectable } from '@nestjs/common';
import { Apps, Db } from '@tunako/nest';

export interface BackupStatus {
  app: string;
  status: 'ok' | 'failed';
  startedAt: string;
  finishedAt: string;
  durationSeconds: number;
  sizeBytes: number | null;
  message: string | null;
  alert: boolean;
}

const DAY_MS = 86_400_000;

/** The last backup each enabled app reported. `alert`: the last run failed, or is older than a day. */
@Injectable()
export class Backups {
  constructor(
    private readonly db: Db,
    private readonly apps: Apps,
  ) {}

  async list(now = Date.now()): Promise<BackupStatus[]> {
    const { rows } = await this.db.query(
      `SELECT app, status, started_at, finished_at, size_bytes::float8 AS size, message
       FROM backups WHERE app = ANY($1) ORDER BY app`,
      [this.apps.enabled],
    );
    return rows.map((r) => {
      const finished = new Date(r.finished_at).getTime();
      return {
        app: r.app,
        status: r.status,
        startedAt: new Date(r.started_at).toISOString(),
        finishedAt: new Date(finished).toISOString(),
        durationSeconds: Math.max(0, Math.round((finished - new Date(r.started_at).getTime()) / 1000)),
        sizeBytes: r.size,
        message: r.message,
        alert: r.status === 'failed' || now - finished > DAY_MS,
      };
    });
  }
}

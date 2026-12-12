import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Db } from '@tunako/nest';
import type { NewTile } from './validate';

export interface Tile {
  id: string;
  name: string;
  url: string;
  iconUrl: string | null;
  groupIds: string[];
  position: number;
}

const COLUMNS = 'id, name, url, icon_url AS "iconUrl", group_ids AS "groupIds", position';

/** Tiles for outside tools. Visibility is by ID group: no groups means everybody. */
@Injectable()
export class Tiles {
  constructor(private readonly db: Db) {}

  async all(): Promise<Tile[]> {
    const { rows } = await this.db.query<Tile>(`SELECT ${COLUMNS} FROM tiles ORDER BY position, name`);
    return rows;
  }

  /** What `teamIds` (the caller's groups) may see. */
  async visibleTo(teamIds: string[]): Promise<Tile[]> {
    const { rows } = await this.db.query<Tile>(
      `SELECT ${COLUMNS} FROM tiles WHERE cardinality(group_ids) = 0 OR group_ids && $1 ORDER BY position, name`,
      [teamIds],
    );
    return rows;
  }

  async create(t: NewTile): Promise<Tile> {
    const { rows } = await this.db.query<Tile>(
      `INSERT INTO tiles (id, name, url, icon_url, group_ids, position)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, (SELECT COALESCE(max(position) + 1, 0) FROM tiles)))
       RETURNING ${COLUMNS}`,
      [randomUUID(), t.name, t.url, t.iconUrl ?? null, t.groupIds ?? [], t.position ?? null],
    );
    return rows[0];
  }

  async update(id: string, t: NewTile): Promise<Tile> {
    const { rows } = await this.db.query<Tile>(
      `UPDATE tiles SET name = COALESCE($2, name), url = COALESCE($3, url),
         icon_url = CASE WHEN $4 THEN $5 ELSE icon_url END,
         group_ids = COALESCE($6, group_ids), position = COALESCE($7, position)
       WHERE id::text = $1 RETURNING ${COLUMNS}`,
      [
        id,
        t.name ?? null,
        t.url ?? null,
        t.iconUrl !== undefined,
        t.iconUrl ?? null,
        t.groupIds ?? null,
        t.position ?? null,
      ],
    );
    if (!rows[0]) throw new NotFoundException('Unknown tile');
    return rows[0];
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM tiles WHERE id::text = $1', [id]);
  }
}

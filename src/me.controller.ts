import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { Apps, type AuthUser, CurrentUser, Db } from '@tunako/nest';
import type { Request } from 'express';
import { orgDefaults } from './prefs';
import { Tiles } from './tiles';
import { TodoService } from './todo';
import {
  bad,
  DEFAULT_LAYOUT,
  isObject,
  type NotificationPreferences,
  validLayout,
  validPins,
  validPrefs,
  type Widget,
} from './validate';
import { Who } from './who';

/** What belongs to the caller: pins, layout, notification preferences, push subscriptions, tiles, to do. */
@Controller()
export class MeController {
  constructor(
    private readonly db: Db,
    private readonly apps: Apps,
    private readonly tiles: Tiles,
    private readonly todo: TodoService,
    private readonly who: Who,
  ) {}

  @Get('me/pins')
  async getPins(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.query<{ apps: string[] }>('SELECT apps FROM pins WHERE user_id = $1', [
      user.id,
    ]);
    // A pinned app that was disabled since is not shown: the launcher never lists a disabled app.
    return { apps: (rows[0]?.apps ?? []).filter((a) => this.apps.isEnabled(a)) };
  }

  @Put('me/pins')
  async setPins(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const apps = validPins(body, this.apps.enabled);
    await this.db.query(
      'INSERT INTO pins (user_id, apps) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET apps = excluded.apps',
      [user.id, apps],
    );
    return { apps };
  }

  @Get('me/layout')
  async getLayout(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.query<{ widgets: Widget[] }>(
      'SELECT widgets FROM layouts WHERE user_id = $1',
      [user.id],
    );
    return { widgets: rows[0]?.widgets ?? DEFAULT_LAYOUT };
  }

  @Put('me/layout')
  async setLayout(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const widgets = validLayout(body);
    await this.db.query(
      'INSERT INTO layouts (user_id, widgets) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET widgets = excluded.widgets',
      [user.id, JSON.stringify(widgets)],
    );
    return { widgets };
  }

  @Delete('me/layout')
  @HttpCode(204)
  async resetLayout(@CurrentUser() user: AuthUser): Promise<void> {
    await this.db.query('DELETE FROM layouts WHERE user_id = $1', [user.id]);
  }

  @Get('todo')
  collect(@Req() req: Request, @Query('limit') limit?: string) {
    const n = limit === undefined ? 20 : Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > 100) bad('limit must be 1 to 100');
    return this.todo.collect(req.headers.authorization ?? '', n);
  }

  @Get('tiles')
  async listTiles(@CurrentUser() user: AuthUser) {
    return this.tiles.visibleTo(await this.who.teamsOf(user.id));
  }

  @Get('me/notification-preferences')
  async getPrefs(@CurrentUser() user: AuthUser): Promise<NotificationPreferences> {
    const own = await this.db.query<{ prefs: NotificationPreferences }>(
      'SELECT prefs FROM notification_prefs WHERE user_id = $1',
      [user.id],
    );
    return own.rows[0]?.prefs ?? (await orgDefaults(this.db));
  }

  @Put('me/notification-preferences')
  async setPrefs(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const prefs = validPrefs(body);
    await this.db.query(
      'INSERT INTO notification_prefs (user_id, prefs) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET prefs = excluded.prefs',
      [user.id, JSON.stringify(prefs)],
    );
    return prefs;
  }

  @Delete('me/notification-preferences')
  @HttpCode(204)
  async resetPrefs(@CurrentUser() user: AuthUser): Promise<void> {
    await this.db.query('DELETE FROM notification_prefs WHERE user_id = $1', [user.id]);
  }

  @Get('me/push-subscriptions')
  async listPush(@CurrentUser() user: AuthUser) {
    const { rows } = await this.db.query(
      `SELECT id, platform, device_name AS "deviceName", created_at AS "createdAt"
       FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at, id`,
      [user.id],
    );
    return rows;
  }

  /** The same endpoint twice is one subscription (a browser re-registers on every start). */
  @Post('me/push-subscriptions')
  async addPush(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    if (!isObject(body)) return bad('body must be an object');
    const { platform, endpoint, keys, deviceName } = body;
    if (platform !== 'android' && platform !== 'ios' && platform !== 'web')
      bad('platform must be android, ios or web');
    if (typeof endpoint !== 'string' || !endpoint) bad('endpoint is required');
    if (keys !== undefined && !(isObject(keys) && Object.values(keys).every((v) => typeof v === 'string')))
      bad('keys must map to texts');
    if (deviceName !== undefined && typeof deviceName !== 'string') bad('deviceName must be a text');
    const { rows } = await this.db.query(
      `INSERT INTO push_subscriptions (id, user_id, platform, endpoint, keys, device_name)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, endpoint) DO UPDATE SET platform = excluded.platform, keys = excluded.keys,
         device_name = excluded.device_name
       RETURNING id, platform, device_name AS "deviceName", created_at AS "createdAt"`,
      [randomUUID(), user.id, platform, endpoint, keys ? JSON.stringify(keys) : null, deviceName ?? null],
    );
    return rows[0];
  }

  @Delete('me/push-subscriptions/:id')
  @HttpCode(204)
  async removePush(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.db.query('DELETE FROM push_subscriptions WHERE id::text = $1 AND user_id = $2', [id, user.id]);
  }
}

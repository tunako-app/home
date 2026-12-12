import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ALWAYS_ON, APP_IDS, APPS } from '@tunako/contracts';
import { Apps, type AuthUser, CurrentUser, Db } from '@tunako/nest';
import { Backups } from './backups';
import { type AuditFilters, Journal } from './journal';
import { orgDefaults } from './prefs';
import { Privacy } from './privacy';
import { Tiles } from './tiles';
import { bad, isObject, validPrefs, validTile } from './validate';
import { Who } from './who';

/** Every route here starts with `requireAdmin`. */
@Controller('admin')
export class AdminController {
  constructor(
    private readonly db: Db,
    private readonly apps: Apps,
    private readonly who: Who,
    private readonly journal: Journal,
    private readonly tiles: Tiles,
    private readonly privacy: Privacy,
    private readonly backups: Backups,
  ) {}

  @Get('settings')
  async getSettings(@CurrentUser() user: AuthUser) {
    await this.who.requireAdmin(user);
    return { auditRetentionMonths: await this.journal.retentionMonths() };
  }

  @Put('settings')
  async setSettings(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    const months = isObject(body) ? body.auditRetentionMonths : undefined;
    if (!Number.isInteger(months) || (months as number) < 1)
      bad('auditRetentionMonths must be a whole number of months, at least 1');
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO settings (key, value) VALUES ('audit_retention_months', $1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(months)],
      );
      await this.journal.record(c, 'app.tunako.home.settings.changed', 'settings:audit', user.id);
    });
    await this.journal.purge(); // a shorter duration takes effect now, not at the next hourly purge
    return { auditRetentionMonths: months };
  }

  @Get('audit')
  async audit(@CurrentUser() user: AuthUser, @Query() q: AuditFilters) {
    await this.who.requireAdmin(user);
    return this.journal.search(q);
  }

  @Get('apps')
  async listApps(@CurrentUser() user: AuthUser) {
    await this.who.requireAdmin(user);
    return APP_IDS.map((id) => ({
      id,
      name: APPS[id].name,
      enabled: this.apps.isEnabled(id),
      locked: ALWAYS_ON.includes(id),
      requires: [...APPS[id].requires],
      uses: [...APPS[id].uses],
    }));
  }

  @Get('tiles')
  async listTiles(@CurrentUser() user: AuthUser) {
    await this.who.requireAdmin(user);
    return this.tiles.all();
  }

  @Post('tiles')
  async createTile(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    const tile = await this.tiles.create(validTile(body));
    await this.journal.record(this.db, 'app.tunako.home.tile.created', `tile:${tile.id}`, user.id);
    return tile;
  }

  @Patch('tiles/:id')
  async updateTile(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    const tile = await this.tiles.update(id, validTile(body, true));
    await this.journal.record(this.db, 'app.tunako.home.tile.updated', `tile:${id}`, user.id);
    return tile;
  }

  @Delete('tiles/:id')
  @HttpCode(204)
  async deleteTile(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.who.requireAdmin(user);
    await this.tiles.remove(id);
    await this.journal.record(this.db, 'app.tunako.home.tile.deleted', `tile:${id}`, user.id);
  }

  @Get('notification-defaults')
  async getDefaults(@CurrentUser() user: AuthUser) {
    await this.who.requireAdmin(user);
    return orgDefaults(this.db);
  }

  @Put('notification-defaults')
  async setDefaults(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    const prefs = validPrefs(body);
    await this.db.tx(async (c) => {
      await c.query(
        `INSERT INTO settings (key, value) VALUES ('notification_defaults', $1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(prefs)],
      );
      await this.journal.record(c, 'app.tunako.home.settings.changed', 'settings:notifications', user.id);
    });
    return prefs;
  }

  @Get('privacy-requests')
  async listRequests(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    await this.who.requireAdmin(user);
    return this.privacy.list(status);
  }

  @Post('privacy-requests')
  async openRequest(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    return this.privacy.open(user, body);
  }

  @Get('privacy-requests/:id')
  async getRequest(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.who.requireAdmin(user);
    return this.privacy.get(id);
  }

  @Post('privacy-requests/:id/close')
  @HttpCode(200)
  async closeRequest(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    await this.who.requireAdmin(user);
    return this.privacy.close(user, id, body);
  }

  @Get('backups')
  async listBackups(@CurrentUser() user: AuthUser) {
    await this.who.requireAdmin(user);
    return this.backups.list();
  }
}

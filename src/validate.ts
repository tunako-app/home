import { BadRequestException } from '@nestjs/common';
import { isAppId } from '@tunako/contracts';

// Request bodies arrive as `unknown`: each function checks one shape and throws 400 with the reason.

export const bad = (msg: string): never => {
  throw new BadRequestException(msg);
};

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function validPins(body: unknown, enabled: readonly string[]): string[] {
  const apps = isObject(body) ? body.apps : undefined;
  if (!Array.isArray(apps) || !apps.every((a) => typeof a === 'string'))
    return bad('apps must be a list of app ids');
  if (new Set(apps).size !== apps.length) bad('duplicate app');
  for (const a of apps as string[]) {
    if (!isAppId(a)) bad(`unknown app ${a}`);
    if (!enabled.includes(a)) bad(`${a} is not enabled`);
  }
  return apps as string[];
}

export interface Widget {
  id: string;
  kind: string;
  size: 'small' | 'medium' | 'large';
  config?: Record<string, unknown>;
}

export const DEFAULT_LAYOUT: Widget[] = [
  { id: 'apps', kind: 'apps', size: 'large' },
  { id: 'todo', kind: 'todo', size: 'medium' },
  { id: 'for-you', kind: 'for-you', size: 'medium' },
  { id: 'meetings', kind: 'meetings', size: 'small' },
  { id: 'recents', kind: 'recents', size: 'small' },
];

export function validLayout(body: unknown): Widget[] {
  const widgets = isObject(body) ? body.widgets : undefined;
  if (!Array.isArray(widgets)) return bad('widgets must be a list');
  const seen = new Set<string>();
  return widgets.map((w) => {
    if (!isObject(w)) return bad('a widget must be an object');
    const { id, kind, size, config } = w;
    if (typeof id !== 'string' || !id || typeof kind !== 'string' || !kind)
      bad('a widget needs an id and a kind');
    if (seen.has(id as string)) bad(`duplicate widget id ${id}`);
    seen.add(id as string);
    if (size !== 'small' && size !== 'medium' && size !== 'large') bad(`unknown size ${String(size)}`);
    if (config !== undefined && !isObject(config)) bad('config must be an object');
    return { id, kind, size, ...(config ? { config } : {}) } as Widget;
  });
}

export interface Channels {
  bell: boolean;
  push: boolean;
  mail: boolean;
}

export interface NotificationPreferences {
  apps: Record<string, Channels>;
  default?: Channels;
  digest: 'none' | 'hourly' | 'daily';
  quietHours: { enabled: boolean; from?: string; to?: string; timezone?: string };
}

export const BUILTIN_PREFS: NotificationPreferences = {
  apps: {},
  default: { bell: true, push: true, mail: false },
  digest: 'none',
  quietHours: { enabled: false },
};

const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;

function channels(v: unknown): Channels {
  if (
    !isObject(v) ||
    typeof v.bell !== 'boolean' ||
    typeof v.push !== 'boolean' ||
    typeof v.mail !== 'boolean'
  ) {
    return bad('bell, push and mail must be booleans');
  }
  return { bell: v.bell, push: v.push, mail: v.mail };
}

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function validPrefs(body: unknown): NotificationPreferences {
  if (!isObject(body)) return bad('preferences must be an object');
  const apps: Record<string, Channels> = {};
  if (!isObject(body.apps)) bad('apps must be an object');
  for (const [app, c] of Object.entries(body.apps as Record<string, unknown>)) {
    if (!isAppId(app)) bad(`unknown app ${app}`);
    apps[app] = channels(c);
  }
  if (body.digest !== 'none' && body.digest !== 'hourly' && body.digest !== 'daily')
    bad('digest must be none, hourly or daily');
  const q = body.quietHours;
  if (!isObject(q) || typeof q.enabled !== 'boolean') return bad('quietHours.enabled must be a boolean');
  const quietHours: NotificationPreferences['quietHours'] = { enabled: q.enabled };
  if (q.enabled) {
    if (typeof q.from !== 'string' || !HOUR.test(q.from) || typeof q.to !== 'string' || !HOUR.test(q.to)) {
      bad('quiet hours need from and to as HH:MM');
    }
    quietHours.from = q.from as string;
    quietHours.to = q.to as string;
    if (q.timezone !== undefined) {
      if (typeof q.timezone !== 'string' || !validZone(q.timezone)) bad('unknown time zone');
      quietHours.timezone = q.timezone as string;
    }
  }
  return {
    apps,
    ...(body.default === undefined ? {} : { default: channels(body.default) }),
    digest: body.digest as NotificationPreferences['digest'],
    quietHours,
  };
}

export interface NewTile {
  name: string;
  url: string;
  iconUrl?: string | null;
  groupIds?: string[];
  position?: number;
}

const httpUrl = (v: unknown, what: string): string => {
  try {
    const u = new URL(String(v));
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
  } catch {
    // falls through to the error below
  }
  return bad(`${what} must be an http(s) address`);
};

/** `partial` is for PATCH: a field that is absent is left as it is. */
export function validTile(body: unknown, partial = false): NewTile {
  if (!isObject(body)) return bad('a tile must be an object');
  const out: NewTile = {} as NewTile;
  if (!partial || body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) bad('name is required');
    out.name = (body.name as string).trim();
  }
  if (!partial || body.url !== undefined) out.url = httpUrl(body.url, 'url');
  if (body.iconUrl !== undefined)
    out.iconUrl = body.iconUrl === null ? null : httpUrl(body.iconUrl, 'iconUrl');
  if (body.groupIds !== undefined) {
    if (!Array.isArray(body.groupIds) || !body.groupIds.every((g) => typeof g === 'string' && g))
      bad('groupIds must be a list of ids');
    out.groupIds = [...new Set(body.groupIds as string[])];
  }
  if (body.position !== undefined) {
    if (!Number.isInteger(body.position) || (body.position as number) < 0)
      bad('position must be a non-negative integer');
    out.position = body.position as number;
  }
  return out;
}

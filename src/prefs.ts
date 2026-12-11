import type { Db } from '@tunako/nest';
import { BUILTIN_PREFS, type NotificationPreferences } from './validate';

/** The organization's notification defaults, or the built-in ones before an admin sets any. */
export async function orgDefaults(db: Db): Promise<NotificationPreferences> {
  const { rows } = await db.query<{ value: NotificationPreferences }>(
    "SELECT value FROM settings WHERE key = 'notification_defaults'",
  );
  return rows[0]?.value ?? BUILTIN_PREFS;
}

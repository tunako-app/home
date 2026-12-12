import { APP_IDS, type AppId, isAppId } from '@tunako/contracts/apps';

/**
 * The launcher: pinned apps first, in the user's order, then every other enabled app in the order of the
 * Tunako bar. A pin of an app that is not enabled (any more) is dropped, so the launcher never shows a
 * disabled app. With no pins, everything enabled is in `others`.
 */
export function launcherApps(enabled: readonly string[], pins: readonly string[]) {
  const on = (a: string): a is AppId => isAppId(a) && enabled.includes(a);
  const pinned = [...new Set(pins)].filter(on);
  const others = APP_IDS.filter((a) => on(a) && !pinned.includes(a));
  return { pinned, others };
}

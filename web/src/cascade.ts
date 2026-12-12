import { ALWAYS_ON, APPS, type AppId, disableApp, resolveApps } from '@tunako/contracts/apps';

// The disable/enable preview of the admin console. It runs in the browser from the manifest the contracts
// package ships, so it can never disagree with what `scripts/apps.mjs` does on the server (same functions).

export interface DisablePreview {
  app: AppId;
  /** Home and ID: no preview, the switch is locked. */
  locked: boolean;
  /** Disabled with it, because they require it (`requires` cascades). */
  alsoDisabled: AppId[];
  /** Apps that stay on but lose the features that link to a disabled app (`uses` only warns). */
  lostLinks: Array<{ app: AppId; via: AppId[] }>;
  /** What is left running. */
  remaining: AppId[];
  /** To run in the platform repository. `--yes` because this preview is the confirmation. */
  command: string;
}

export function previewDisable(enabled: readonly AppId[], app: AppId): DisablePreview {
  const command = `node scripts/apps.mjs disable ${app} --yes`;
  if (ALWAYS_ON.includes(app))
    return { app, locked: true, alsoDisabled: [], lostLinks: [], remaining: [...enabled], command };
  const { enabled: remaining, alsoDisabled } = disableApp(enabled, app);
  const gone = [app, ...alsoDisabled];
  const lostLinks = remaining
    .map((r) => ({ app: r, via: gone.filter((g) => APPS[r].uses.includes(g)) }))
    .filter((l) => l.via.length > 0);
  return { app, locked: false, alsoDisabled, lostLinks, remaining, command };
}

export interface EnablePreview {
  app: AppId;
  /** Enabled first because the app requires them. */
  alsoEnabled: AppId[];
  command: string;
}

export function previewEnable(enabled: readonly AppId[], app: AppId): EnablePreview {
  const { added } = resolveApps([...enabled, app]);
  return {
    app,
    alsoEnabled: added.filter((a) => !enabled.includes(a) && a !== app),
    command: `node scripts/apps.mjs enable ${app}`,
  };
}

import { APPS, isAppId } from '@tunako/contracts/apps';
import { AppMark } from '@tunako/react';

/** An app's real mark next to its name; an unknown app id (an old event) shows the id alone. */
export function AppLabel({ app, size = 20 }: { app: string; size?: number }) {
  if (!isAppId(app)) return <>{app}</>;
  return (
    <span className="home-applabel">
      <AppMark app={app} variant="icon" size={size} />
      {APPS[app].name}
    </span>
  );
}

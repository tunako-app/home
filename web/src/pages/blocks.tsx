import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APPS, type AppId, isAppId } from '@tunako/contracts/apps';
import { ApiError, RefCard, urnToUrl, useApi, useApps, useConfig, useDirectory } from '@tunako/react';
import { useState } from 'react';
import { fmtDate, initials, send, type Tile, type Todo, type TodoItem, useHome } from '../api';
import { launcherApps } from '../launcher';
import { loadRecents } from './recents';

const nameOfApp = (app: string) => (isAppId(app) ? APPS[app].name : app);

/** The mark of an app: a rounded square in its family colour with its initial (no icon set ships yet). */
export function AppMark({ app }: { app: AppId }) {
  return (
    <span className={`home-mark tk-family-${APPS[app].family}`} aria-hidden="true">
      {APPS[app].name[0]}
    </span>
  );
}

export function useTodo() {
  const home = useHome();
  return useQuery({ queryKey: ['home', 'todo'], queryFn: () => home.get<Todo>('/api/todo?limit=20') });
}

/** "Vos applis": pins first, then the other enabled apps, then the tiles of outside tools the caller may see. */
export function Launcher() {
  const { enabled, apps: urls } = useConfig();
  const home = useHome();
  const qc = useQueryClient();
  const pins = useQuery({
    queryKey: ['home', 'pins'],
    queryFn: () => home.get<{ apps: string[] }>('/api/me/pins'),
  });
  const tiles = useQuery({ queryKey: ['home', 'tiles'], queryFn: () => home.get<Tile[]>('/api/tiles') });
  const todo = useTodo();
  const setPins = useMutation({
    mutationFn: (apps: string[]) => home.put('/api/me/pins', { apps }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['home', 'pins'] }),
  });
  const { pinned, others } = launcherApps(enabled, pins.data?.apps ?? []);
  // The badge counts the items the to-do list returned for that app (the list is cut at 20).
  const waiting = (app: string) => todo.data?.items.filter((i) => i.app === app).length ?? 0;

  const toggle = (app: AppId) =>
    setPins.mutate(pinned.includes(app) ? pinned.filter((a) => a !== app) : [...pinned, app]);

  const tile = (app: AppId, isPinned: boolean) => (
    <li key={app} className="home-tile">
      <a href={urls[app]} className="home-tile__link">
        <AppMark app={app} />
        <span className="home-tile__name">{APPS[app].name}</span>
        {waiting(app) > 0 ? (
          <span className="tk-badge home-tile__badge">
            {waiting(app)}
            <span className="tk-sr-only"> à traiter</span>
          </span>
        ) : null}
      </a>
      <button
        type="button"
        className="tk-btn tk-btn--ghost tk-btn--small home-tile__pin"
        aria-pressed={isPinned}
        aria-label={`${isPinned ? 'Désépingler' : 'Épingler'} ${APPS[app].name}`}
        onClick={() => toggle(app)}
      >
        {isPinned ? '★' : '☆'}
      </button>
    </li>
  );

  return (
    <section aria-labelledby="h-apps" className="home-block">
      <header className="home-block__head">
        <h2 id="h-apps">Vos applis</h2>
        <span className="tk-muted">Épinglées en premier · {enabled.length} applis activées</span>
      </header>
      <ul className="home-tiles" data-testid="launcher">
        {pinned.map((a) => tile(a, true))}
        {others.map((a) => tile(a, false))}
        {(tiles.data ?? []).map((t) => (
          <li key={t.id} className="home-tile">
            <a href={t.url} className="home-tile__link" target="_blank" rel="noreferrer noopener">
              {t.iconUrl ? (
                <img className="home-mark" src={t.iconUrl} alt="" />
              ) : (
                <span className="home-mark home-mark--ext" aria-hidden="true">
                  {initials(t.name)}
                </span>
              )}
              <span className="home-tile__name">{t.name}</span>
              <span className="tk-muted home-tile__ext">Outil externe</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TodoRow({ item }: { item: TodoItem }) {
  const owner = useApi(item.app as 'tasks');
  const urls = useConfig().apps;
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  // An action is the owning app's own call, made from here with the user's token (todo.yaml).
  const run = useMutation({
    mutationFn: (a: TodoItem['actions'][number]) => send(owner, a.method, a.path, a.body),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['home', 'todo'] });
    },
    onError: (e) =>
      setError(
        e instanceof ApiError ? `${nameOfApp(item.app)} a refusé (${e.status}).` : "Échec de l'action.",
      ),
  });
  return (
    <li className="home-todo__item">
      <div className="home-todo__body">
        <a className="home-todo__title" href={urnToUrl(item.urn, urls[item.app as AppId])}>
          {item.title}
        </a>
        {item.due ? <span className="tk-muted">à faire avant le {fmtDate(item.due)}</span> : null}
        {error ? (
          <span className="tk-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
      <div className="home-todo__actions">
        {item.actions.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`tk-btn tk-btn--small ${a.style === 'primary' ? 'tk-btn--primary' : ''} ${a.style === 'danger' ? 'home-danger' : ''}`}
            disabled={run.isPending}
            onClick={() => run.mutate(a)}
          >
            {a.label}
          </button>
        ))}
      </div>
    </li>
  );
}

/** "À faire": the hub-free aggregate of every enabled app's own to do, grouped by app, with the apps that did not answer. */
export function TodoBlock() {
  const { data, isPending, isError, refetch } = useTodo();
  const groups = new Map<string, TodoItem[]>();
  for (const i of data?.items ?? []) groups.set(i.app, [...(groups.get(i.app) ?? []), i]);
  return (
    <section aria-labelledby="h-todo" className="home-block">
      <header className="home-block__head">
        <h2 id="h-todo">À faire</h2>
        {data ? <span className="tk-badge">{data.count}</span> : null}
      </header>
      {isPending ? <p className="tk-muted">Chargement...</p> : null}
      {isError ? (
        <p className="tk-error" role="alert">
          Impossible de charger votre liste.{' '}
          <button type="button" className="tk-btn tk-btn--small" onClick={() => void refetch()}>
            Réessayer
          </button>
        </p>
      ) : null}
      {data && data.items.length === 0 && data.unavailable.length === 0 ? (
        <p className="tk-muted">Rien ne vous attend.</p>
      ) : null}
      {[...groups].map(([app, items]) => (
        <div key={app} className="home-todo__group">
          <h3>
            {nameOfApp(app)} <span className="tk-muted">{items.length}</span>
          </h3>
          <ul className="tk-list">
            {items.map((i) => (
              <TodoRow key={i.urn} item={i} />
            ))}
          </ul>
        </div>
      ))}
      {data && data.unavailable.length > 0 ? (
        <p className="home-warning" role="status">
          Ces applis n'ont pas répondu : {data.unavailable.map(nameOfApp).join(', ')}.
        </p>
      ) : null}
    </section>
  );
}

interface InboxItem {
  id: number;
  reason: 'mention' | 'assigned';
  actorId: string;
  urn: string;
  createdAt: string;
  read: boolean;
}

const WHAT = { mention: 'vous a mentionné', assigned: 'vous a assigné une tâche' };

/** "Pour vous": the hub's inbox. `filter` is the tab of the mobile screen. */
export function ForYouBlock({
  filter = 'all',
  limit,
}: {
  filter?: 'all' | 'mention' | 'assigned';
  limit?: number;
}) {
  const hub = useApi('hub');
  const qc = useQueryClient();
  const { nameOf } = useDirectory();
  const { data, isPending } = useQuery({
    queryKey: ['inbox'],
    queryFn: () => hub.get<InboxItem[]>('/api/inbox'),
  });
  const markRead = useMutation({
    mutationFn: () => send(hub, 'POST', '/api/inbox/read'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inbox'] }),
  });
  const all = data ?? [];
  const unread = all.filter((i) => !i.read).length;
  const items = all.filter((i) => filter === 'all' || i.reason === filter).slice(0, limit);
  return (
    <section aria-labelledby="h-foryou" className="home-block">
      <header className="home-block__head">
        <h2 id="h-foryou">Pour vous</h2>
        {unread > 0 ? <span className="tk-badge">{unread} non lus</span> : null}
        <button
          type="button"
          className="tk-btn tk-btn--ghost tk-btn--small home-block__aside"
          disabled={unread === 0 || markRead.isPending}
          onClick={() => markRead.mutate()}
        >
          Tout marquer comme lu
        </button>
      </header>
      {isPending ? <p className="tk-muted">Chargement...</p> : null}
      {data && items.length === 0 ? <p className="tk-muted">Rien pour vous pour le moment.</p> : null}
      <ul className="tk-list">
        {items.map((i) => (
          <li key={i.id} className={`home-foryou__item ${i.read ? '' : 'home-foryou__item--unread'}`}>
            <p className="home-foryou__line">
              {!i.read ? <span className="tk-badge">Non lu</span> : null} <strong>{nameOf(i.actorId)}</strong>{' '}
              {WHAT[i.reason]} <span className="tk-muted">{fmtDate(i.createdAt)}</span>
            </p>
            <RefCard urn={i.urn} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * "Réunions du jour" (HOM-04, MVP). Mail serves the calendar and has no contract for it yet, so this is
 * the placeholder of the mockup's block: it shows only when Mail runs, and says what is missing.
 */
export function MeetingsBlock() {
  const { isEnabled } = useApps();
  if (!isEnabled('mail')) return null;
  return (
    <section aria-labelledby="h-meetings" className="home-block">
      <header className="home-block__head">
        <h2 id="h-meetings">Réunions du jour</h2>
      </header>
      <p className="tk-muted">Le calendrier de Mail n'est pas encore branché à Home.</p>
    </section>
  );
}

/** "Récents": the objects opened from the search page on this device (HOM-25 reads no server list yet). */
export function RecentsBlock() {
  const recents = loadRecents();
  return (
    <section aria-labelledby="h-recents" className="home-block">
      <header className="home-block__head">
        <h2 id="h-recents">Récents</h2>
      </header>
      {recents.length === 0 ? (
        <p className="tk-muted">Les objets que vous ouvrez depuis la recherche apparaissent ici.</p>
      ) : (
        <ul className="tk-list">
          {recents.map((urn) => (
            <li key={urn}>
              <RefCard urn={urn} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

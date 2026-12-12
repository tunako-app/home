import { useQuery } from '@tanstack/react-query';
import { useUser } from '@tunako/react';
import { useState } from 'react';
import { useHome, type Widget } from '../api';
import { ForYouBlock, Launcher, MeetingsBlock, RecentsBlock, TodoBlock, useTodo } from './blocks';

const BLOCKS: Record<string, () => React.ReactNode> = {
  apps: () => <Launcher />,
  todo: () => <TodoBlock />,
  'for-you': () => <ForYouBlock limit={4} />,
  meetings: () => <MeetingsBlock />,
  recents: () => <RecentsBlock />,
};

function Greeting() {
  const user = useUser();
  const { data } = useTodo();
  const today = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(),
  );
  return (
    <header className="home-greeting">
      <p className="tk-muted home-greeting__date">{today}</p>
      <h1 className="title-1">Bonjour {user.name.split(' ')[0]}</h1>
      {data ? (
        <p className="tk-muted">
          {data.count === 0
            ? 'Rien ne vous attend.'
            : `${data.count} chose${data.count > 1 ? 's' : ''} vous attendent.`}
        </p>
      ) : null}
    </header>
  );
}

/** The home page: the user's layout decides which blocks, in which order. A kind this build does not know is skipped. */
export function HomePage() {
  const home = useHome();
  const { data } = useQuery({
    queryKey: ['home', 'layout'],
    queryFn: () => home.get<{ widgets: Widget[] }>('/api/me/layout'),
  });
  return (
    <>
      <Greeting />
      <div className="home-grid">
        {(data?.widgets ?? []).map((w) => {
          const block = BLOCKS[w.kind];
          return block ? (
            <div key={w.id} className={`home-cell home-cell--${w.size}`}>
              {block()}
            </div>
          ) : null;
        })}
      </div>
    </>
  );
}

/** Mobile "Home, tableau de bord": what waits for you, today's meetings, recents. */
export function Dashboard() {
  return (
    <div className="home-grid">
      <h1 className="title-2 home-cell home-cell--large">Ce qui vous attend</h1>
      <div className="home-cell home-cell--large">
        <TodoBlock />
      </div>
      <div className="home-cell home-cell--large">
        <MeetingsBlock />
      </div>
      <div className="home-cell home-cell--large">
        <RecentsBlock />
      </div>
    </div>
  );
}

const TABS = [
  ['all', 'Tout'],
  ['mention', 'Mentions'],
  ['assigned', 'À traiter'],
] as const;

/** The full "Pour vous" page (mobile tab, desktop link of the bar's popover). */
export function ForYouPage() {
  const [filter, setFilter] = useState<(typeof TABS)[number][0]>('all');
  return (
    <>
      <div className="home-tabs-row" role="tablist" aria-label="Filtrer Pour vous">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className="tk-btn tk-btn--small"
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <ForYouBlock filter={filter} />
    </>
  );
}

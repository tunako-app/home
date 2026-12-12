import { useQuery } from '@tanstack/react-query';
import { APPS, isAppId } from '@tunako/contracts/apps';
import { RefCard, type SearchHit, useApi, useApps } from '@tunako/react';
import { useSearchParams } from 'react-router';
import { AppLabel } from '../app-label';
import { rememberRecent } from './recents';

/** The hub marks matches with <mark>. Anything else in the text stays text: split, never inject HTML. */
function Snippet({ html }: { html: string }) {
  let offset = 0;
  const parts = html.split(/<mark>(.*?)<\/mark>/g).map((text, i) => {
    const key = offset; // the start of the piece in the text: stable and unique, unlike the array index
    offset += text.length;
    return i % 2 === 1 ? <mark key={key}>{text}</mark> : text;
  });
  return <p className="home-snippet tk-muted">{parts}</p>;
}

const nameOfApp = (app: string) => (isAppId(app) ? APPS[app].name : app);

/** Unified search (HOM-19, HOM-24): the hub's results, grouped by app, filtered by app chips. */
export function SearchPage() {
  const hub = useApi('hub');
  const { apps } = useApps();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const only = params.get('app');
  const term = q.trim();
  const { data, isFetching, isError } = useQuery({
    queryKey: ['search', term],
    enabled: term.length >= 2,
    queryFn: () => hub.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(term)}`),
  });
  const hits = data ?? [];
  const count = (app: string) => hits.filter((h) => h.app === app).length;
  const shown = only ? hits.filter((h) => h.app === only) : hits;
  const groups = [...new Set(shown.map((h) => h.app))];
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v === null || v === '' ? p.delete(k) : p.set(k, v);
    setParams(p, { replace: true });
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a <form role="search"> is the landmark pattern; <search> is not in React's typings */}
      <form role="search" className="home-searchbox" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="search-q" className="tk-sr-only">
          Rechercher dans toutes les applis
        </label>
        <input
          id="search-q"
          type="search"
          className="tk-input"
          placeholder="Rechercher dans toutes les applis"
          value={q}
          onChange={(e) => set({ q: e.target.value })}
          autoComplete="off"
        />
      </form>
      {term.length >= 2 && data ? (
        <h1 className="title-2" aria-live="polite">
          {hits.length} résultat{hits.length > 1 ? 's' : ''} pour « {term} »
        </h1>
      ) : null}
      <p className="tk-muted">
        Dans {apps.length} applis activées. Vous ne voyez que ce que vos droits permettent.
      </p>
      <fieldset className="home-filters">
        <legend className="tk-sr-only">Filtrer par appli</legend>
        <button
          type="button"
          className="tk-btn tk-btn--small"
          aria-pressed={!only}
          onClick={() => set({ app: null })}
        >
          Tous les résultats · {hits.length}
        </button>
        {apps.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`tk-btn tk-btn--small tk-family-${a.family}`}
            aria-pressed={only === a.id}
            disabled={hits.length > 0 && count(a.id) === 0}
            onClick={() => set({ app: only === a.id ? null : a.id })}
          >
            <AppLabel app={a.id} size={16} /> · {count(a.id)}
          </button>
        ))}
      </fieldset>
      {term.length < 2 ? <p className="tk-muted">Tapez au moins deux lettres.</p> : null}
      {isFetching && !data ? <p className="tk-muted">Recherche...</p> : null}
      {isError ? (
        <p className="tk-error" role="alert">
          La recherche est indisponible pour le moment.
        </p>
      ) : null}
      {data && hits.length === 0 ? <p className="tk-muted">Aucun résultat.</p> : null}
      {groups.map((app) => (
        <section key={app} className="home-block" aria-label={nameOfApp(app)}>
          <header className="home-block__head">
            <h2>
              <AppLabel app={app} />
            </h2>
            <span className="tk-muted">
              {shown.filter((h) => h.app === app).length} résultat
              {shown.filter((h) => h.app === app).length > 1 ? 's' : ''}
            </span>
          </header>
          <ul className="tk-list">
            {shown
              .filter((h) => h.app === app)
              .map((h) => (
                <li key={h.urn} onClickCapture={() => rememberRecent(h.urn)}>
                  <RefCard urn={h.urn} />
                  {h.snippet ? <Snippet html={h.snippet} /> : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

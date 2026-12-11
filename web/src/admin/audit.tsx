import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APP_IDS, APPS } from '@tunako/contracts/apps';
import { useEffect, useState } from 'react';
import { fmtDate, useHome } from '../api';

interface Entry {
  id: string;
  at: string;
  app: string;
  type: string;
  subject: string;
  actorId: string;
}

/** Console, "Journal d'audit": the unified journal, filters, and the retention setting (12 months by default). */
export function AdminAudit() {
  const home = useHome();
  const qc = useQueryClient();
  const [filters, setFilters] = useState({ app: '', actorId: '', type: '' });
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  const { data, hasNextPage, fetchNextPage, isPending } = useInfiniteQuery({
    queryKey: ['home', 'audit', query.toString()],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams(query);
      if (pageParam) q.set('cursor', pageParam);
      return home.get<{ items: Entry[]; nextCursor: string | null }>(`/api/admin/audit?${q}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const settings = useQuery({
    queryKey: ['home', 'settings'],
    queryFn: () => home.get<{ auditRetentionMonths: number }>('/api/admin/settings'),
  });
  const [months, setMonths] = useState('12');
  useEffect(() => {
    if (settings.data) setMonths(String(settings.data.auditRetentionMonths));
  }, [settings.data]);
  const save = useMutation({
    mutationFn: () => home.put('/api/admin/settings', { auditRetentionMonths: Number(months) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['home', 'settings'] });
      void qc.invalidateQueries({ queryKey: ['home', 'audit'] });
    },
  });
  const entries = data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <h1 className="title-2">Journal d'audit</h1>
      <form
        className="home-block home-fields home-fields--inline"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <label>
          Conservation (mois)
          <input
            className="tk-input"
            type="number"
            min={1}
            step={1}
            value={months}
            onChange={(e) => setMonths(e.target.value)}
          />
        </label>
        <button type="submit" className="tk-btn" disabled={save.isPending}>
          Enregistrer
        </button>
        {save.isError ? (
          <span className="tk-error" role="alert">
            Durée refusée.
          </span>
        ) : null}
      </form>
      <div className="home-fields home-fields--inline">
        <label>
          Appli
          <select
            className="tk-input"
            value={filters.app}
            onChange={(e) => setFilters({ ...filters, app: e.target.value })}
          >
            <option value="">Toutes</option>
            {APP_IDS.map((a) => (
              <option key={a} value={a}>
                {APPS[a].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Personne (identifiant)
          <input
            className="tk-input"
            value={filters.actorId}
            onChange={(e) => setFilters({ ...filters, actorId: e.target.value })}
          />
        </label>
        <label>
          Type d'événement
          <input
            className="tk-input"
            placeholder="app.tunako.drive.file.shared"
            value={filters.type}
            onChange={(e) => setFilters({ ...filters, type: e.target.value })}
          />
        </label>
      </div>
      <table className="home-table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Appli</th>
            <th scope="col">Événement</th>
            <th scope="col">Objet</th>
            <th scope="col">Auteur</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td>{fmtDate(e.at)}</td>
              <td>{e.app}</td>
              <td>{e.type.replace('app.tunako.', '')}</td>
              <td className="home-break">{e.subject}</td>
              <td>{e.actorId}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!isPending && entries.length === 0 ? <p className="tk-muted">Aucune entrée.</p> : null}
      {hasNextPage ? (
        <button type="button" className="tk-btn" onClick={() => void fetchNextPage()}>
          Plus d'entrées
        </button>
      ) : null}
    </>
  );
}

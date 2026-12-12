import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@tunako/react';
import { useState } from 'react';
import { fmtDate, useHome } from '../api';
import { AppLabel } from '../app-label';

interface Request {
  id: string;
  kind: 'access' | 'erasure';
  subjectUserId: string;
  status: 'collecting' | 'ready' | 'closed';
  note: string | null;
  createdAt: string;
  collection: Array<{ app: string; status: string; summary: string | null; exportFileUrn: string | null }>;
}

const STATUS = { collecting: 'En collecte', ready: 'Prête', closed: 'Clôturée' };
const APP_STATUS: Record<string, string> = {
  pending: 'En attente',
  done: 'Fait',
  partial: 'Partiel',
  failed: 'Échec',
  'not-enabled': 'Appli non activée',
};

/** Console, "Demandes RGPD": the queue, each app's answer, and closing once every enabled app has answered. */
export function AdminPrivacy() {
  const home = useHome();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['home', 'privacy'],
    queryFn: () => home.get<Request[]>('/api/admin/privacy-requests'),
    refetchInterval: 10_000, // the apps answer through events: no push to the browser for it yet
  });
  const [form, setForm] = useState({ kind: 'access', subjectUserId: '', note: '' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['home', 'privacy'] });
  const open = useMutation({
    mutationFn: () => home.post('/api/admin/privacy-requests', { ...form, note: form.note || undefined }),
    onSuccess: () => {
      setForm({ ...form, subjectUserId: '', note: '' });
      void refresh();
    },
  });
  const close = useMutation({
    mutationFn: (id: string) => home.post(`/api/admin/privacy-requests/${id}/close`, {}),
    onSuccess: refresh,
  });
  return (
    <>
      <h1 className="title-2">Demandes RGPD</h1>
      <form
        className="home-block home-fields home-fields--inline"
        onSubmit={(e) => {
          e.preventDefault();
          open.mutate();
        }}
      >
        <label>
          Type
          <select
            className="tk-input"
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value })}
          >
            <option value="access">Accès</option>
            <option value="erasure">Effacement</option>
          </select>
        </label>
        <label>
          Personne (identifiant)
          <input
            className="tk-input"
            required
            value={form.subjectUserId}
            onChange={(e) => setForm({ ...form, subjectUserId: e.target.value })}
          />
        </label>
        <label>
          Note
          <input
            className="tk-input"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </label>
        <button type="submit" className="tk-btn tk-btn--primary" disabled={open.isPending}>
          Ouvrir la demande
        </button>
        {open.error instanceof ApiError ? (
          <span className="tk-error" role="alert">
            Refusée : {String((open.error.body as { message?: string })?.message ?? open.error.status)}
          </span>
        ) : null}
      </form>
      {data?.length === 0 ? <p className="tk-muted">Aucune demande.</p> : null}
      <ul className="tk-list">
        {data?.map((r) => (
          <li key={r.id} className="home-block" data-testid="privacy-request">
            <header className="home-block__head">
              <h2>
                {r.kind === 'access' ? 'Accès' : 'Effacement'} : {r.subjectUserId}
              </h2>
              <span className={`tk-badge ${r.status === 'ready' ? 'home-ok' : ''}`}>{STATUS[r.status]}</span>
              <span className="tk-muted">{fmtDate(r.createdAt)}</span>
              {r.status !== 'closed' ? (
                <button
                  type="button"
                  className="tk-btn tk-btn--small home-block__aside"
                  disabled={r.status !== 'ready'}
                  onClick={() => close.mutate(r.id)}
                >
                  Clôturer
                </button>
              ) : null}
            </header>
            {r.note ? <p className="tk-muted">{r.note}</p> : null}
            <ul className="home-collection">
              {r.collection
                .filter((c) => c.status !== 'not-enabled')
                .map((c) => (
                  <li key={c.app}>
                    <strong>
                      <AppLabel app={c.app} />
                    </strong>{' '}
                    : {APP_STATUS[c.status]}
                    {c.summary ? <span className="tk-muted"> · {c.summary}</span> : null}
                    {c.exportFileUrn ? <span className="tk-muted"> · export {c.exportFileUrn}</span> : null}
                  </li>
                ))}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}

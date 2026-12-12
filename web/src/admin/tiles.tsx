import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@tunako/react';
import { useState } from 'react';
import { type Tile, useHome } from '../api';

/** Console, "Outils externes": a tile per outside tool, visible by ID group (empty = everybody). */
export function AdminTiles() {
  const home = useHome();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['home', 'admin-tiles'],
    queryFn: () => home.get<Tile[]>('/api/admin/tiles'),
  });
  const [form, setForm] = useState({ name: '', url: '', groups: '' });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['home', 'admin-tiles'] });
    void qc.invalidateQueries({ queryKey: ['home', 'tiles'] });
  };
  const add = useMutation({
    mutationFn: () =>
      home.post('/api/admin/tiles', {
        name: form.name,
        url: form.url,
        groupIds: form.groups
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      setForm({ name: '', url: '', groups: '' });
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => home.del(`/api/admin/tiles/${id}`),
    onSuccess: refresh,
  });
  return (
    <>
      <h1 className="title-2">Outils externes</h1>
      <p className="tk-muted">
        Une tuile pour un outil maison (ERP, intranet), visible par les groupes ID choisis.
      </p>
      <form
        className="home-block home-fields"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <label>
          Nom
          <input
            className="tk-input"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label>
          Adresse
          <input
            className="tk-input"
            type="url"
            required
            placeholder="https://"
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
        </label>
        <label>
          Groupes ID (identifiants séparés par des virgules, vide = tout le monde)
          <input
            className="tk-input"
            value={form.groups}
            onChange={(e) => setForm({ ...form, groups: e.target.value })}
          />
        </label>
        <div className="home-actions">
          <button type="submit" className="tk-btn tk-btn--primary" disabled={add.isPending}>
            Ajouter la tuile
          </button>
          {add.error instanceof ApiError ? (
            <span className="tk-error" role="alert">
              Refusée : {String((add.error.body as { message?: string })?.message ?? add.error.status)}
            </span>
          ) : null}
        </div>
      </form>
      <table className="home-table">
        <thead>
          <tr>
            <th scope="col">Nom</th>
            <th scope="col">Adresse</th>
            <th scope="col">Groupes</th>
            <th scope="col">
              <span className="tk-sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {data?.map((t) => (
            <tr key={t.id}>
              <th scope="row">{t.name}</th>
              <td>{t.url}</td>
              <td>{t.groupIds.length ? t.groupIds.join(', ') : 'Tout le monde'}</td>
              <td>
                <button
                  type="button"
                  className="tk-btn tk-btn--small"
                  aria-label={`Retirer ${t.name}`}
                  onClick={() => remove.mutate(t.id)}
                >
                  Retirer
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data?.length === 0 ? <p className="tk-muted">Aucune tuile.</p> : null}
    </>
  );
}

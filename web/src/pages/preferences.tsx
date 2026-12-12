import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APP_IDS, APPS } from '@tunako/contracts/apps';
import { useApps, useConfig } from '@tunako/react';
import { useEffect, useState } from 'react';
import { useHome } from '../api';
import { AppLabel } from '../app-label';

interface Channels {
  bell: boolean;
  push: boolean;
  mail: boolean;
}
interface Prefs {
  apps: Record<string, Channels>;
  default?: Channels;
  digest: 'none' | 'hourly' | 'daily';
  quietHours: { enabled: boolean; from?: string; to?: string; timezone?: string };
}
interface Push {
  id: string;
  platform: string;
  deviceName: string | null;
  createdAt: string;
}

const CHANNELS = [
  ['bell', 'Cloche'],
  ['push', 'Push'],
  ['mail', 'Mail'],
] as const;

/** Notification preferences (HOM-29): app x channel, digest, quiet hours; plus the phones that get pushes. */
export function Preferences() {
  const home = useHome();
  const qc = useQueryClient();
  const { apps } = useApps();
  const config = useConfig();
  const { data } = useQuery({
    queryKey: ['home', 'prefs'],
    queryFn: () => home.get<Prefs>('/api/me/notification-preferences'),
  });
  const push = useQuery({
    queryKey: ['home', 'push'],
    queryFn: () => home.get<Push[]>('/api/me/push-subscriptions'),
  });
  const [draft, setDraft] = useState<Prefs | null>(null);
  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);
  const save = useMutation({
    mutationFn: (p: Prefs) => home.put<Prefs>('/api/me/notification-preferences', p),
    onSuccess: (p) => qc.setQueryData(['home', 'prefs'], p),
  });
  const reset = useMutation({
    mutationFn: () => home.del('/api/me/notification-preferences'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['home', 'prefs'] }),
  });
  const removePush = useMutation({
    mutationFn: (id: string) => home.del(`/api/me/push-subscriptions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['home', 'push'] }),
  });
  if (!draft) return <p className="tk-muted">Chargement...</p>;

  const fallback: Channels = draft.default ?? { bell: true, push: true, mail: false };
  const of = (app: string) => draft.apps[app] ?? fallback;
  const toggle = (app: string, ch: keyof Channels) =>
    setDraft({ ...draft, apps: { ...draft.apps, [app]: { ...of(app), [ch]: !of(app)[ch] } } });
  const quiet = (patch: Partial<Prefs['quietHours']>) =>
    setDraft({ ...draft, quietHours: { ...draft.quietHours, ...patch } });

  return (
    <>
      <h1 className="title-2">Préférences de notification</h1>
      <form
        className="home-block"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(draft);
        }}
      >
        <table className="home-table">
          <caption className="tk-sr-only">Canaux de notification par appli</caption>
          <thead>
            <tr>
              <th scope="col">Appli</th>
              {CHANNELS.map(([id, label]) => (
                <th key={id} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {APP_IDS.filter((a) => apps.some((x) => x.id === a)).map((app) => (
              <tr key={app}>
                <th scope="row">
                  <AppLabel app={app} />
                </th>
                {CHANNELS.map(([ch, label]) => (
                  <td key={ch}>
                    <input
                      type="checkbox"
                      checked={of(app)[ch]}
                      aria-label={`${APPS[app].name}, ${label}`}
                      onChange={() => toggle(app, ch)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="home-fields">
          <label>
            Mail récapitulatif
            <select
              className="tk-input"
              value={draft.digest}
              onChange={(e) => setDraft({ ...draft, digest: e.target.value as Prefs['digest'] })}
            >
              <option value="none">Un mail par événement</option>
              <option value="hourly">Un mail par heure</option>
              <option value="daily">Un mail par jour</option>
            </select>
          </label>
          <label className="home-check">
            <input
              type="checkbox"
              checked={draft.quietHours.enabled}
              onChange={(e) => quiet({ enabled: e.target.checked })}
            />
            Plages silencieuses
          </label>
          {draft.quietHours.enabled ? (
            <div className="home-fields__row">
              <label>
                De
                <input
                  type="time"
                  className="tk-input"
                  value={draft.quietHours.from ?? '22:00'}
                  onChange={(e) => quiet({ from: e.target.value })}
                />
              </label>
              <label>
                À
                <input
                  type="time"
                  className="tk-input"
                  value={draft.quietHours.to ?? '07:00'}
                  onChange={(e) => quiet({ to: e.target.value })}
                />
              </label>
            </div>
          ) : null}
        </div>
        <div className="home-actions">
          <button type="submit" className="tk-btn tk-btn--primary" disabled={save.isPending}>
            Enregistrer
          </button>
          <button type="button" className="tk-btn" onClick={() => reset.mutate()}>
            Revenir aux valeurs de l'organisation
          </button>
          {save.isSuccess ? <span role="status">Enregistré.</span> : null}
          {save.isError ? (
            <span className="tk-error" role="alert">
              Valeurs refusées.
            </span>
          ) : null}
        </div>
      </form>

      <section className="home-block" aria-labelledby="h-push">
        <h2 id="h-push">Appareils qui reçoivent les notifications push</h2>
        {push.data?.length === 0 ? <p className="tk-muted">Aucun appareil.</p> : null}
        <ul className="tk-list">
          {push.data?.map((s) => (
            <li key={s.id} className="home-row">
              <span>
                {s.deviceName ?? s.platform} <span className="tk-muted">({s.platform})</span>
              </span>
              <button type="button" className="tk-btn tk-btn--small" onClick={() => removePush.mutate(s.id)}>
                Retirer
              </button>
            </li>
          ))}
        </ul>
        <p className="tk-muted">
          Langue, appareil et passkey se règlent dans <a href={config.apps.id}>Tunako ID</a>.
        </p>
      </section>
    </>
  );
}

import { useQuery } from '@tanstack/react-query';
import { fmtDate, useHome } from '../api';
import { AppLabel } from '../app-label';

interface Backup {
  app: string;
  status: 'ok' | 'failed';
  finishedAt: string;
  durationSeconds: number;
  sizeBytes: number | null;
  message: string | null;
  alert: boolean;
}

const size = (b: number | null) =>
  b === null ? '' : b > 1e9 ? `${(b / 1e9).toFixed(1)} Go` : `${Math.max(1, Math.round(b / 1e6))} Mo`;

/** Console, "Sauvegarde": the last backup each app reported, an alert when it failed or is older than a day. */
export function AdminBackups() {
  const home = useHome();
  const { data } = useQuery({
    queryKey: ['home', 'backups'],
    queryFn: () => home.get<Backup[]>('/api/admin/backups'),
    refetchInterval: 60_000,
  });
  const alerts = data?.filter((b) => b.alert) ?? [];
  return (
    <>
      <h1 className="title-2">Sauvegarde</h1>
      {alerts.length > 0 ? (
        <p className="home-alert" role="alert">
          Sauvegarde à vérifier :{' '}
          {alerts.map((b, i) => (
            <span key={b.app}>
              {i > 0 ? ', ' : ''}
              <AppLabel app={b.app} />
            </span>
          ))}
          .
        </p>
      ) : null}
      {data?.length === 0 ? <p className="tk-muted">Aucune appli n'a encore signalé de sauvegarde.</p> : null}
      <table className="home-table">
        <thead>
          <tr>
            <th scope="col">Appli</th>
            <th scope="col">Dernière sauvegarde</th>
            <th scope="col">Durée</th>
            <th scope="col">Taille</th>
            <th scope="col">État</th>
          </tr>
        </thead>
        <tbody>
          {data?.map((b) => (
            <tr key={b.app}>
              <th scope="row">
                <AppLabel app={b.app} />
              </th>
              <td>{fmtDate(b.finishedAt)}</td>
              <td>{b.durationSeconds} s</td>
              <td>{size(b.sizeBytes)}</td>
              <td>
                <span className={`tk-badge ${b.alert ? 'home-danger-badge' : 'home-ok'}`}>
                  {b.status === 'failed' ? 'Échec' : b.alert ? 'Trop ancienne' : 'Réussie'}
                </span>
                {b.message ? <span className="tk-muted"> {b.message}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

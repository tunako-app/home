import { useQuery } from '@tanstack/react-query';
import { APPS, type AppId, type Family } from '@tunako/contracts/apps';
import { useEffect, useRef, useState } from 'react';
import { useHome } from '../api';
import { AppLabel } from '../app-label';
import { type DisablePreview, previewDisable, previewEnable } from '../cascade';

interface AdminApp {
  id: AppId;
  name: string;
  enabled: boolean;
  locked: boolean;
  requires: AppId[];
  uses: AppId[];
}

const FAMILIES: Array<[Family, string]> = [
  ['talk', 'Échanger'],
  ['create', 'Produire'],
  ['organise', "S'organiser"],
  ['run', 'Faire tourner'],
];
const names = (ids: AppId[]) => (ids.length ? ids.map((i) => APPS[i].name).join(', ') : 'Aucune');

/** The command is the only way to apply a change: every service reads TUNAKO_APPS at start. */
function Preview({ app, enabledIds, onClose }: { app: AdminApp; enabledIds: AppId[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const off = app.enabled;
  const disable: DisablePreview | null = off ? previewDisable(enabledIds, app.id) : null;
  const enable = off ? null : previewEnable(enabledIds, app.id);
  const command = disable?.command ?? enable?.command ?? '';
  const count = disable ? 1 + disable.alsoDisabled.length : 1 + (enable?.alsoEnabled.length ?? 0);
  return (
    <dialog ref={ref} className="home-dialog" aria-labelledby="dlg-title" onClose={onClose}>
      <h2 id="dlg-title">{off ? `Désactiver ${app.name} ?` : `Activer ${app.name} ?`}</h2>
      {disable ? (
        <>
          <p>
            {disable.alsoDisabled.length === 0
              ? `Aucune autre appli ne requiert ${app.name}.`
              : `${disable.alsoDisabled.length} appli${disable.alsoDisabled.length > 1 ? 's requièrent' : ' requiert'} ${app.name} : ${disable.alsoDisabled.length > 1 ? 'elles sont désactivées' : 'elle est désactivée'} avec lui.`}
          </p>
          <h3>Ce qui sera désactivé (cascade « requiert »)</h3>
          <ul className="tk-list">
            <li>
              <strong>
                <AppLabel app={app.id} />
              </strong>{' '}
              : l'appli que vous désactivez
            </li>
            {disable.alsoDisabled.map((a) => (
              <li key={a}>
                <strong>
                  <AppLabel app={a} />
                </strong>{' '}
                : requiert{' '}
                {names(APPS[a].requires.filter((r) => [app.id, ...disable.alsoDisabled].includes(r)))}
              </li>
            ))}
          </ul>
          {disable.lostLinks.length > 0 ? (
            <>
              <h3>Liens perdus (« utilise »)</h3>
              <ul className="tk-list">
                {disable.lostLinks.map((l) => (
                  <li key={l.app}>
                    <strong>
                      <AppLabel app={l.app} />
                    </strong>{' '}
                    : ses boutons et cartes vers {names(l.via)} disparaissent
                  </li>
                ))}
              </ul>
              <p className="tk-muted">Ces applis restent actives.</p>
            </>
          ) : null}
          <p className="home-warning">
            Les données sont conservées. Réactivez l'appli et tout revient, droits compris.
          </p>
        </>
      ) : (
        <p>
          {enable?.alsoEnabled.length
            ? `${names(enable.alsoEnabled)} sera activée d'abord : ${app.name} en dépend.`
            : `${app.name} ne requiert aucune autre appli.`}
        </p>
      )}
      <h3>Pour appliquer, sur le serveur</h3>
      <p className="tk-muted">
        Dans le dépôt de la plateforme. Chaque service lit la liste des applis à son démarrage.
      </p>
      <pre className="home-command">
        <code>{command}</code>
      </pre>
      <div className="home-actions">
        <button type="button" className="tk-btn" onClick={() => ref.current?.close()}>
          Fermer
        </button>
        <button
          type="button"
          className="tk-btn tk-btn--primary"
          onClick={() => {
            void navigator.clipboard?.writeText(command).then(() => setCopied(true));
          }}
        >
          Copier la commande ({count} appli{count > 1 ? 's' : ''})
        </button>
        {copied ? <span role="status">Copiée.</span> : null}
      </div>
    </dialog>
  );
}

/** Console, "Applis": by family, state, requires and uses, with the preview dialogs. Read only: nothing is applied here. */
export function AdminApps() {
  const home = useHome();
  const { data } = useQuery({
    queryKey: ['home', 'admin-apps'],
    queryFn: () => home.get<AdminApp[]>('/api/admin/apps'),
  });
  const [open, setOpen] = useState<AdminApp | null>(null);
  if (!data) return <p className="tk-muted">Chargement...</p>;
  const enabledIds = data.filter((a) => a.enabled).map((a) => a.id);
  const off = data.filter((a) => !a.enabled);
  return (
    <>
      <header className="home-block__head">
        <h1 className="title-2">Applis</h1>
        <span className="tk-badge">
          {enabledIds.length} applis actives sur {data.length}
        </span>
      </header>
      {off.length > 0 ? (
        <p className="tk-muted">
          {off.length} inactives : {off.map((a) => a.name).join(', ')}
        </p>
      ) : null}
      <aside className="home-note">
        <p>
          <strong>Les applis se choisissent au démarrage de l'organisation.</strong> Un changement est préparé
          ici, avec ses conséquences, puis appliqué sur le serveur avec{' '}
          <code>node scripts/apps.mjs enable|disable &lt;appli&gt;</code>.
        </p>
        <p>Home et ID restent actives pour tout le monde, sans exception.</p>
        <p>
          <strong>Requiert</strong> est bloquant : désactiver une appli requise désactive celles qui en
          dépendent, après un aperçu. <strong>Utilise</strong> est un simple avertissement : l'appli reste
          active, seuls ses boutons et ses cartes liés disparaissent.
        </p>
      </aside>
      {FAMILIES.map(([family, label]) => {
        const rows = data.filter((a) => APPS[a.id].family === family);
        return (
          <section key={family} className="home-block" aria-label={label}>
            <h2>
              {label}{' '}
              <span className="tk-muted">
                · {rows.filter((r) => r.enabled).length} sur {rows.length} actives
              </span>
            </h2>
            <table className="home-table">
              <thead>
                <tr>
                  <th scope="col">Appli</th>
                  <th scope="col">Requiert</th>
                  <th scope="col">Utilise</th>
                  <th scope="col">État</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">
                      <AppLabel app={a.id} size={24} />
                    </th>
                    <td>{names(a.requires)}</td>
                    <td>{names(a.uses)}</td>
                    <td>
                      {a.locked ? (
                        <span className="tk-badge" title="Home et ID ne se désactivent jamais">
                          Toujours active
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="tk-btn tk-btn--small"
                          aria-label={`${a.enabled ? 'Désactiver' : 'Activer'} ${a.name}`}
                          onClick={() => setOpen(a)}
                        >
                          {a.enabled ? 'Active' : 'Inactive'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      {open ? <Preview app={open} enabledIds={enabledIds} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

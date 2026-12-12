import { NavLink, Outlet } from 'react-router';
import { useAdminState } from '../App';

/** The console. A person who is not an admin gets the "Accès refusé" page (spec section 6), not an empty console. */
export function AdminLayout() {
  const state = useAdminState();
  if (state === 'loading') return <p className="tk-muted">Chargement...</p>;
  if (state === 'no') {
    return (
      <section className="home-block" role="alert">
        <h1 className="title-2">Accès refusé</h1>
        <p>La console d'administration est réservée aux administrateurs de l'organisation.</p>
        <NavLink to="/" className="tk-btn">
          Retour à Home
        </NavLink>
      </section>
    );
  }
  return (
    <div className="home-admin">
      <nav className="home-admin__nav" aria-label="Administration">
        <NavLink to="/admin" end>
          Applis
        </NavLink>
        <NavLink to="/admin/tiles">Outils externes</NavLink>
        <NavLink to="/admin/audit">Journal d'audit</NavLink>
        <NavLink to="/admin/privacy">Demandes RGPD</NavLink>
        <NavLink to="/admin/backups">Sauvegarde</NavLink>
      </nav>
      <div className="home-admin__body">
        <Outlet />
      </div>
    </div>
  );
}

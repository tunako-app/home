import { useQueryClient } from '@tanstack/react-query';
import { ApiError, AppMark, TunakoBar, useIsAdmin, useUser } from '@tunako/react';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
import { AdminApps } from './admin/apps';
import { AdminAudit } from './admin/audit';
import { AdminBackups } from './admin/backups';
import { AdminLayout } from './admin/layout';
import { AdminPrivacy } from './admin/privacy';
import { AdminTiles } from './admin/tiles';
import { useHome } from './api';
import { Help } from './pages/help';
import { Dashboard, ForYouPage, HomePage } from './pages/home';
import { Preferences } from './pages/preferences';
import { SearchPage } from './pages/search';

/** Admin = the token's `role`, else the admin routes answer 200 for the caller (Home has no `/me` route for it). */
function useAdminProbe() {
  const home = useHome();
  return async () => {
    try {
      await home.get('/api/admin/settings');
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) return false;
      throw e;
    }
  };
}

export function useAdminState(): 'loading' | 'yes' | 'no' {
  const { id, role } = useUser();
  const probe = useAdminProbe();
  const admin = useIsAdmin(probe);
  // useIsAdmin is false while the probe runs; the admin page must tell "not yet" from "no". Same cache
  // entry, read after useIsAdmin so this component re-renders when the probe settles.
  const settled = useQueryClient().getQueryState(['is-admin', id])?.status !== 'pending';
  return admin ? 'yes' : role === undefined && !settled ? 'loading' : 'no';
}

/** No `create` on the bar: Home owns no document type, the "Nouveau" entries belong to the apps that do. */
function Shell() {
  const admin = useAdminState() === 'yes';
  const probe = useAdminProbe();
  return (
    <div className="home-shell">
      <TunakoBar isAdminProbe={probe} />
      <nav className="home-subbar" aria-label="Home">
        <span className="home-subbar__name">
          <AppMark app="home" variant="icon" size={22} />
          Home
        </span>
        <NavLink to="/" end>
          Accueil
        </NavLink>
        <NavLink to="/search">Recherche</NavLink>
        {admin ? <NavLink to="/admin">Administration</NavLink> : null}
      </nav>
      <main className="home-main">
        <Outlet />
      </main>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<HomePage />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="for-you" element={<ForYouPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="settings/notifications" element={<Preferences />} />
        <Route path="preferences" element={<Navigate to="/settings/notifications" replace />} />
        <Route path="help" element={<Help />} />
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<AdminApps />} />
          <Route path="tiles" element={<AdminTiles />} />
          <Route path="audit" element={<AdminAudit />} />
          <Route path="privacy" element={<AdminPrivacy />} />
          <Route path="backups" element={<AdminBackups />} />
        </Route>
        <Route path="*" element={<p className="tk-muted">Cette page n'existe pas.</p>} />
      </Route>
    </Routes>
  );
}

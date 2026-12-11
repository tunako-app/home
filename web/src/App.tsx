import { useQuery } from '@tanstack/react-query';
import { ApiError, TunakoBar } from '@tunako/react';
import { useEffect } from 'react';
import { NavLink, Outlet, Route, Routes } from 'react-router';
import { AdminApps } from './admin/apps';
import { AdminAudit } from './admin/audit';
import { AdminBackups } from './admin/backups';
import { AdminLayout } from './admin/layout';
import { AdminPrivacy } from './admin/privacy';
import { AdminTiles } from './admin/tiles';
import { useHome } from './api';
import { Dashboard, ForYouPage, HomePage } from './pages/home';
import { Preferences } from './pages/preferences';
import { SearchPage } from './pages/search';

/** Admin = the admin routes answer 200 for the caller (403 otherwise). Home has no `/me` route for it. */
export function useAdminState(): 'loading' | 'yes' | 'no' {
  const home = useHome();
  const { data } = useQuery({
    queryKey: ['home', 'is-admin'],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      try {
        await home.get('/api/admin/settings');
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) return false;
        throw e;
      }
    },
  });
  return data === undefined ? 'loading' : data ? 'yes' : 'no';
}

export const useIsAdmin = () => useAdminState() === 'yes';

function Shell() {
  const admin = useIsAdmin();

  // Ctrl K (HOM-16): the bar's own search field takes the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('.tk-bar__search input')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="home-shell">
      <TunakoBar />
      <nav className="home-subbar" aria-label="Home">
        <span className="home-subbar__name">Home</span>
        <NavLink to="/" end>
          Accueil
        </NavLink>
        <NavLink to="/search">Recherche</NavLink>
        {admin ? <NavLink to="/admin">Administration</NavLink> : null}
      </nav>
      <main className="home-main">
        <Outlet />
      </main>
      {/* The phone's bottom bar (mobile mockups): same four places as the mockups. */}
      <nav className="home-tabs" aria-label="Navigation mobile">
        <NavLink to="/" end>
          Applis
        </NavLink>
        <NavLink to="/search">Recherche</NavLink>
        <NavLink to="/for-you">Pour vous</NavLink>
        <NavLink to="/preferences">Moi</NavLink>
      </nav>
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
        <Route path="preferences" element={<Preferences />} />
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

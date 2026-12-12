import { Link } from 'react-router';

/** The bar's "Aide" link points here: a short page, until the suite has a help centre of its own. */
export function Help() {
  return (
    <section className="home-block" aria-labelledby="h-help">
      <h1 id="h-help" className="title-2">
        Aide
      </h1>
      <ul className="tk-list">
        <li>
          Cherchez dans toutes vos applis avec <kbd>Ctrl</kbd> + <kbd>K</kbd>, ou depuis la page{' '}
          <Link to="/search">Recherche</Link>.
        </li>
        <li>
          Ce qui vous attend, toutes applis confondues, est sur l'<Link to="/">accueil</Link> ; ce qui vous
          concerne est dans <Link to="/for-you">Pour vous</Link>.
        </li>
        <li>
          Choisissez ce qui vous notifie et quand dans les{' '}
          <Link to="/settings/notifications">préférences de notification</Link>.
        </li>
        <li>Une question sur votre organisation : contactez les administrateurs de Tunako.</li>
      </ul>
    </section>
  );
}

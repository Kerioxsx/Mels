import type { Route } from '../router';
import { Icon } from './Icon';

const TABS = [
  { href: '#/home', label: 'Home', icon: 'home', match: ['home'] },
  { href: '#/closet', label: 'My Closet', icon: 'hanger', match: ['closet', 'item', 'itemNew', 'itemEdit'] },
  { href: '#/studio', label: 'Studio', icon: 'studio', match: ['studio', 'outfits'] },
  { href: '#/calendar', label: 'Calendar', icon: 'calendar', match: ['calendar'] },
  { href: '#/profile', label: 'Profile', icon: 'user', match: ['profile'] },
];

export function BottomNav({ route }: { route: Route }) {
  return (
    <nav className="bottom-nav" aria-label="Main">
      <ul>
        {TABS.map((t) => {
          const active = t.match.includes(route.name);
          return (
            <li key={t.href}>
              <a href={t.href} aria-current={active ? 'page' : undefined} className={active ? 'active' : ''}>
                <Icon name={t.icon} size={22} />
                <span>{t.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Desktop-style top bar: decorative clock + app name. Not required for navigation. */
export function TopBar({ saveFailed }: { saveFailed: boolean }) {
  return (
    <header className="topbar">
      <a href="#/home" className="logo" aria-label="CLOSET.EXE home">
        <svg width="22" height="22" viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges">
          <path fill="var(--primary-strong)" d="M3 2h3v1h1v1h2V3h1V2h3v1h1v1h1v4h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4v-1H3V9H2V8H1V4h1V3h1z" />
          <path fill="var(--primary)" d="M3 3h3v1h1v1h2V4h1V3h3v1h1v4h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4V9H3V8H2V4h1z" />
          <path fill="#fff" d="M3 4h2v1H4v2H3z" />
        </svg>
        <span>
          CLOSET<span className="logo-dot">.EXE</span>
        </span>
      </a>
      {saveFailed && (
        <span className="badge badge-danger" role="alert">
          <Icon name="warning" size={14} /> Couldn’t save — storage full?
        </span>
      )}
      <span className="topbar-status" aria-hidden="true">
        <Icon name="lock" size={14} /> private
      </span>
    </header>
  );
}

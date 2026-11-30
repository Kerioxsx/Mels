import { useEffect, useState } from 'react';

// Tiny hash router: works from file://, static hosting, and iOS home-screen web apps.
export type Route =
  | { name: 'home' }
  | { name: 'closet' }
  | { name: 'item'; id: string }
  | { name: 'itemNew'; duplicateOf?: string }
  | { name: 'itemEdit'; id: string }
  | { name: 'studio'; id?: string; add?: string; fresh?: boolean; draft?: boolean }
  | { name: 'outfits' }
  | { name: 'calendar'; date?: string; outfit?: string }
  | { name: 'profile' };

export function parseHash(hash: string): Route {
  const [path, qs] = hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(qs ?? '');
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  switch (seg[0]) {
    case 'closet':
      return { name: 'closet' };
    case 'item':
      if (seg[1] === 'new') return { name: 'itemNew', duplicateOf: q.get('from') ?? undefined };
      if (seg[1] && seg[2] === 'edit') return { name: 'itemEdit', id: seg[1] };
      if (seg[1]) return { name: 'item', id: seg[1] };
      return { name: 'closet' };
    case 'studio':
      return { name: 'studio', id: seg[1], add: q.get('add') ?? undefined, fresh: q.has('new'), draft: q.has('draft') };
    case 'outfits':
      return { name: 'outfits' };
    case 'calendar':
      return { name: 'calendar', date: q.get('date') ?? undefined, outfit: q.get('outfit') ?? undefined };
    case 'profile':
      return { name: 'profile' };
    default:
      return { name: 'home' };
  }
}

export function navigate(path: string) {
  const next = path.startsWith('#') ? path : `#${path}`;
  if (location.hash === next) return;
  location.hash = next;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => {
      setRoute(parseHash(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

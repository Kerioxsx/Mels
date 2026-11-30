import { useEffect, useState } from 'react';
import { getImage } from '../data/storage';

// Small object-URL cache so grids don't re-read IndexedDB on every render.
const cache = new Map<string, string>();

export function invalidateImage(id: string) {
  for (const k of [`${id}:thumb`, `${id}:full`]) {
    const u = cache.get(k);
    if (u) URL.revokeObjectURL(u);
    cache.delete(k);
  }
}

export function useImageUrl(id: string | undefined, size: 'thumb' | 'full' = 'thumb'): string | undefined {
  const key = id ? `${id}:${size}` : '';
  const [url, setUrl] = useState<string | undefined>(() => (key ? cache.get(key) : undefined));
  useEffect(() => {
    if (!id) return setUrl(undefined);
    const hit = cache.get(key);
    if (hit) return setUrl(hit);
    let alive = true;
    getImage(id)
      .then((img) => {
        if (!img || !alive) return;
        const u = URL.createObjectURL(size === 'full' ? img.full : img.thumb);
        cache.set(key, u);
        setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, key, size]);
  return url;
}

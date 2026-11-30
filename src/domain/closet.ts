import { COLORS, categoryById, colorById } from './catalog';
import type { Availability, ClothingItem, Occasion, Season } from './types';

export interface ClosetFilters {
  query: string;
  category: string | 'all';
  colors: string[];
  seasons: Season[];
  occasions: Occasion[];
  availability: Availability[]; // empty = any non-archived
  favoritesOnly: boolean;
  showArchived: boolean;
}

export const EMPTY_FILTERS: ClosetFilters = {
  query: '',
  category: 'all',
  colors: [],
  seasons: [],
  occasions: [],
  availability: [],
  favoritesOnly: false,
  showArchived: false,
};

export type SortKey = 'recent' | 'name' | 'category' | 'color' | 'mostWorn' | 'leastWorn';

export const SORT_LABELS: Record<SortKey, string> = {
  recent: 'Recently added',
  name: 'Name',
  category: 'Category',
  color: 'Color',
  mostWorn: 'Most worn',
  leastWorn: 'Least worn',
};

/** Words an item can be found by: name, brand, tags, notes, category, colors, pattern. */
export function searchableText(item: ClothingItem): string {
  const colorLabels = [item.primaryColor, ...(item.secondaryColors ?? [])]
    .map((c) => colorById(c)?.label ?? '')
    .join(' ');
  return [
    item.name,
    item.brand,
    item.subcategory,
    categoryById(item.category).label,
    colorLabels,
    item.pattern,
    item.material,
    item.notes,
    item.fitNotes,
    ...item.styleTags,
    ...item.seasons,
    ...item.occasions,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function isArchived(item: ClothingItem): boolean {
  return Boolean(item.archivedAt);
}

export function matchesFilters(item: ClothingItem, f: ClosetFilters): boolean {
  if (f.showArchived !== isArchived(item)) return false;
  if (f.category !== 'all' && item.category !== f.category) return false;
  if (f.favoritesOnly && !item.isFavorite) return false;
  if (f.colors.length) {
    const cs = [item.primaryColor, ...(item.secondaryColors ?? [])];
    if (!f.colors.some((c) => cs.includes(c))) return false;
  }
  if (f.seasons.length && !f.seasons.some((s) => item.seasons.includes(s))) return false;
  if (f.occasions.length && !f.occasions.some((o) => item.occasions.includes(o))) return false;
  if (f.availability.length && !f.availability.includes(item.availability)) return false;
  const terms = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length) {
    const text = searchableText(item);
    if (!terms.every((t) => text.includes(t))) return false;
  }
  return true;
}

const colorIndex = (id?: string) => {
  const i = COLORS.findIndex((c) => c.id === id);
  return i === -1 ? COLORS.length : i;
};

export function sortItems(items: ClothingItem[], key: SortKey): ClothingItem[] {
  const out = [...items];
  const byName = (a: ClothingItem, b: ClothingItem) => a.name.localeCompare(b.name);
  switch (key) {
    case 'recent':
      return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'name':
      return out.sort(byName);
    case 'category':
      return out.sort(
        (a, b) => categoryById(a.category).label.localeCompare(categoryById(b.category).label) || byName(a, b),
      );
    case 'color':
      return out.sort((a, b) => colorIndex(a.primaryColor) - colorIndex(b.primaryColor) || byName(a, b));
    case 'mostWorn':
      return out.sort((a, b) => b.wearCount - a.wearCount || byName(a, b));
    case 'leastWorn':
      return out.sort((a, b) => a.wearCount - b.wearCount || byName(a, b));
  }
}

export function activeFilterCount(f: ClosetFilters): number {
  return (
    f.colors.length +
    f.seasons.length +
    f.occasions.length +
    f.availability.length +
    (f.favoritesOnly ? 1 : 0) +
    (f.showArchived ? 1 : 0)
  );
}

/** Suggest a friendly default name from the chosen details. User can always edit it. */
export function suggestName(opts: { color?: string; pattern?: string; subcategory?: string; category: string }): string {
  const parts: string[] = [];
  const color = colorById(opts.color)?.label;
  if (color) parts.push(color);
  if (opts.pattern && opts.pattern !== 'solid' && opts.pattern !== 'other') parts.push(opts.pattern);
  const noun =
    opts.subcategory && opts.subcategory !== 'Other' ? opts.subcategory : categoryById(opts.category).label.replace(/s$/, '');
  parts.push(noun.toLowerCase());
  const s = parts.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

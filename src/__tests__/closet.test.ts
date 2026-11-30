import { describe, expect, it } from 'vitest';
import { demoItems } from '../data/demo';
import { CATEGORIES } from '../domain/catalog';
import { activeFilterCount, EMPTY_FILTERS, matchesFilters, sortItems, suggestName } from '../domain/closet';

const items = demoItems();
const run = (f: Partial<typeof EMPTY_FILTERS>) => items.filter((i) => matchesFilters(i, { ...EMPTY_FILTERS, ...f }));

describe('closet search & filters', () => {
  it('finds items by name, colour label and tag', () => {
    expect(run({ query: 'jeans' }).map((i) => i.id)).toContain('d_jeans');
    expect(run({ query: 'lavender' }).map((i) => i.id).sort()).toEqual(['d_dress', 'd_graphic']);
    expect(run({ query: 'coquette' }).length).toBeGreaterThan(2);
  });
  it('requires every search term to match', () => {
    expect(run({ query: 'plaid scarf' }).map((i) => i.id)).toEqual(['d_scarf']);
  });
  it('combines filters with AND across groups and OR within a group', () => {
    const r = run({ category: 'shoes', colors: ['black', 'white'] });
    expect(r.map((i) => i.id).sort()).toEqual(['d_boots', 'd_sneakers']);
    const r2 = run({ category: 'shoes', colors: ['black', 'white'], seasons: ['summer'] });
    expect(r2.map((i) => i.id)).toEqual(['d_sneakers']);
  });
  it('filters availability and hides archived unless asked', () => {
    expect(run({ availability: ['laundry'] }).map((i) => i.id)).toEqual(['d_hoodie']);
    const withArchived = items.map((i) => (i.id === 'd_tie' ? { ...i, archivedAt: '2024-01-01' } : i));
    expect(withArchived.filter((i) => matchesFilters(i, EMPTY_FILTERS)).some((i) => i.id === 'd_tie')).toBe(false);
    expect(withArchived.filter((i) => matchesFilters(i, { ...EMPTY_FILTERS, showArchived: true })).map((i) => i.id)).toEqual(['d_tie']);
  });
  it('counts and clears filters', () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, colors: ['red'], favoritesOnly: true })).toBe(2);
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  });
  it('sorts', () => {
    expect(sortItems(items, 'name')[0].name).toBe('Black lace-up boots');
    const worn = sortItems(items, 'mostWorn');
    expect(worn[0].wearCount).toBeGreaterThanOrEqual(worn[worn.length - 1].wearCount);
  });
});

describe('categories are not gendered', () => {
  it('has no gendered category labels or subcategories', () => {
    const words = CATEGORIES.flatMap((c) => [c.label, ...c.subcategories]).join(' ').toLowerCase();
    for (const w of ["men's", "women's", 'boys', 'girls', 'male', 'female', 'unisex']) expect(words).not.toContain(w);
  });
  it('lets any category be chosen (incl. Other)', () => {
    expect(CATEGORIES.some((c) => c.id === 'other')).toBe(true);
  });
});

describe('name suggestion', () => {
  it('builds a readable default', () => {
    expect(suggestName({ category: 'bottoms', subcategory: 'Jeans', color: 'black' })).toBe('Black jeans');
    expect(suggestName({ category: 'tops', color: 'red', pattern: 'plaid' })).toBe('Red plaid top');
  });
});

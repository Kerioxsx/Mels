import { describe, expect, it } from 'vitest';
import { demoItems } from '../data/demo';
import { colorHarmony, recommend } from '../domain/recommend';
import type { ClothingItem } from '../domain/types';

const items = demoItems();
const mk = (id: string, category: string, primaryColor: string, extra: Partial<ClothingItem> = {}): ClothingItem => ({
  id, name: id, category, primaryColor, seasons: [], occasions: [], styleTags: [], isFavorite: false,
  availability: 'available', wearCount: 0, createdAt: '', updatedAt: '', ...extra,
});

describe('recommendations', () => {
  it('returns 3 distinct, explained suggestions from owned items', () => {
    const r = recommend(items, { seed: 7 });
    expect(r).toHaveLength(3);
    for (const s of r) {
      expect(s.reasons.length).toBeGreaterThan(0);
      for (const it of s.items) expect(items).toContain(it);
    }
    const keys = r.map((s) => s.items.map((i) => i.id).sort().join());
    expect(new Set(keys).size).toBe(3);
  });
  it('is deterministic for a given seed', () => {
    const a = recommend(items, { seed: 42 }).map((s) => s.items.map((i) => i.id));
    const b = recommend(items, { seed: 42 }).map((s) => s.items.map((i) => i.id));
    expect(a).toEqual(b);
  });
  it('respects laundry and archived status', () => {
    const withArchive = items.map((i) => (i.id === 'd_jeans' ? { ...i, archivedAt: 'x' } : i));
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const s of recommend(withArchive, { seed, count: 5 })) {
        expect(s.items.some((i) => i.id === 'd_hoodie' || i.id === 'd_jeans')).toBe(false);
      }
    }
  });
  it('supports one-piece looks and returns nothing when no base exists', () => {
    const only = [mk('dress', 'onepieces', 'black'), mk('shoe', 'shoes', 'white')];
    expect(recommend(only)[0].items.map((i) => i.id)).toEqual(['dress', 'shoe']);
    expect(recommend([mk('shoe', 'shoes', 'white')])).toEqual([]);
  });
  it('prefers diverse results over near-duplicates', () => {
    const r = recommend(items, { seed: 3, count: 4 });
    const tops = r.map((s) => s.items[0].id);
    expect(new Set(tops).size).toBeGreaterThan(1);
  });
  it('never makes body or attractiveness claims', () => {
    const text = recommend(items, { seed: 9, count: 5, season: 'winter', occasion: 'school', styleInterests: ['Preppy'] })
      .flatMap((s) => s.reasons).join(' ').toLowerCase();
    for (const w of ['flattering', 'slimming', 'figure', 'body', 'attractive', 'hide', 'flaw']) expect(text).not.toContain(w);
  });
});

describe('colour harmony rules', () => {
  it('rewards neutrals, one accent, tonal palettes; penalises too many brights', () => {
    expect(colorHarmony([mk('a', 'tops', 'black'), mk('b', 'bottoms', 'white')]).score).toBeGreaterThan(0);
    expect(colorHarmony([mk('a', 'tops', 'pink'), mk('b', 'bottoms', 'black')]).reason).toMatch(/pink/);
    expect(colorHarmony([mk('a', 'tops', 'blue'), mk('b', 'bottoms', 'orange')]).reason).toMatch(/opposite/i);
    expect(colorHarmony([mk('a', 'x', 'red'), mk('b', 'x', 'green'), mk('c', 'x', 'blue'), mk('d', 'x', 'yellow')]).score).toBeLessThan(0);
  });
});

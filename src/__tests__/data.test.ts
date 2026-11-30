import { describe, expect, it } from 'vitest';
import { parseBackup } from '../data/backup';
import { validateImageFile } from '../data/images';
import { emptyData, reducer } from '../data/store';
import { parseHash } from '../router';

describe('image validation', () => {
  it('accepts common photo types', () => {
    expect(validateImageFile({ type: 'image/jpeg', size: 1000, name: 'a.jpg' }).ok).toBe(true);
    expect(validateImageFile({ type: '', size: 1000, name: 'a.HEIC' }).ok).toBe(true);
  });
  it('rejects invalid types, oversized and empty files with a clear message', () => {
    const bad = validateImageFile({ type: 'application/pdf', size: 1000, name: 'a.pdf' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toMatch(/isn’t supported/);
    const big = validateImageFile({ type: 'image/png', size: 16 * 1024 * 1024, name: 'a.png' });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.message).toMatch(/15 MB/);
    expect(validateImageFile({ type: 'image/png', size: 0, name: 'a.png' }).ok).toBe(false);
    expect(validateImageFile({ type: 'image/svg+xml', size: 10, name: 'a.svg' }).ok).toBe(false);
  });
});

describe('store reducer', () => {
  it('adds and removes demo content without touching user items', () => {
    let s = reducer(emptyData(), { type: 'item/upsert', item: { id: 'mine', name: 'Mine', category: 'tops', seasons: [], occasions: [], styleTags: [], isFavorite: false, availability: 'available', wearCount: 0, createdAt: 'x', updatedAt: 'x' } });
    s = reducer(s, { type: 'demo/add' });
    expect(s.items.length).toBe(26);
    expect(s.outfits.length).toBe(4);
    s = reducer(s, { type: 'demo/add' }); // idempotent
    expect(s.items.length).toBe(26);
    s = reducer(s, { type: 'demo/remove' });
    expect(s.items.map((i) => i.id)).toEqual(['mine']);
    expect(s.outfits).toEqual([]);
  });
  it('deleting an outfit also removes its calendar plans', () => {
    let s = reducer(emptyData(), { type: 'demo/add' });
    const o = s.outfits[0];
    s = reducer(s, { type: 'plan/upsert', plan: { id: 'p', outfitId: o.id, date: '2026-01-01', createdAt: '', updatedAt: '' } });
    expect(s.plans).toHaveLength(1);
    s = reducer(s, { type: 'outfit/delete', id: o.id });
    expect(s.plans).toHaveLength(0);
  });
  it('deleting an item removes it from outfits', () => {
    let s = reducer(emptyData(), { type: 'demo/add' });
    s = reducer(s, { type: 'item/delete', id: 'd_tie' });
    expect(s.outfits.some((o) => o.items.some((p) => p.itemId === 'd_tie'))).toBe(false);
  });
});

describe('backup parsing', () => {
  it('rejects non-backups and accepts valid ones', () => {
    expect(() => parseBackup('nope')).toThrow(/valid JSON/);
    expect(() => parseBackup('{"app":"other"}')).toThrow(/CLOSET.EXE backup/);
    const ok = parseBackup(JSON.stringify({ app: 'closet-exe', exportedAt: 'x', data: emptyData(), images: [] }));
    expect(ok.data.items).toEqual([]);
    const badItem = { app: 'closet-exe', data: { ...emptyData(), items: [{ id: 1 }] } };
    expect(() => parseBackup(JSON.stringify(badItem))).toThrow(/without a name/);
  });
});

describe('router', () => {
  it('parses routes', () => {
    expect(parseHash('#/item/abc/edit')).toEqual({ name: 'itemEdit', id: 'abc' });
    expect(parseHash('#/studio?add=d_tee')).toMatchObject({ name: 'studio', add: 'd_tee' });
    expect(parseHash('#/calendar?date=2026-02-03')).toMatchObject({ name: 'calendar', date: '2026-02-03' });
    expect(parseHash('')).toEqual({ name: 'home' });
  });
});

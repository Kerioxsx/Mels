import { describe, expect, it } from 'vitest';
import { demoItems } from '../data/demo';
import { createHistory, push, redo, replace, undo } from '../domain/history';
import { addItemToOutfit, duplicateOutfit, moveLayer, newOutfit, removePlacement, unavailableIn, updatePlacement } from '../domain/outfit';

const items = demoItems();
const get = (id: string) => items.find((i) => i.id === id)!;

describe('outfit composition', () => {
  it('stacks layers sensibly regardless of insertion order', () => {
    let o = newOutfit();
    for (const id of ['d_necklace', 'd_jacket', 'd_tee', 'd_sneakers', 'd_jeans']) o = addItemToOutfit(o, get(id), items);
    expect(o.items.map((p) => p.itemId)).toEqual(['d_sneakers', 'd_jeans', 'd_tee', 'd_jacket', 'd_necklace']);
  });
  it('allows one-pieces, multiple tops and repeated items (no top+bottom requirement)', () => {
    let o = newOutfit();
    o = addItemToOutfit(o, get('d_dress'), items);
    o = addItemToOutfit(o, get('d_tee'), items);
    o = addItemToOutfit(o, get('d_cardigan'), items);
    o = addItemToOutfit(o, get('d_clips'), items);
    o = addItemToOutfit(o, get('d_clips'), items);
    expect(o.items).toHaveLength(5);
    expect(o.items.filter((p) => p.itemId === 'd_clips')).toHaveLength(2);
    // repeated pieces are fanned out, not stacked exactly
    const clips = o.items.filter((p) => p.itemId === 'd_clips');
    expect(clips[0].y).not.toBe(clips[1].y);
  });
  it('removes by index and clamps updates', () => {
    let o = addItemToOutfit(addItemToOutfit(newOutfit(), get('d_tee'), items), get('d_jeans'), items);
    o = updatePlacement(o, 0, { x: 5, scale: 99 });
    expect(o.items[0].x).toBe(1);
    expect(o.items[0].scale).toBe(2.5);
    o = removePlacement(o, 0);
    expect(o.items).toHaveLength(1);
  });
  it('moves layers and reports the new index', () => {
    let o = addItemToOutfit(addItemToOutfit(newOutfit(), get('d_tee'), items), get('d_jeans'), items);
    const r = moveLayer(o, 0, 1);
    expect(r.index).toBe(1);
    expect(r.outfit.items[1].itemId).toBe(o.items[0].itemId);
    expect(moveLayer(o, 1, 1).index).toBe(1); // already on top
  });
  it('duplicates with a new id and name', () => {
    const o = { ...newOutfit(), name: 'Look', isFavorite: true };
    const c = duplicateOutfit(o);
    expect(c.id).not.toBe(o.id);
    expect(c.name).toBe('Look (copy)');
    expect(c.isFavorite).toBe(false);
  });
  it('warns about unavailable pieces without blocking', () => {
    const o = addItemToOutfit(addItemToOutfit(newOutfit(), get('d_hoodie'), items), get('d_jeans'), items);
    const r = unavailableIn(o, items);
    expect(r.unavailable.map((i) => i.id)).toEqual(['d_hoodie']);
    expect(unavailableIn(o, items.filter((i) => i.id !== 'd_jeans')).missing).toBe(1);
  });
});

describe('undo/redo history', () => {
  it('undoes and redoes, and push clears the redo stack', () => {
    let h = createHistory(1);
    h = push(h, 2);
    h = push(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    h = push(h, 9);
    expect(h.future).toEqual([]);
    expect(undo(createHistory(0))).toEqual(createHistory(0));
  });
  it('replace does not record a step (continuous drag)', () => {
    let h = push(createHistory('a'), 'b');
    h = replace(h, 'c');
    expect(h.past).toEqual(['a']);
    expect(undo(h).present).toBe('a');
  });
});

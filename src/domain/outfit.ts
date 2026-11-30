import { categoryById } from './catalog';
import type { CanvasPlacement, ClothingItem, Outfit, PreviewMode } from './types';
import { clamp, nowIso, uid } from './util';

/** Default flat-lay spot per category (centre, as fractions of the canvas). */
const SLOTS: Record<string, { x: number; y: number; scale: number }> = {
  outerwear: { x: 0.27, y: 0.3, scale: 1 },
  tops: { x: 0.5, y: 0.26, scale: 1 },
  activewear: { x: 0.5, y: 0.26, scale: 1 },
  lounge: { x: 0.5, y: 0.3, scale: 1 },
  formal: { x: 0.5, y: 0.35, scale: 1.1 },
  swim: { x: 0.5, y: 0.35, scale: 1 },
  onepieces: { x: 0.5, y: 0.38, scale: 1.15 },
  bottoms: { x: 0.5, y: 0.6, scale: 1 },
  shoes: { x: 0.5, y: 0.87, scale: 0.75 },
  accessories: { x: 0.8, y: 0.45, scale: 0.65 },
  other: { x: 0.75, y: 0.7, scale: 0.8 },
};

export function defaultPlacement(item: ClothingItem, existing: CanvasPlacement[], items: ClothingItem[]): CanvasPlacement {
  const slot = SLOTS[item.category] ?? SLOTS.other;
  const sameCat = existing.filter((p) => items.find((i) => i.id === p.itemId)?.category === item.category).length;
  // Fan out repeats so nothing hides exactly behind another piece.
  const dx = item.category === 'accessories' ? 0 : sameCat * 0.08;
  const dy = item.category === 'accessories' ? sameCat * 0.17 : sameCat * 0.04;
  return {
    itemId: item.id,
    x: clamp(slot.x + dx, 0.1, 0.9),
    y: clamp(slot.y + dy, 0.1, 0.92),
    scale: slot.scale,
    rotation: 0,
  };
}

/** Insert respecting sensible layer order: shoes, bottoms, tops, outerwear, accessories. */
export function addItemToOutfit(outfit: Outfit, item: ClothingItem, allItems: ClothingItem[]): Outfit {
  const placement = defaultPlacement(item, outfit.items, allItems);
  const layer = categoryById(item.category).layer;
  const idx = outfit.items.findIndex((p) => {
    const it = allItems.find((i) => i.id === p.itemId);
    return it ? categoryById(it.category).layer > layer : false;
  });
  const items = [...outfit.items];
  if (idx === -1) items.push(placement);
  else items.splice(idx, 0, placement);
  return { ...outfit, items };
}

/** Remove by index (an item may legitimately appear twice, e.g. two identical earrings). */
export function removePlacement(outfit: Outfit, index: number): Outfit {
  return { ...outfit, items: outfit.items.filter((_, i) => i !== index) };
}

export function updatePlacement(outfit: Outfit, index: number, patch: Partial<CanvasPlacement>): Outfit {
  return {
    ...outfit,
    items: outfit.items.map((p, i) =>
      i === index
        ? {
            ...p,
            ...patch,
            x: clamp(patch.x ?? p.x, 0, 1),
            y: clamp(patch.y ?? p.y, 0, 1),
            scale: clamp(patch.scale ?? p.scale, 0.3, 2.5),
          }
        : p,
    ),
  };
}

/** Move a layer forward (+1) or back (-1). Returns the new index. */
export function moveLayer(outfit: Outfit, index: number, dir: 1 | -1): { outfit: Outfit; index: number } {
  const to = index + dir;
  if (to < 0 || to >= outfit.items.length) return { outfit, index };
  const items = [...outfit.items];
  [items[index], items[to]] = [items[to], items[index]];
  return { outfit: { ...outfit, items }, index: to };
}

export function newOutfit(mode: PreviewMode = 'flatlay', name = 'Untitled look'): Outfit {
  const t = nowIso();
  return { id: uid('o_'), name, items: [], stickers: [], mode, tags: [], isFavorite: false, createdAt: t, updatedAt: t };
}

export function duplicateOutfit(o: Outfit): Outfit {
  const t = nowIso();
  return {
    ...structuredCloneSafe(o),
    id: uid('o_'),
    name: `${o.name} (copy)`,
    isFavorite: false,
    isDemo: false,
    createdAt: t,
    updatedAt: t,
    archivedAt: undefined,
  };
}

export function outfitFromItems(items: ClothingItem[], allItems: ClothingItem[], name: string, mode: PreviewMode = 'flatlay'): Outfit {
  return items.reduce((o, it) => addItemToOutfit(o, it, allItems), newOutfit(mode, name));
}

/** Items in an outfit that are currently unavailable (laundry / stored / archived / deleted). */
export function unavailableIn(outfit: Outfit, items: ClothingItem[]): { missing: number; unavailable: ClothingItem[] } {
  let missing = 0;
  const unavailable: ClothingItem[] = [];
  for (const p of outfit.items) {
    const it = items.find((i) => i.id === p.itemId);
    if (!it) missing++;
    else if (it.archivedAt || it.availability !== 'available') {
      if (!unavailable.includes(it)) unavailable.push(it);
    }
  }
  return { missing, unavailable };
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

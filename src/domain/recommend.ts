// Deterministic, explainable outfit suggestions (spec §7 baseline algorithm).
// No AI, no network. Suggestions are ideas, not fashion rules.
import { colorById } from './catalog';
import type { ClothingItem, Occasion, Season } from './types';

export interface RecommendOptions {
  styleInterests?: string[];
  occasion?: Occasion;
  season?: Season;
  includeUnavailable?: boolean;
  /** Item ids the user said "not my vibe" about — down-weighted. */
  dislikedItemIds?: string[];
  /** Varies the result for "shuffle" without losing determinism in tests. */
  seed?: number;
  count?: number;
}

export interface Suggestion {
  items: ClothingItem[];
  score: number;
  reasons: string[];
}

// ---- colour rules (transparent and editable) ----
export const COLOR_RULES = {
  neutralBonus: 1,
  monochrome: { maxHueGap: 25, bonus: 2, reason: 'A tonal palette keeps this look cohesive.' },
  analogous: { maxHueGap: 60, bonus: 1.5, reason: 'Neighbouring colours that sit nicely together.' },
  complementary: { minHueGap: 150, bonus: 1.5, reason: 'Opposite colours that make each other pop.' },
  tooManyBrights: { max: 3, penalty: 2 },
};

function hueGap(a: number, b: number) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function colorHarmony(items: ClothingItem[]): { score: number; reason?: string } {
  const colors = items.map((i) => colorById(i.primaryColor)).filter(Boolean) as NonNullable<ReturnType<typeof colorById>>[];
  if (!colors.length) return { score: 0 };
  const brights = [...new Map(colors.filter((c) => !c.neutral).map((c) => [c.id, c])).values()];
  if (brights.length === 0) return { score: 2, reason: 'Easy neutrals that go with everything.' };
  if (brights.length > COLOR_RULES.tooManyBrights.max) return { score: -COLOR_RULES.tooManyBrights.penalty };
  const neutralCount = colors.length - colors.filter((c) => !c.neutral).length;
  let score = Math.min(neutralCount, 2) * COLOR_RULES.neutralBonus * 0.5;
  if (brights.length === 1) {
    return { score: score + 1.5, reason: `Neutrals let the ${brights[0].label.toLowerCase()} stand out.` };
  }
  let worst = 0;
  let best = 180;
  for (let i = 0; i < brights.length; i++)
    for (let j = i + 1; j < brights.length; j++) {
      const g = hueGap(brights[i].hue!, brights[j].hue!);
      worst = Math.max(worst, g);
      best = Math.min(best, g);
    }
  if (worst <= COLOR_RULES.monochrome.maxHueGap) return { score: score + COLOR_RULES.monochrome.bonus, reason: COLOR_RULES.monochrome.reason };
  if (worst <= COLOR_RULES.analogous.maxHueGap) return { score: score + COLOR_RULES.analogous.bonus, reason: COLOR_RULES.analogous.reason };
  if (brights.length === 2 && best >= COLOR_RULES.complementary.minHueGap)
    return { score: score + COLOR_RULES.complementary.bonus, reason: COLOR_RULES.complementary.reason };
  return { score };
}

// ---- deterministic PRNG for shuffle ----
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function itemFit(item: ClothingItem, o: RecommendOptions): number {
  let s = 0;
  const interests = (o.styleInterests ?? []).map((x) => x.toLowerCase());
  if (interests.length && item.styleTags.some((t) => interests.includes(t.toLowerCase()))) s += 1;
  if (o.occasion && item.occasions.includes(o.occasion)) s += 1;
  if (o.season && item.seasons.length) s += item.seasons.includes(o.season) ? 0.75 : -1;
  if (o.dislikedItemIds?.includes(item.id)) s -= 2;
  return s;
}

export function recommend(all: ClothingItem[], o: RecommendOptions = {}): Suggestion[] {
  const count = o.count ?? 3;
  const rand = mulberry32(o.seed ?? 1);
  const pool = all.filter((i) => !i.archivedAt && (o.includeUnavailable || i.availability === 'available'));
  const by = (cat: string) => pool.filter((i) => i.category === cat || (cat === 'tops' && i.category === 'activewear'));
  const tops = by('tops');
  const bottoms = by('bottoms');
  const onepieces = by('onepieces');
  const outer = by('outerwear');
  const shoes = by('shoes');
  const acc = by('accessories');

  // 1) build bases — any combination is allowed, these are just common starting points
  const bases: ClothingItem[][] = [];
  for (const t of tops) for (const b of bottoms) bases.push([t, b]);
  for (const d of onepieces) bases.push([d]);
  if (!bases.length) return [];

  const jitter = () => rand() * 0.6; // small tie-breaker so shuffle explores

  const withBest = (base: ClothingItem[], candidates: ClothingItem[], optional: boolean) => {
    let best: ClothingItem | undefined;
    let bestScore = optional ? colorHarmony(base).score : -Infinity;
    for (const c of candidates) {
      const s = colorHarmony([...base, c]).score + itemFit(c, o) + jitter();
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return best ? [...base, best] : base;
  };

  const wantsLayer = o.season === 'autumn' || o.season === 'winter';
  const candidates: Suggestion[] = bases.map((base) => {
    let look = base;
    if (outer.length && (wantsLayer || rand() < 0.35)) look = withBest(look, outer, !wantsLayer);
    look = withBest(look, shoes, false);
    if (acc.length && rand() < 0.6) look = withBest(look, acc, true);
    const harmony = colorHarmony(look);
    const fit = look.reduce((s, i) => s + itemFit(i, o), 0);
    const reasons: string[] = [];
    if (harmony.reason) reasons.push(harmony.reason);
    if (o.occasion && look.filter((i) => i.occasions.includes(o.occasion!)).length >= 2)
      reasons.push(`Several pieces are tagged for ${o.occasion}.`);
    const layer = look.find((i) => i.category === 'outerwear');
    if (layer && wantsLayer) reasons.push(`The ${layer.name.toLowerCase()} adds a layer for cooler days.`);
    const styled = look.filter((i) =>
      i.styleTags.some((t) => (o.styleInterests ?? []).map((x) => x.toLowerCase()).includes(t.toLowerCase())),
    );
    if (styled.length >= 2) reasons.push('Leans into the styles you said you like.');
    if (!reasons.length) reasons.push('A fresh combo from pieces you already own.');
    return { items: look, score: harmony.score + fit + jitter(), reasons };
  });

  // 2) pick diverse results: penalise reusing items already picked
  candidates.sort((a, b) => b.score - a.score);
  const picked: Suggestion[] = [];
  const used = new Map<string, number>();
  while (picked.length < count && candidates.length) {
    let bi = 0;
    let bs = -Infinity;
    candidates.forEach((c, i) => {
      const overlap = c.items.reduce((n, it) => n + (used.get(it.id) ?? 0), 0);
      const s = c.score - overlap * 1.5;
      if (s > bs) {
        bs = s;
        bi = i;
      }
    });
    const [chosen] = candidates.splice(bi, 1);
    chosen.items.forEach((it) => used.set(it.id, (used.get(it.id) ?? 0) + 1));
    picked.push(chosen);
  }
  return picked;
}

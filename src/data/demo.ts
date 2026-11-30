// Original sample wardrobe (spec §17). Illustrations are drawn in code
// (components/ItemArt.tsx) — no third-party or licensed imagery.
import { outfitFromItems } from '../domain/outfit';
import type { ClothingItem, Occasion, Outfit, Pattern, Season } from '../domain/types';
import { nowIso } from '../domain/util';

type Seed = [
  id: string,
  name: string,
  category: string,
  sub: string,
  art: string,
  color: string,
  pattern: Pattern,
  seasons: Season[],
  occasions: Occasion[],
  tags: string[],
];

const ALL: Season[] = ['spring', 'summer', 'autumn', 'winter'];

const SEEDS: Seed[] = [
  ['d_skirt', 'Plaid mini skirt', 'bottoms', 'Skirt', 'skirt', 'red', 'plaid', ['spring', 'autumn'], ['school', 'everyday', 'party'], ['Preppy', 'Y2K']],
  ['d_jeans', 'Straight-leg jeans', 'bottoms', 'Jeans', 'jeans', 'denim', 'denim', ALL, ['everyday', 'school', 'date'], ['Streetwear', 'Vintage', 'Minimalist']],
  ['d_trousers', 'Black wide-leg trousers', 'bottoms', 'Trousers', 'trousers', 'black', 'solid', ALL, ['work', 'formal', 'party'], ['Minimalist', 'Formal', 'Alternative']],
  ['d_tee', 'White T-shirt', 'tops', 'T-shirt', 'tee', 'white', 'solid', ['spring', 'summer'], ['everyday', 'school', 'sport'], ['Minimalist', 'Streetwear']],
  ['d_graphic', 'Star graphic tee', 'tops', 'T-shirt', 'graphic', 'lavender', 'graphic', ['spring', 'summer'], ['everyday', 'party'], ['Y2K', 'Streetwear']],
  ['d_shirt', 'Blue button-up shirt', 'tops', 'Shirt', 'shirt', 'blue', 'stripes', ALL, ['work', 'school', 'date'], ['Preppy', 'Minimalist']],
  ['d_cardigan', 'Knit cardigan', 'tops', 'Cardigan', 'cardigan', 'pink', 'texture', ['autumn', 'winter', 'spring'], ['everyday', 'school', 'date'], ['Cozy', 'Coquette', 'Vintage']],
  ['d_hoodie', 'Grey hoodie', 'tops', 'Hoodie', 'hoodie', 'grey', 'solid', ['autumn', 'winter'], ['everyday', 'lounge', 'sport'], ['Cozy', 'Sporty', 'Streetwear']],
  ['d_jacket', 'Cropped denim jacket', 'outerwear', 'Jacket', 'jacket', 'denim', 'denim', ['spring', 'autumn'], ['everyday', 'school'], ['Y2K', 'Vintage', 'Streetwear']],
  ['d_blazer', 'Olive blazer', 'outerwear', 'Blazer', 'blazer', 'olive', 'solid', ['autumn', 'winter', 'spring'], ['work', 'formal', 'school'], ['Preppy', 'Formal', 'Vintage']],
  ['d_dress', 'Lavender slip dress', 'onepieces', 'Dress', 'dress', 'lavender', 'solid', ['spring', 'summer'], ['party', 'date', 'formal'], ['Y2K', 'Coquette']],
  ['d_sneakers', 'Chunky sneakers', 'shoes', 'Sneakers', 'sneakers', 'white', 'solid', ALL, ['everyday', 'school', 'sport'], ['Streetwear', 'Sporty', 'Y2K']],
  ['d_boots', 'Black lace-up boots', 'shoes', 'Boots', 'boots', 'black', 'solid', ['autumn', 'winter'], ['everyday', 'party'], ['Alternative', 'Vintage']],
  ['d_flats', 'Pink ballet flats', 'shoes', 'Flats', 'flats', 'pink', 'solid', ['spring', 'summer'], ['date', 'party', 'everyday'], ['Coquette', 'Preppy']],
  ['d_loafers', 'Brown loafers', 'shoes', 'Loafers', 'loafers', 'brown', 'solid', ALL, ['work', 'school', 'formal'], ['Preppy', 'Vintage']],
  ['d_sandals', 'Strappy sandals', 'shoes', 'Sandals', 'sandals', 'beige', 'solid', ['summer'], ['everyday', 'travel', 'date'], ['Minimalist']],
  ['d_backpack', 'Silver mini backpack', 'accessories', 'Backpack', 'backpack', 'silver', 'solid', ALL, ['school', 'travel', 'everyday'], ['Y2K', 'Sporty']],
  ['d_bag', 'Black shoulder bag', 'accessories', 'Bag', 'shoulderbag', 'black', 'solid', ALL, ['party', 'date', 'work'], ['Y2K', 'Minimalist']],
  ['d_belt', 'Studded belt', 'accessories', 'Belt', 'belt', 'black', 'solid', ALL, ['everyday', 'party'], ['Alternative', 'Y2K']],
  ['d_sunnies', 'Tinted sunglasses', 'accessories', 'Sunglasses', 'sunglasses', 'teal', 'solid', ['spring', 'summer'], ['travel', 'everyday'], ['Y2K', 'Vintage']],
  ['d_necklace', 'Heart pendant necklace', 'accessories', 'Jewelry', 'necklace', 'silver', 'solid', ALL, ['date', 'party', 'everyday'], ['Coquette', 'Y2K']],
  ['d_beanie', 'Ribbed beanie', 'accessories', 'Hat', 'beanie', 'green', 'texture', ['autumn', 'winter'], ['everyday', 'travel'], ['Cozy', 'Streetwear']],
  ['d_scarf', 'Plaid scarf', 'accessories', 'Scarf', 'scarf', 'cream', 'plaid', ['autumn', 'winter'], ['everyday', 'school'], ['Preppy', 'Cozy']],
  ['d_tie', 'Navy skinny tie', 'accessories', 'Tie', 'tie', 'navy', 'stripes', ALL, ['work', 'formal', 'school'], ['Preppy', 'Formal', 'Alternative']],
  ['d_clips', 'Butterfly hair clips', 'accessories', 'Hair accessory', 'hairclips', 'pink', 'solid', ['spring', 'summer'], ['party', 'everyday'], ['Y2K', 'Coquette']],
];

export function demoItems(): ClothingItem[] {
  const t = nowIso();
  return SEEDS.map(([id, name, category, subcategory, art, primaryColor, pattern, seasons, occasions, styleTags], i) => ({
    id,
    name,
    category,
    subcategory,
    art,
    primaryColor,
    pattern,
    seasons,
    occasions,
    styleTags,
    isFavorite: false,
    availability: id === 'd_hoodie' ? 'laundry' : 'available',
    wearCount: (i * 7) % 11,
    isDemo: true,
    // Stagger timestamps so "recently added" sorting is meaningful.
    createdAt: new Date(Date.parse(t) - i * 60_000).toISOString(),
    updatedAt: t,
  }));
}

/** Varied sample looks — none is "for" anyone in particular. */
export function demoOutfits(items: ClothingItem[]): Outfit[] {
  const pick = (...ids: string[]) => ids.map((id) => items.find((i) => i.id === id)!).filter(Boolean);
  const looks: [string, string[], string[], Occasion][] = [
    ['Study hall prep', ['d_shirt', 'd_skirt', 'd_loafers', 'd_tie', 'd_blazer'], ['Preppy'], 'school'],
    ['Weekend thrift run', ['d_graphic', 'd_jeans', 'd_jacket', 'd_sneakers', 'd_sunnies', 'd_backpack'], ['Y2K', 'Streetwear'], 'everyday'],
    ['Gallery night', ['d_tee', 'd_trousers', 'd_boots', 'd_belt', 'd_bag'], ['Minimalist', 'Alternative'], 'party'],
    ['Picnic soft', ['d_dress', 'd_cardigan', 'd_flats', 'd_clips', 'd_necklace'], ['Coquette'], 'date'],
  ];
  return looks.map(([name, ids, tags, occasion], i) => {
    const o = outfitFromItems(pick(...ids), items, name);
    return { ...o, id: `o_demo${i}`, tags, occasion, isDemo: true, isFavorite: i === 1 };
  });
}

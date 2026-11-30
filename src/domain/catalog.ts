import type { EventLabel, Occasion, Pattern, Season } from './types';

// Categories are style-neutral: nothing here is labelled for any gender.
export interface Category {
  id: string;
  label: string;
  icon: string; // Icon name
  subcategories: string[];
  /** Layer weight for sensible default stacking (lower = further back). */
  layer: number;
}

export const CATEGORIES: Category[] = [
  { id: 'tops', label: 'Tops', icon: 'top', layer: 3, subcategories: ['T-shirt', 'Shirt', 'Blouse', 'Sweater', 'Hoodie', 'Tank', 'Cardigan', 'Other'] },
  { id: 'bottoms', label: 'Bottoms', icon: 'bottom', layer: 2, subcategories: ['Jeans', 'Trousers', 'Shorts', 'Skirt', 'Leggings', 'Joggers', 'Other'] },
  { id: 'onepieces', label: 'One-pieces', icon: 'dress', layer: 2, subcategories: ['Dress', 'Jumpsuit', 'Romper', 'Overalls', 'Other'] },
  { id: 'outerwear', label: 'Outerwear', icon: 'jacket', layer: 4, subcategories: ['Jacket', 'Coat', 'Blazer', 'Vest', 'Rainwear', 'Other'] },
  { id: 'shoes', label: 'Shoes', icon: 'shoe', layer: 1, subcategories: ['Sneakers', 'Boots', 'Heels', 'Flats', 'Sandals', 'Loafers', 'Formal shoes', 'Other'] },
  { id: 'accessories', label: 'Accessories', icon: 'bag', layer: 5, subcategories: ['Belt', 'Hat', 'Scarf', 'Tie', 'Sunglasses', 'Watch', 'Bag', 'Backpack', 'Jewelry', 'Hair accessory', 'Other'] },
  { id: 'activewear', label: 'Activewear', icon: 'star', layer: 3, subcategories: ['Sports top', 'Sports bottom', 'Gym layer', 'Other'] },
  { id: 'lounge', label: 'Sleep & lounge', icon: 'moon', layer: 3, subcategories: ['Pyjamas', 'Loungewear', 'Robe', 'Other'] },
  { id: 'swim', label: 'Swimwear', icon: 'wave', layer: 3, subcategories: ['Swimsuit', 'Swim shorts', 'Cover-up', 'Other'] },
  { id: 'formal', label: 'Formalwear', icon: 'sparkle', layer: 3, subcategories: ['Suit', 'Gown', 'Tuxedo', 'Other'] },
  { id: 'other', label: 'Other', icon: 'hanger', layer: 3, subcategories: ['Other'] },
];

export const categoryById = (id: string): Category =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];

export interface ColorDef {
  id: string;
  label: string;
  hex: string;
  /** Neutrals pair with everything in the recommendation rules. */
  neutral?: boolean;
  /** Hue in degrees for harmony rules; undefined for neutrals. */
  hue?: number;
}

export const COLORS: ColorDef[] = [
  { id: 'black', label: 'Black', hex: '#1E1B22', neutral: true },
  { id: 'white', label: 'White', hex: '#FAFAF7', neutral: true },
  { id: 'grey', label: 'Grey', hex: '#9A98A3', neutral: true },
  { id: 'cream', label: 'Cream', hex: '#EFE3C8', neutral: true },
  { id: 'beige', label: 'Beige', hex: '#C9AE8A', neutral: true },
  { id: 'brown', label: 'Brown', hex: '#6E4A32', neutral: true },
  { id: 'navy', label: 'Navy', hex: '#22305C', neutral: true },
  { id: 'denim', label: 'Denim', hex: '#4D6E9C', neutral: true },
  { id: 'silver', label: 'Silver', hex: '#C7CAD3', neutral: true },
  { id: 'gold', label: 'Gold', hex: '#C9A13B', neutral: true },
  { id: 'red', label: 'Red', hex: '#C8303C', hue: 355 },
  { id: 'pink', label: 'Pink', hex: '#EE7DB4', hue: 330 },
  { id: 'orange', label: 'Orange', hex: '#E8792C', hue: 25 },
  { id: 'yellow', label: 'Yellow', hex: '#EBC944', hue: 50 },
  { id: 'green', label: 'Green', hex: '#3E8A55', hue: 140 },
  { id: 'olive', label: 'Olive', hex: '#76783A', hue: 65 },
  { id: 'teal', label: 'Teal', hex: '#2B9A98', hue: 180 },
  { id: 'blue', label: 'Blue', hex: '#3B6FD8', hue: 220 },
  { id: 'lavender', label: 'Lavender', hex: '#B9A2EA', hue: 265 },
  { id: 'purple', label: 'Purple', hex: '#7340A8', hue: 280 },
];

export const colorById = (id?: string): ColorDef | undefined =>
  id ? COLORS.find((c) => c.id === id) : undefined;

export const PATTERNS: { id: Pattern; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'plaid', label: 'Plaid' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'floral', label: 'Floral' },
  { id: 'graphic', label: 'Graphic' },
  { id: 'animal', label: 'Animal print' },
  { id: 'denim', label: 'Denim' },
  { id: 'texture', label: 'Texture' },
  { id: 'other', label: 'Other' },
];

export const SEASONS: { id: Season; label: string }[] = [
  { id: 'spring', label: 'Spring' },
  { id: 'summer', label: 'Summer' },
  { id: 'autumn', label: 'Autumn' },
  { id: 'winter', label: 'Winter' },
];

export const OCCASIONS: { id: Occasion; label: string }[] = [
  { id: 'everyday', label: 'Everyday' },
  { id: 'school', label: 'School' },
  { id: 'work', label: 'Work' },
  { id: 'party', label: 'Party' },
  { id: 'formal', label: 'Formal' },
  { id: 'date', label: 'Date' },
  { id: 'sport', label: 'Sport' },
  { id: 'travel', label: 'Travel' },
  { id: 'lounge', label: 'Lounge' },
];

export const EVENT_LABELS: { id: EventLabel; label: string }[] = [
  { id: 'school', label: 'School' },
  { id: 'work', label: 'Work' },
  { id: 'casual', label: 'Casual' },
  { id: 'formal', label: 'Formal' },
  { id: 'party', label: 'Party' },
  { id: 'travel', label: 'Travel' },
  { id: 'exercise', label: 'Exercise' },
  { id: 'other', label: 'Other' },
];

export const STYLE_INTERESTS = [
  'Preppy',
  'Y2K',
  'Streetwear',
  'Vintage',
  'Minimalist',
  'Alternative',
  'Sporty',
  'Formal',
  'Cozy',
  'Coquette',
  "I'm still figuring it out",
];

export const AVAILABILITY_LABELS = {
  available: 'Available',
  laundry: 'In laundry',
  stored: 'Stored away',
} as const;

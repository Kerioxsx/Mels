// Typed data models — mirrors spec §10, adapted for on-device storage.
// Deliberately NO gender, body measurement, or location fields.

export type Availability = 'available' | 'laundry' | 'stored' | 'archived';

export type Pattern =
  | 'solid'
  | 'plaid'
  | 'stripes'
  | 'floral'
  | 'graphic'
  | 'animal'
  | 'denim'
  | 'texture'
  | 'other';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type Occasion =
  | 'everyday'
  | 'school'
  | 'work'
  | 'party'
  | 'formal'
  | 'date'
  | 'sport'
  | 'travel'
  | 'lounge';

export interface ClothingItem {
  id: string;
  name: string;
  category: string; // CategoryId
  subcategory?: string;
  /** Key into the on-device image store (IndexedDB). Absent → illustrated placeholder. */
  imageId?: string;
  /** Built-in original illustration key for demo items / placeholders. */
  art?: string;
  primaryColor?: string; // ColorId
  secondaryColors?: string[];
  pattern?: Pattern;
  brand?: string;
  size?: string;
  fitNotes?: string;
  seasons: Season[];
  occasions: Occasion[];
  styleTags: string[];
  material?: string;
  warmth?: 1 | 2 | 3 | 4 | 5;
  formality?: 1 | 2 | 3 | 4 | 5;
  careNotes?: string;
  purchaseDate?: string;
  purchasePrice?: string;
  notes?: string;
  isFavorite: boolean;
  availability: Exclude<Availability, 'archived'>;
  wearCount: number;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
}

export interface CanvasPlacement {
  itemId: string;
  x: number; // 0..1 relative to canvas width (center)
  y: number; // 0..1 relative to canvas height (center)
  scale: number; // 1 = default
  rotation: number; // degrees
}

export interface Sticker {
  id: string;
  kind: 'heart' | 'star' | 'butterfly' | 'sparkle' | 'flower' | 'text' | 'swatch';
  text?: string;
  color?: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export type PreviewMode = 'flatlay' | 'collage';

export interface Outfit {
  id: string;
  name: string;
  /** Ordered back → front (layer order). */
  items: CanvasPlacement[];
  stickers: Sticker[];
  mode: PreviewMode;
  tags: string[];
  occasion?: Occasion;
  season?: Season;
  notes?: string;
  isFavorite: boolean;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
}

export type EventLabel =
  | 'school'
  | 'work'
  | 'casual'
  | 'formal'
  | 'party'
  | 'travel'
  | 'exercise'
  | 'other';

export interface PlannedOutfit {
  id: string;
  outfitId: string;
  date: string; // YYYY-MM-DD (local)
  eventLabel?: EventLabel;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Preferences {
  themeId: string;
  decorations: boolean;
  reducedMotion: 'system' | 'on' | 'off';
  sounds: boolean;
  greeting: boolean;
  displayName?: string;
  styleInterests: string[];
  defaultMode: PreviewMode;
  recommendations: boolean;
  wearTracking: boolean;
  onboardingCompleted: boolean;
}

export interface AppData {
  version: 1;
  items: ClothingItem[];
  outfits: Outfit[];
  plans: PlannedOutfit[];
  prefs: Preferences;
  /** Unsaved Outfit Studio work, restored on return. */
  draft?: Outfit;
}

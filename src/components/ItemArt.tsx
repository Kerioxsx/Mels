// Original flat garment illustrations, tinted by the item's colour & pattern.
// Used for demo pieces and as the placeholder for items without a photo.
import { useId } from 'react';
import { colorById } from '../domain/catalog';
import type { ClothingItem } from '../domain/types';
import { useImageUrl } from './useImageUrl';

const SHAPES: Record<string, string> = {
  tee: 'M30 18L42 13Q50 22 58 13L70 18L88 32L78 45L70 39V86H30V39L22 45L12 32Z',
  shirt: 'M31 16L42 12L50 21L58 12L69 16L86 70L76 72L70 42V88H30V42L24 72L14 70Z',
  hoodie: 'M33 22Q50 2 67 22L72 24L86 70L76 72L71 44V86H29V44L24 72L14 70L28 24Z',
  jacket: 'M31 16L43 12L50 22L57 12L69 16L86 64L76 66L70 42V74H30V42L24 66L14 64Z',
  blazer: 'M31 14L43 10L50 26L57 10L69 14L86 74L76 76L70 44V92H30V44L24 76L14 74Z',
  jeans: 'M30 8H70L74 92H56L50 34L44 92H26Z',
  trousers: 'M28 8H72L86 92H58L50 36L42 92H14Z',
  skirt: 'M32 24H68L84 80Q50 88 16 80Z',
  dress: 'M38 26Q50 32 62 26L65 44L80 92Q50 98 20 92L35 44Z',
  sneakers: 'M8 58Q10 40 22 38H42L54 46L74 52Q90 55 92 66V72H8Z',
  boots: 'M30 8H56V52L80 60Q92 64 90 78V84H28Z',
  flats: 'M10 62Q12 48 38 47L78 50Q93 54 91 64Q88 72 62 72H22Q9 71 10 62Z',
  loafers: 'M10 60Q12 44 38 44L76 48Q93 52 91 64V70H10Z',
  sandals: 'M10 66Q12 58 40 58L80 60Q92 62 90 68Q88 74 62 74H22Q9 73 10 66Z',
  backpack: 'M26 30Q26 18 38 18H62Q74 18 74 30V86Q74 90 70 90H30Q26 90 26 86Z',
  shoulderbag: 'M18 42H82L76 86H24Z',
  belt: 'M4 42H96V58H4Z',
  sunglasses: 'M8 40H44Q46 62 26 62Q8 62 8 40ZM56 40H92Q92 62 74 62Q54 62 56 40Z',
  necklace: 'M50 66L42 58Q38 52 44 50Q48 49 50 53Q52 49 56 50Q62 52 58 58Z',
  beanie: 'M16 66Q16 22 50 22Q84 22 84 66Z',
  scarf: 'M30 10H52V70H30ZM52 10H70V86H52Z',
  tie: 'M44 10H56L58 20L54 24L62 80L50 92L38 80L46 24L42 20Z',
  hairclips: 'M20 30Q8 22 10 38Q12 48 22 44Q14 56 24 56Q30 54 30 44V40Q30 26 20 30ZM40 30Q52 22 50 38Q48 48 38 44Q46 56 36 56Q30 54 30 44V40Q30 26 40 30ZM60 54Q48 46 50 62Q52 72 62 68Q54 80 64 80Q70 78 70 68V64Q70 50 60 54ZM80 54Q92 46 90 62Q88 72 78 68Q86 80 76 80Q70 78 70 68V64Q70 50 80 54Z',
  hanger: 'M50 22Q50 14 56 14Q62 14 62 20Q62 26 50 32L10 66H90L50 32',
};

// Detail strokes drawn on top (unfilled).
const DETAILS: Record<string, string> = {
  tee: 'M42 13Q50 22 58 13',
  shirt: 'M50 21V88M42 12L46 26L50 21L54 26L58 12',
  cardigan: 'M42 12L50 40V88',
  hoodie: 'M40 22Q50 34 60 22M38 66H62V80H38',
  jacket: 'M50 22V74M43 12L40 30L50 22M57 12L60 30L50 22M30 68H70',
  blazer: 'M50 26V92M43 10L38 34L50 26M57 10L62 34L50 26M38 60H46',
  jeans: 'M30 18H70M50 18V34',
  trousers: 'M28 18H72M50 18V36',
  skirt: 'M32 32H68',
  dress: 'M40 26L42 8M60 26L58 8',
  sneakers: 'M8 66H92M30 44L36 52M38 42L44 50',
  boots: 'M28 76H90M38 18H48M38 28H48M38 38H48',
  flats: 'M30 54Q50 50 72 56',
  loafers: 'M40 50L60 52M10 64H91',
  sandals: 'M34 58Q40 44 50 58M58 58Q64 46 72 60',
  backpack: 'M36 18Q36 8 50 8Q64 8 64 18M34 56H66V76H34Z',
  shoulderbag: 'M28 42Q50 0 72 42M44 56H56',
  belt: 'M60 40H76V60H60ZM68 50H80',
  sunglasses: 'M44 44Q50 38 56 44',
  necklace: 'M18 18Q50 80 82 18',
  beanie: 'M16 58H84M28 58V66M40 58V66M52 58V66M64 58V66M76 58V66',
  scarf: 'M30 70V78M36 70V78M42 70V78M48 70V78M54 86V94M60 86V94M66 86V94',
  tie: 'M42 20H58',
  hairclips: 'M30 32V58M70 56V82',
  hanger: '',
};

export const CATEGORY_ART: Record<string, string> = {
  tops: 'tee',
  bottoms: 'trousers',
  onepieces: 'dress',
  outerwear: 'jacket',
  shoes: 'sneakers',
  accessories: 'shoulderbag',
  activewear: 'tee',
  lounge: 'hoodie',
  swim: 'dress',
  formal: 'blazer',
  other: 'hanger',
};

function artFor(item: Pick<ClothingItem, 'art' | 'category' | 'subcategory'>): string {
  if (item.art && (SHAPES[item.art] || item.art === 'graphic' || item.art === 'cardigan')) return item.art;
  const sub = (item.subcategory ?? '').toLowerCase();
  const bySub: Record<string, string> = {
    shirt: 'shirt', blouse: 'shirt', sweater: 'hoodie', hoodie: 'hoodie', cardigan: 'cardigan', jeans: 'jeans', skirt: 'skirt',
    shorts: 'jeans', dress: 'dress', blazer: 'blazer', coat: 'blazer', boots: 'boots', flats: 'flats', loafers: 'loafers',
    sandals: 'sandals', heels: 'flats', backpack: 'backpack', bag: 'shoulderbag', belt: 'belt', sunglasses: 'sunglasses',
    jewelry: 'necklace', hat: 'beanie', scarf: 'scarf', tie: 'tie', 'hair accessory': 'hairclips', suit: 'blazer',
  };
  return bySub[sub] ?? CATEGORY_ART[item.category] ?? 'hanger';
}

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + amt)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

export function ItemIllustration({ item, className }: { item: Pick<ClothingItem, 'art' | 'category' | 'subcategory' | 'primaryColor' | 'pattern'>; className?: string }) {
  const pid = useId().replace(/:/g, '');
  const base = colorById(item.primaryColor)?.hex ?? '#D9D3E0';
  const art = artFor(item);
  const shapeKey = art === 'graphic' ? 'tee' : art === 'cardigan' ? 'shirt' : art;
  const dark = shade(base, -70);
  const light = shade(base, 45);
  const pattern = item.pattern ?? 'solid';
  const fill = pattern === 'solid' || pattern === 'other' || pattern === 'graphic' ? base : `url(#p${pid})`;
  const outline = shade(base, -110);

  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`g${pid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <pattern id={`p${pid}`} width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill={base} />
          {pattern === 'plaid' && (
            <>
              <rect x="0" y="4" width="12" height="3" fill={dark} opacity="0.45" />
              <rect x="4" y="0" width="3" height="12" fill={dark} opacity="0.45" />
              <rect x="9" y="0" width="1" height="12" fill={light} opacity="0.8" />
              <rect x="0" y="10" width="12" height="1" fill={light} opacity="0.8" />
            </>
          )}
          {pattern === 'stripes' && <rect x="0" y="0" width="12" height="4" fill={light} opacity="0.85" />}
          {pattern === 'denim' && <path d="M0 12L12 0M-3 3L3 -3M9 15L15 9" stroke={light} strokeWidth="1" opacity="0.5" />}
          {pattern === 'floral' && (
            <>
              <circle cx="6" cy="6" r="2.4" fill={light} />
              <circle cx="6" cy="6" r="1" fill={dark} />
            </>
          )}
          {pattern === 'animal' && <ellipse cx="5" cy="5" rx="2.5" ry="1.6" fill={dark} opacity="0.6" />}
          {pattern === 'texture' && <path d="M0 3H12M0 9H12" stroke={dark} strokeWidth="0.8" opacity="0.3" strokeDasharray="1 2" />}
        </pattern>
      </defs>
      <path d={SHAPES[shapeKey]} fill={fill} stroke={outline} strokeWidth="2" strokeLinejoin="round" />
      <path d={SHAPES[shapeKey]} fill={`url(#g${pid})`} />
      {DETAILS[art] && <path d={DETAILS[art]} fill="none" stroke={outline} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
      {art === 'graphic' && <path d="M50 40l3.5 7.4 8 .9-6 5.5 1.7 8L50 57.8 42.8 62l1.7-8-6-5.5 8-.9z" fill="#FFF7B0" stroke={outline} strokeWidth="1.2" />}
    </svg>
  );
}

/** Photo if the item has one, otherwise the illustration. */
export function ItemArt({ item, size = 'thumb', className }: { item: ClothingItem; size?: 'thumb' | 'full'; className?: string }) {
  const url = useImageUrl(item.imageId, size);
  if (item.imageId && url) {
    return <img className={className} src={url} alt="" draggable={false} style={{ objectFit: 'contain', width: '100%', height: '100%' }} />;
  }
  return <ItemIllustration item={item} className={className} />;
}

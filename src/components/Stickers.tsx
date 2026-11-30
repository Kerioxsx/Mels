import type { Sticker } from '../domain/types';
import { Butterfly, PixelHeart, Sparkle } from './ui';

export const STICKER_KINDS: { kind: Sticker['kind']; label: string }[] = [
  { kind: 'heart', label: 'Pixel heart' },
  { kind: 'star', label: 'Star' },
  { kind: 'butterfly', label: 'Butterfly' },
  { kind: 'sparkle', label: 'Sparkle' },
  { kind: 'flower', label: 'Flower' },
  { kind: 'swatch', label: 'Colour swatch' },
  { kind: 'text', label: 'Text label' },
];

export function StickerArt({ sticker }: { sticker: Pick<Sticker, 'kind' | 'text' | 'color'> }) {
  switch (sticker.kind) {
    case 'heart':
      return <PixelHeart size={44} />;
    case 'butterfly':
      return <Butterfly size={48} />;
    case 'sparkle':
      return <Sparkle size={36} />;
    case 'star':
      return (
        <svg width="44" height="44" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3l-6.1 3.3 1.4-6.8L2.2 9.1l6.9-.8z" fill="#FFE27A" stroke="var(--border-dark)" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      );
    case 'flower':
      return (
        <svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true">
          {[0, 72, 144, 216, 288].map((r) => (
            <ellipse key={r} cx="12" cy="6.5" rx="3.6" ry="5" fill="var(--primary)" stroke="var(--border-dark)" strokeWidth="0.8" transform={`rotate(${r} 12 12)`} />
          ))}
          <circle cx="12" cy="12" r="3" fill="#FFE27A" stroke="var(--border-dark)" strokeWidth="0.8" />
        </svg>
      );
    case 'swatch':
      return <span className="sticker-swatch" style={{ background: sticker.color ?? 'var(--primary)' }} />;
    case 'text':
      return <span className="sticker-text">{sticker.text || 'my look'}</span>;
  }
}

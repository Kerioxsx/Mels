import { AVAILABILITY_LABELS, categoryById, colorById } from '../domain/catalog';
import type { ClothingItem, Outfit } from '../domain/types';
import { navigate } from '../router';
import { Icon } from './Icon';
import { ItemArt } from './ItemArt';
import { StickerArt } from './Stickers';

export function ItemCard({
  item,
  onToggleFavorite,
  selectable,
  selected,
  onSelect,
}: {
  item: ClothingItem;
  onToggleFavorite?: () => void;
  selectable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const color = colorById(item.primaryColor);
  const unavailable = item.availability !== 'available';
  return (
    <div className={`item-card ${selected ? 'is-selected' : ''}`}>
      <button
        type="button"
        className="item-card-main"
        onClick={() => (selectable ? onSelect?.() : navigate(`/item/${encodeURIComponent(item.id)}`))}
        aria-pressed={selectable ? selected : undefined}
        aria-label={`${item.name}, ${categoryById(item.category).label}${color ? `, ${color.label}` : ''}${
          unavailable ? `, ${AVAILABILITY_LABELS[item.availability]}` : ''
        }${item.isFavorite ? ', favourite' : ''}`}
      >
        <div className="item-card-art">
          <ItemArt item={item} />
          {selectable && (
            <span className="select-tick" aria-hidden="true">
              {selected && <Icon name="check" size={14} />}
            </span>
          )}
        </div>
        <div className="item-card-meta" aria-hidden="true">
          <span className="item-card-name">{item.name}</span>
          <span className="item-card-sub">
            {color && <span className="swatch" style={{ background: color.hex }} />}
            {unavailable ? (
              <span className="badge">
                <Icon name="info" size={12} />
                {AVAILABILITY_LABELS[item.availability]}
              </span>
            ) : (
              categoryById(item.category).label
            )}
          </span>
        </div>
      </button>
      {onToggleFavorite && !selectable && (
        <button
          type="button"
          className={`fav-btn ${item.isFavorite ? 'on' : ''}`}
          aria-label={item.isFavorite ? `Remove ${item.name} from favourites` : `Favourite ${item.name}`}
          aria-pressed={item.isFavorite}
          onClick={onToggleFavorite}
        >
          <Icon name="heart" size={18} filled={item.isFavorite} />
        </button>
      )}
    </div>
  );
}

/** Static mini-render of an outfit's canvas, used as its cover image. */
export function OutfitCover({ outfit, items, decorations = true }: { outfit: Outfit; items: ClothingItem[]; decorations?: boolean }) {
  const placed = outfit.items
    .map((p, i) => ({ p, i, item: items.find((it) => it.id === p.itemId) }))
    .filter((x) => x.item);
  return (
    <div className={`outfit-cover mode-${outfit.mode}`} aria-hidden="true">
      {placed.length === 0 && <Icon name="hanger" size={32} className="muted" />}
      {placed.map(({ p, i, item }) => (
        <div
          key={i}
          className="cover-piece"
          style={{
            left: `${p.x * 100}%`,
            top: `${p.y * 100}%`,
            transform: `translate(-50%,-50%) rotate(${p.rotation}deg) scale(${p.scale})`,
          }}
        >
          <ItemArt item={item!} />
        </div>
      ))}
      {decorations &&
        outfit.mode === 'collage' &&
        outfit.stickers.map((s) => (
          <div
            key={s.id}
            className="cover-sticker"
            style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, transform: `translate(-50%,-50%) rotate(${s.rotation}deg) scale(${s.scale * 0.5})` }}
          >
            <StickerArt sticker={s} />
          </div>
        ))}
    </div>
  );
}

export function OutfitCard({
  outfit,
  items,
  onToggleFavorite,
  onMenu,
  decorations,
}: {
  outfit: Outfit;
  items: ClothingItem[];
  onToggleFavorite: () => void;
  onMenu: () => void;
  decorations: boolean;
}) {
  return (
    <div className="outfit-card">
      <button type="button" className="outfit-card-main" onClick={() => navigate(`/studio/${outfit.id}`)} aria-label={`Open ${outfit.name} in Outfit Studio`}>
        <OutfitCover outfit={outfit} items={items} decorations={decorations} />
        <span className="outfit-card-name">{outfit.name}</span>
        <span className="outfit-card-sub">
          {outfit.items.length} piece{outfit.items.length === 1 ? '' : 's'}
          {outfit.occasion ? ` · ${outfit.occasion}` : ''}
        </span>
        {outfit.tags.length > 0 && (
          <span className="tag-row">
            {outfit.tags.slice(0, 3).map((t) => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </span>
        )}
      </button>
      <div className="outfit-card-actions">
        <button
          type="button"
          className={`fav-btn static ${outfit.isFavorite ? 'on' : ''}`}
          aria-pressed={outfit.isFavorite}
          aria-label={outfit.isFavorite ? `Remove ${outfit.name} from favourites` : `Favourite ${outfit.name}`}
          onClick={onToggleFavorite}
        >
          <Icon name="heart" size={18} filled={outfit.isFavorite} />
        </button>
        <button type="button" className="icon-btn" aria-label={`More actions for ${outfit.name}`} onClick={onMenu}>
          <Icon name="more" />
        </button>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { OutfitCover } from '../components/cards';
import { Icon } from '../components/Icon';
import { ItemArt } from '../components/ItemArt';
import { Button, Chip, ConfirmDialog, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { AVAILABILITY_LABELS, categoryById, colorById, OCCASIONS, PATTERNS, SEASONS } from '../domain/catalog';
import type { ClothingItem } from '../domain/types';
import { nowIso } from '../domain/util';
import { navigate } from '../router';

export function ItemDetail({ id }: { id: string }) {
  const { data, dispatch, deleteItem } = useStore();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const item = data.items.find((i) => i.id === id);

  if (!item) {
    return (
      <main id="main" tabIndex={-1} className="screen">
        <Window title="Not found" icon="warning" headingLevel={1} id="nf">
          <p>That item isn’t in your closet anymore.</p>
          <Button onClick={() => navigate('/closet')}>Back to closet</Button>
        </Window>
      </main>
    );
  }
  const patch = (p: Partial<ClothingItem>) => dispatch({ type: 'item/patch', id: item.id, patch: p });
  const cat = categoryById(item.category);
  const colors = [item.primaryColor, ...(item.secondaryColors ?? [])].map((c) => colorById(c)).filter(Boolean);
  const inOutfits = data.outfits.filter((o) => o.items.some((p) => p.itemId === item.id));
  const label = (list: { id: string; label: string }[], ids: string[]) => ids.map((x) => list.find((l) => l.id === x)?.label ?? x).join(', ');

  const rows: [string, string | undefined][] = [
    ['Category', `${cat.label}${item.subcategory ? ` · ${item.subcategory}` : ''}`],
    ['Colours', colors.map((c) => c!.label).join(', ') || undefined],
    ['Pattern', PATTERNS.find((p) => p.id === item.pattern)?.label],
    ['Seasons', label(SEASONS, item.seasons) || undefined],
    ['Occasions', label(OCCASIONS, item.occasions) || undefined],
    ['Brand', item.brand],
    ['Material', item.material],
    ['Size', item.size],
    ['Fit notes', item.fitNotes],
    ['Care', item.careNotes],
    ['Notes', item.notes],
  ];

  return (
    <main id="main" tabIndex={-1} className="screen">
      <a href="#/closet" className="back-link">
        <Icon name="left" size={16} /> My Closet
      </a>
      <Window
        title={item.name}
        icon={cat.icon}
        headingLevel={1}
        id="item-title"
        actions={
          <button type="button" className={`titlebar-btn ${item.isFavorite ? 'on' : ''}`} aria-pressed={item.isFavorite} aria-label={item.isFavorite ? 'Remove from favourites' : 'Add to favourites'} onClick={() => patch({ isFavorite: !item.isFavorite })}>
            <Icon name="heart" size={16} filled={item.isFavorite} />
          </button>
        }
      >
        {item.archivedAt && (
          <div className="banner" role="status">
            <Icon name="archive" size={16} /> Archived — hidden from your closet and outfit ideas.
            <Button size="sm" icon="restore" onClick={() => { patch({ archivedAt: undefined }); toast('Restored to your closet!'); }}>
              Restore
            </Button>
          </div>
        )}
        <div className="detail">
          <div className="detail-art">
            <ItemArt item={item} size="full" />
            {!item.imageId && <span className="photo-hint">{item.isDemo ? 'Sample illustration' : 'No photo — illustrated placeholder'}</span>}
          </div>
          <div className="detail-info">
            <div className="row wrap">
              <Button variant="primary" icon="studio" onClick={() => navigate(`/studio?add=${encodeURIComponent(item.id)}`)}>
                Add to outfit
              </Button>
              <Button icon="edit" onClick={() => navigate(`/item/${encodeURIComponent(item.id)}/edit`)}>
                Edit item
              </Button>
            </div>

            <fieldset className="fieldset">
              <legend>Status</legend>
              <div className="chip-row wrap">
                {(Object.keys(AVAILABILITY_LABELS) as ClothingItem['availability'][]).map((a) => (
                  <Chip key={a} selected={item.availability === a} onClick={() => patch({ availability: a })}>
                    {AVAILABILITY_LABELS[a]}
                  </Chip>
                ))}
              </div>
            </fieldset>

            <dl className="spec-list">
              {rows
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              {item.styleTags.length > 0 && (
                <div>
                  <dt>Tags</dt>
                  <dd className="tag-row">
                    {item.styleTags.map((t) => (
                      <span key={t} className="tag">
                        {t}
                      </span>
                    ))}
                  </dd>
                </div>
              )}
              {data.prefs.wearTracking && (
                <div>
                  <dt>Worn</dt>
                  <dd>
                    {item.wearCount} time{item.wearCount === 1 ? '' : 's'}{' '}
                    <Button size="sm" icon="plus" onClick={() => { patch({ wearCount: item.wearCount + 1 }); toast('Logged a wear'); }}>
                      Wore it
                    </Button>
                  </dd>
                </div>
              )}
            </dl>

            {inOutfits.length > 0 && (
              <section>
                <h2 className="section-title">In {inOutfits.length} look{inOutfits.length === 1 ? '' : 's'}</h2>
                <div className="cover-row">
                  {inOutfits.map((o) => (
                    <a key={o.id} href={`#/studio/${o.id}`} className="cover-link">
                      <OutfitCover outfit={o} items={data.items} decorations={data.prefs.decorations} />
                      <span>{o.name}</span>
                    </a>
                  ))}
                </div>
              </section>
            )}

            <details className="disclosure">
              <summary>More actions</summary>
              <div className="row wrap">
                <Button icon="copy" onClick={() => navigate(`/item/new?from=${encodeURIComponent(item.id)}`)}>
                  Duplicate
                </Button>
                {!item.archivedAt ? (
                  <Button
                    icon="archive"
                    onClick={() => {
                      patch({ archivedAt: nowIso() });
                      toast('Archived — you can restore it anytime.', 'info', { label: 'Undo', run: () => patch({ archivedAt: undefined }) });
                    }}
                  >
                    Archive
                  </Button>
                ) : null}
                <Button variant="danger" icon="trash" onClick={() => setConfirm(true)}>
                  Delete permanently
                </Button>
              </div>
              <p className="hint">Archive hides an item but keeps it. Delete removes it and its photo for good.</p>
            </details>
          </div>
        </div>
      </Window>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        danger
        title="Delete permanently?"
        confirmLabel="Delete"
        message={
          <p>
            “{item.name}” and its photo will be removed from this device{inOutfits.length ? ` and from ${inOutfits.length} look${inOutfits.length === 1 ? '' : 's'}` : ''}. This can’t be undone.
            Prefer to keep it? Archive instead.
          </p>
        }
        onConfirm={async () => {
          await deleteItem(item.id);
          toast('Item deleted', 'info');
          navigate('/closet');
        }}
      />
    </main>
  );
}

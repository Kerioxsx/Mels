import { useMemo, useState } from 'react';
import { ItemCard } from '../components/cards';
import { Icon } from '../components/Icon';
import { Button, Chip, ConfirmDialog, Dialog, EmptyState, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { AVAILABILITY_LABELS, CATEGORIES, COLORS, OCCASIONS, SEASONS } from '../domain/catalog';
import { activeFilterCount, EMPTY_FILTERS, matchesFilters, SORT_LABELS, sortItems, type ClosetFilters, type SortKey } from '../domain/closet';
import type { ClothingItem } from '../domain/types';
import { nowIso, toggleIn } from '../domain/util';
import { navigate } from '../router';

// Filters survive navigating to an item and back.
let remembered: { f: ClosetFilters; sort: SortKey } = { f: EMPTY_FILTERS, sort: 'recent' };

export function Closet() {
  const { data, dispatch, deleteItem } = useStore();
  const toast = useToast();
  const [f, setF] = useState<ClosetFilters>(remembered.f);
  const [sort, setSort] = useState<SortKey>(remembered.sort);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  remembered = { f, sort };

  const update = (p: Partial<ClosetFilters>) => setF((x) => ({ ...x, ...p }));
  const visible = useMemo(() => sortItems(data.items.filter((i) => matchesFilters(i, f)), sort), [data.items, f, sort]);
  const nFilters = activeFilterCount(f);
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const i of data.items) if (!i.archivedAt) m[i.category] = (m[i.category] ?? 0) + 1;
    return m;
  }, [data.items]);
  const totalActive = data.items.filter((i) => !i.archivedAt).length;

  const batch = (patch: Partial<ClothingItem>) => {
    for (const id of selected) dispatch({ type: 'item/patch', id, patch });
  };

  return (
    <main id="main" tabIndex={-1} className="screen">
      <Window
        title="My Closet"
        icon="hanger"
        headingLevel={1}
        id="closet-title"
        actions={
          <button type="button" className="titlebar-btn" onClick={() => navigate('/item/new')} aria-label="Add item">
            <Icon name="plus" size={16} />
          </button>
        }
      >
        <div className="closet-toolbar">
          <div className="search">
            <Icon name="search" size={18} />
            <label htmlFor="closet-search" className="sr-only">
              Search your closet
            </label>
            <input
              id="closet-search"
              type="search"
              placeholder="Search name, colour, tag, brand…"
              value={f.query}
              onChange={(e) => update({ query: e.target.value })}
            />
          </div>
          <div className="row">
            <Button icon="filter" onClick={() => setFiltersOpen(true)} aria-label={`Filters${nFilters ? `, ${nFilters} active` : ''}`}>
              Filters{nFilters ? ` (${nFilters})` : ''}
            </Button>
            <label className="sr-only" htmlFor="closet-sort">
              Sort by
            </label>
            <select id="closet-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {Object.entries(SORT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="chip-row scroll" role="group" aria-label="Category">
          <Chip selected={f.category === 'all'} onClick={() => update({ category: 'all' })}>
            All ({totalActive})
          </Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c.id} selected={f.category === c.id} onClick={() => update({ category: c.id })}>
              {c.label}
              {counts[c.id] ? ` (${counts[c.id]})` : ''}
            </Chip>
          ))}
        </div>

        <div className="closet-subbar">
          <p className="muted small" aria-live="polite">
            {visible.length} {f.showArchived ? 'archived ' : ''}item{visible.length === 1 ? '' : 's'}
          </p>
          <div className="row">
            {(nFilters > 0 || f.query || f.category !== 'all') && (
              <Button size="sm" variant="ghost" icon="close" onClick={() => setF(EMPTY_FILTERS)}>
                Clear
              </Button>
            )}
            {visible.length > 0 && (
              <Button
                size="sm"
                variant={selecting ? 'primary' : 'ghost'}
                icon="check"
                onClick={() => {
                  setSelecting(!selecting);
                  setSelected([]);
                }}
              >
                {selecting ? 'Done' : 'Select'}
              </Button>
            )}
          </div>
        </div>

        {selecting && (
          <div className="batch-bar" role="toolbar" aria-label="Batch actions">
            <span>{selected.length} selected</span>
            <Button size="sm" onClick={() => setSelected(selected.length === visible.length ? [] : visible.map((i) => i.id))}>
              {selected.length === visible.length ? 'None' : 'All'}
            </Button>
            {!f.showArchived ? (
              <>
                <Button size="sm" icon="heart" disabled={!selected.length} onClick={() => { batch({ isFavorite: true }); toast(`Favourited ${selected.length}`); }}>
                  Favourite
                </Button>
                <Button size="sm" icon="info" disabled={!selected.length} onClick={() => { batch({ availability: 'laundry' }); toast(`Marked ${selected.length} as in laundry`, 'info'); }}>
                  Laundry
                </Button>
                <Button size="sm" icon="check" disabled={!selected.length} onClick={() => { batch({ availability: 'available' }); toast(`Marked ${selected.length} available`, 'info'); }}>
                  Available
                </Button>
                <Button
                  size="sm"
                  icon="archive"
                  disabled={!selected.length}
                  onClick={() => {
                    const ids = [...selected];
                    batch({ archivedAt: nowIso() });
                    setSelected([]);
                    toast(`Archived ${ids.length}`, 'info', {
                      label: 'Undo',
                      run: () => ids.forEach((id) => dispatch({ type: 'item/patch', id, patch: { archivedAt: undefined } })),
                    });
                  }}
                >
                  Archive
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" icon="restore" disabled={!selected.length} onClick={() => { batch({ archivedAt: undefined }); setSelected([]); toast('Restored'); }}>
                  Restore
                </Button>
                <Button size="sm" variant="danger" icon="trash" disabled={!selected.length} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
              </>
            )}
          </div>
        )}

        {data.items.length === 0 ? (
          <EmptyState title="It’s a fresh closet." body="Add a few pieces and start making looks.">
            <Button variant="primary" icon="plus" onClick={() => navigate('/item/new')}>
              Add an item
            </Button>
            <Button icon="sparkle" onClick={() => dispatch({ type: 'demo/add' })}>
              Try demo pieces
            </Button>
          </EmptyState>
        ) : visible.length === 0 ? (
          <EmptyState art="rack" title="Nothing in this rack yet." body="Try a different search or clear your filters.">
            <Button onClick={() => setF(EMPTY_FILTERS)}>Clear filters</Button>
            <Button variant="primary" icon="plus" onClick={() => navigate('/item/new')}>
              Add an item
            </Button>
          </EmptyState>
        ) : (
          <div className="item-grid">
            {visible.map((i) => (
              <ItemCard
                key={i.id}
                item={i}
                selectable={selecting}
                selected={selected.includes(i.id)}
                onSelect={() => setSelected((s) => toggleIn(s, i.id))}
                onToggleFavorite={() => dispatch({ type: 'item/patch', id: i.id, patch: { isFavorite: !i.isFavorite } })}
              />
            ))}
          </div>
        )}
      </Window>

      <button type="button" className="fab" onClick={() => navigate('/item/new')} aria-label="Add item">
        <Icon name="plus" size={26} />
      </button>

      <Dialog
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        icon="filter"
        footer={
          <>
            <Button variant="ghost" onClick={() => setF({ ...EMPTY_FILTERS, query: f.query, category: f.category })}>
              Clear filters
            </Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>
              Show {visible.length} item{visible.length === 1 ? '' : 's'}
            </Button>
          </>
        }
      >
        <fieldset className="fieldset">
          <legend>Colour</legend>
          <div className="chip-row wrap">
            {COLORS.map((c) => (
              <Chip key={c.id} color={c.hex} selected={f.colors.includes(c.id)} onClick={() => update({ colors: toggleIn(f.colors, c.id) })}>
                {c.label}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend>Season</legend>
          <div className="chip-row wrap">
            {SEASONS.map((s) => (
              <Chip key={s.id} selected={f.seasons.includes(s.id)} onClick={() => update({ seasons: toggleIn(f.seasons, s.id) })}>
                {s.label}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend>Occasion</legend>
          <div className="chip-row wrap">
            {OCCASIONS.map((o) => (
              <Chip key={o.id} selected={f.occasions.includes(o.id)} onClick={() => update({ occasions: toggleIn(f.occasions, o.id) })}>
                {o.label}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend>Availability</legend>
          <div className="chip-row wrap">
            {(Object.keys(AVAILABILITY_LABELS) as (keyof typeof AVAILABILITY_LABELS)[]).map((a) => (
              <Chip key={a} selected={f.availability.includes(a)} onClick={() => update({ availability: toggleIn(f.availability, a) })}>
                {AVAILABILITY_LABELS[a]}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset className="fieldset">
          <legend>More</legend>
          <div className="chip-row wrap">
            <Chip selected={f.favoritesOnly} onClick={() => update({ favoritesOnly: !f.favoritesOnly })}>
              Favourites only
            </Chip>
            <Chip selected={f.showArchived} onClick={() => update({ showArchived: !f.showArchived })}>
              Show archived instead
            </Chip>
          </div>
        </fieldset>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        danger
        title="Delete permanently?"
        confirmLabel={`Delete ${selected.length}`}
        message={
          <p>
            This removes {selected.length} item{selected.length === 1 ? '' : 's'} and {selected.length === 1 ? 'its photo' : 'their photos'} from this
            device and from any outfits. This can’t be undone.
          </p>
        }
        onConfirm={async () => {
          const n = selected.length;
          for (const id of selected) await deleteItem(id);
          setSelected([]);
          toast(`Deleted ${n}`, 'info');
        }}
      />
    </main>
  );
}

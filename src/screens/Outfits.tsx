import { useMemo, useState } from 'react';
import { OutfitCard, OutfitCover } from '../components/cards';
import { Icon } from '../components/Icon';
import { Button, Chip, ConfirmDialog, Dialog, EmptyState, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { OCCASIONS, SEASONS } from '../domain/catalog';
import { duplicateOutfit } from '../domain/outfit';
import type { Occasion, Outfit, Season } from '../domain/types';
import { nowIso, toggleIn } from '../domain/util';
import { navigate } from '../router';

export function Outfits() {
  const { data, dispatch } = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [favOnly, setFavOnly] = useState(false);
  const [occ, setOcc] = useState<Occasion[]>([]);
  const [sea, setSea] = useState<Season[]>([]);
  const [archived, setArchived] = useState(false);
  const [menuFor, setMenuFor] = useState<Outfit | null>(null);
  const [confirmDel, setConfirmDel] = useState<Outfit | null>(null);
  const [comparing, setComparing] = useState<string[] | null>(null);
  const [showCompare, setShowCompare] = useState(false);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return data.outfits
      .filter((o) => Boolean(o.archivedAt) === archived)
      .filter((o) => !favOnly || o.isFavorite)
      .filter((o) => !occ.length || (o.occasion && occ.includes(o.occasion)))
      .filter((o) => !sea.length || (o.season && sea.includes(o.season)))
      .filter((o) => {
        if (!terms.length) return true;
        const text = [o.name, ...o.tags, o.occasion, o.notes].join(' ').toLowerCase();
        return terms.every((t) => text.includes(t));
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [data.outfits, q, favOnly, occ, sea, archived]);

  const patch = (o: Outfit, p: Partial<Outfit>) => dispatch({ type: 'outfit/patch', id: o.id, patch: p });
  const share = async (o: Outfit) => {
    const names = o.items.map((p) => data.items.find((i) => i.id === p.itemId)?.name).filter(Boolean);
    const text = `${o.name}\n${names.map((n) => `• ${n}`).join('\n')}\n— made with CLOSET.EXE`;
    try {
      if (navigator.share) await navigator.share({ title: o.name, text });
      else {
        await navigator.clipboard.writeText(text);
        toast('Outfit list copied.');
      }
    } catch {
      /* cancelled */
    }
  };
  const compareOutfits = (comparing ?? []).map((id) => data.outfits.find((o) => o.id === id)).filter(Boolean) as Outfit[];

  return (
    <main id="main" tabIndex={-1} className="screen">
      <Window
        title="Saved looks"
        icon="heart"
        headingLevel={1}
        id="outfits-title"
        actions={
          <button type="button" className="titlebar-btn" aria-label="New outfit" onClick={() => navigate('/studio?new=1')}>
            <Icon name="plus" size={16} />
          </button>
        }
      >
        <div className="closet-toolbar">
          <div className="search">
            <Icon name="search" size={18} />
            <label htmlFor="o-search" className="sr-only">
              Search looks
            </label>
            <input id="o-search" type="search" placeholder="Search by name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="row">
            <Button icon="plus" variant="primary" onClick={() => navigate('/studio?new=1')}>
              New look
            </Button>
            {list.length >= 2 && (
              <Button icon="grid" variant={comparing ? 'primary' : 'secondary'} onClick={() => setComparing(comparing ? null : [])}>
                {comparing ? 'Cancel compare' : 'Compare'}
              </Button>
            )}
          </div>
        </div>
        <div className="chip-row scroll" role="group" aria-label="Filter looks">
          <Chip selected={favOnly} onClick={() => setFavOnly(!favOnly)}>
            Favourites
          </Chip>
          {OCCASIONS.map((o) => (
            <Chip key={o.id} selected={occ.includes(o.id)} onClick={() => setOcc(toggleIn(occ, o.id))}>
              {o.label}
            </Chip>
          ))}
          {SEASONS.map((s) => (
            <Chip key={s.id} selected={sea.includes(s.id)} onClick={() => setSea(toggleIn(sea, s.id))}>
              {s.label}
            </Chip>
          ))}
          <Chip selected={archived} onClick={() => setArchived(!archived)}>
            Archived
          </Chip>
        </div>

        {comparing && (
          <div className="batch-bar" role="status">
            <span>Pick two looks to compare ({comparing.length}/2)</span>
            <Button size="sm" variant="primary" disabled={comparing.length !== 2} onClick={() => setShowCompare(true)}>
              Compare side by side
            </Button>
          </div>
        )}

        {data.outfits.length === 0 ? (
          <EmptyState title="No looks yet." body="Mix pieces in the Outfit Studio and save your favourites here.">
            <Button variant="primary" icon="studio" onClick={() => navigate('/studio?new=1')}>
              Build an outfit
            </Button>
          </EmptyState>
        ) : list.length === 0 ? (
          <EmptyState art="rack" title="Nothing in this rack yet." body="Try a different search or clear your filters." />
        ) : (
          <div className="outfit-grid">
            {list.map((o) =>
              comparing ? (
                <button
                  key={o.id}
                  type="button"
                  className={`outfit-card compare-pick ${comparing.includes(o.id) ? 'is-selected' : ''}`}
                  aria-pressed={comparing.includes(o.id)}
                  onClick={() => setComparing(comparing.includes(o.id) ? comparing.filter((x) => x !== o.id) : [...comparing, o.id].slice(-2))}
                >
                  <OutfitCover outfit={o} items={data.items} decorations={data.prefs.decorations} />
                  <span className="outfit-card-name">
                    {comparing.includes(o.id) && <Icon name="check" size={14} />} {o.name}
                  </span>
                </button>
              ) : (
                <OutfitCard
                  key={o.id}
                  outfit={o}
                  items={data.items}
                  decorations={data.prefs.decorations}
                  onToggleFavorite={() => patch(o, { isFavorite: !o.isFavorite })}
                  onMenu={() => setMenuFor(o)}
                />
              ),
            )}
          </div>
        )}
      </Window>

      <Dialog open={Boolean(menuFor)} onClose={() => setMenuFor(null)} title={menuFor?.name ?? ''} icon="more">
        {menuFor && (
          <div className="menu-list">
            <Button icon="edit" onClick={() => navigate(`/studio/${menuFor.id}`)}>
              Edit
            </Button>
            <Button
              icon="copy"
              onClick={() => {
                const c = duplicateOutfit(menuFor);
                dispatch({ type: 'outfit/upsert', outfit: c });
                setMenuFor(null);
                toast('Duplicated — this look is yours to remix.');
              }}
            >
              Duplicate
            </Button>
            <Button icon="calendar" onClick={() => navigate(`/calendar?outfit=${menuFor.id}`)}>
              Add to calendar
            </Button>
            <Button icon="share" onClick={() => share(menuFor)}>
              Share as text
            </Button>
            {menuFor.archivedAt ? (
              <Button
                icon="restore"
                onClick={() => {
                  patch(menuFor, { archivedAt: undefined });
                  setMenuFor(null);
                  toast('Restored');
                }}
              >
                Restore
              </Button>
            ) : (
              <Button
                icon="archive"
                onClick={() => {
                  const o = menuFor;
                  patch(o, { archivedAt: nowIso() });
                  setMenuFor(null);
                  toast('Archived', 'info', { label: 'Undo', run: () => patch(o, { archivedAt: undefined }) });
                }}
              >
                Archive
              </Button>
            )}
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                setConfirmDel(menuFor);
                setMenuFor(null);
              }}
            >
              Delete
            </Button>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmDel)}
        onClose={() => setConfirmDel(null)}
        danger
        title="Delete this look?"
        confirmLabel="Delete"
        message={<p>“{confirmDel?.name}” and any calendar plans using it will be removed. Your clothing items stay in your closet.</p>}
        onConfirm={() => {
          if (confirmDel) dispatch({ type: 'outfit/delete', id: confirmDel.id });
          toast('Look deleted', 'info');
        }}
      />

      <Dialog open={showCompare} onClose={() => setShowCompare(false)} title="Compare looks" icon="grid" wide>
        <div className="compare">
          {compareOutfits.map((o) => (
            <div key={o.id} className="compare-col">
              <OutfitCover outfit={o} items={data.items} decorations={data.prefs.decorations} />
              <h3>{o.name}</h3>
              <ul className="small">
                {o.items.map((p, i) => (
                  <li key={i}>{data.items.find((it) => it.id === p.itemId)?.name ?? 'Removed piece'}</li>
                ))}
              </ul>
              <Button size="sm" icon="edit" onClick={() => navigate(`/studio/${o.id}`)}>
                Open
              </Button>
            </div>
          ))}
        </div>
      </Dialog>
    </main>
  );
}

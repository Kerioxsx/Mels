import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Icon } from '../components/Icon';
import { ItemArt } from '../components/ItemArt';
import { STICKER_KINDS, StickerArt } from '../components/Stickers';
import { Button, Chip, Dialog, Field, PixelHeart, useToast, Window } from '../components/ui';
import { useStore } from '../data/store';
import { AVAILABILITY_LABELS, CATEGORIES, colorById, OCCASIONS, SEASONS } from '../domain/catalog';
import { matchesFilters, EMPTY_FILTERS } from '../domain/closet';
import { createHistory, push, redo, replace, undo, type History } from '../domain/history';
import { addItemToOutfit, duplicateOutfit, moveLayer, newOutfit, outfitFromItems, removePlacement, unavailableIn, updatePlacement } from '../domain/outfit';
import { recommend } from '../domain/recommend';
import type { Outfit, Sticker } from '../domain/types';
import { clamp, uid } from '../domain/util';
import { navigate, type Route } from '../router';

type Sel = { kind: 'item'; index: number } | { kind: 'sticker'; id: string } | null;
const SNAP = 0.02;

export function Studio({ route }: { route: Extract<Route, { name: 'studio' }> }) {
  const { data, dispatch } = useStore();
  const toast = useToast();
  const items = data.items;

  // ---- choose what we're editing (once per route) ----
  const initial = useMemo<Outfit>(() => {
    if (route.id) {
      const o = data.outfits.find((x) => x.id === route.id);
      if (o) return o;
    }
    let base = !route.fresh && data.draft ? data.draft : newOutfit(data.prefs.defaultMode);
    if (route.add) {
      const it = items.find((i) => i.id === route.add);
      if (it) base = addItemToOutfit(base, it, items);
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.id, route.add, route.fresh, route.draft]);

  const [hist, setHist] = useState<History<Outfit>>(() => createHistory(initial));
  const [sel, setSel] = useState<Sel>(null);
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false });
  const [pickerCat, setPickerCat] = useState<string>('all');
  const [pickerQuery, setPickerQuery] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [clean, setClean] = useState(!data.prefs.decorations);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6));
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: Outfit; px: number; py: number; x0: number; y0: number; moved: boolean } | null>(null);

  useEffect(() => {
    setHist(createHistory(initial));
    setSel(null);
  }, [initial]);

  const outfit = hist.present;
  const isSaved = data.outfits.some((o) => o.id === outfit.id);
  const commit = useCallback((next: Outfit) => setHist((h) => push(h, next)), []);

  // ---- autosave: saved looks update in place, new looks are kept as a draft ----
  useEffect(() => {
    const t = setTimeout(() => {
      if (data.outfits.some((o) => o.id === outfit.id)) {
        const cur = data.outfits.find((o) => o.id === outfit.id);
        if (cur && JSON.stringify({ ...cur, updatedAt: '' }) !== JSON.stringify({ ...outfit, updatedAt: '' })) {
          dispatch({ type: 'outfit/upsert', outfit });
        }
      } else if (outfit.items.length || outfit.stickers.length || data.draft) {
        if (data.draft !== outfit) dispatch({ type: 'draft', draft: outfit });
      }
    }, 400);
    return () => clearTimeout(t);
  }, [outfit, data.outfits, data.draft, dispatch]);

  // ---- helpers ----
  const placed = outfit.items.map((p, index) => ({ p, index, item: items.find((i) => i.id === p.itemId) }));
  const selItem = sel?.kind === 'item' ? placed[sel.index] : undefined;
  const selSticker = sel?.kind === 'sticker' ? outfit.stickers.find((s) => s.id === sel.id) : undefined;
  const { unavailable, missing } = unavailableIn(outfit, items);

  const addItem = (id: string) => {
    const it = items.find((i) => i.id === id);
    if (!it) return;
    const next = addItemToOutfit(outfit, it, items);
    commit(next);
    // The new placement is the only object not already in the previous list.
    const idx = next.items.findIndex((p) => !outfit.items.includes(p));
    setSel(idx >= 0 ? { kind: 'item', index: idx } : null);
    if (it.archivedAt || it.availability !== 'available') {
      toast(`Heads up: ${it.name} is ${it.archivedAt ? 'archived' : AVAILABILITY_LABELS[it.availability].toLowerCase()}.`, 'info');
    }
  };

  const patchSel = (patch: Partial<{ x: number; y: number; scale: number; rotation: number }>) => {
    if (sel?.kind === 'item') commit(updatePlacement(outfit, sel.index, patch));
    if (sel?.kind === 'sticker') commit(patchSticker(outfit, sel.id, patch));
  };

  const removeSel = () => {
    if (sel?.kind === 'item') commit(removePlacement(outfit, sel.index));
    if (sel?.kind === 'sticker') commit({ ...outfit, stickers: outfit.stickers.filter((s) => s.id !== sel.id) });
    setSel(null);
  };

  const layer = (dir: 1 | -1) => {
    if (sel?.kind !== 'item') return;
    const r = moveLayer(outfit, sel.index, dir);
    commit(r.outfit);
    setSel({ kind: 'item', index: r.index });
  };

  const surprise = () => {
    const pool = items.filter((i) => !i.archivedAt);
    const [s] = recommend(pool, { styleInterests: data.prefs.styleInterests, seed, count: 1 });
    setSeed((x) => x + 1);
    if (!s) return toast('Add a top + bottom or a one-piece to get ideas.', 'info');
    commit({ ...outfitFromItems(s.items, items, outfit.name, outfit.mode), id: outfit.id, stickers: outfit.stickers, tags: outfit.tags, createdAt: outfit.createdAt, isFavorite: outfit.isFavorite, occasion: outfit.occasion, season: outfit.season, notes: outfit.notes });
    setSel(null);
    toast(`Outfit idea unlocked. ${s.reasons[0]}`, 'info', { label: 'Undo', run: () => setHist((h) => undo(h)) });
  };

  const save = () => {
    if (!outfit.items.length && !outfit.stickers.length) return toast('Add at least one piece first.', 'info');
    if (!isSaved && (outfit.name === 'Untitled look' || !outfit.name.trim())) return setDetailsOpen(true);
    dispatch({ type: 'outfit/upsert', outfit });
    if (!isSaved) dispatch({ type: 'draft', draft: undefined });
    setSavedOpen(true);
  };

  const duplicate = () => {
    const copy = duplicateOutfit(outfit);
    dispatch({ type: 'outfit/upsert', outfit: copy });
    toast('Duplicated — now editing the copy.');
    navigate(`/studio/${copy.id}`);
  };

  const share = async () => {
    const list = placed.filter((x) => x.item).map((x) => `• ${x.item!.name}`).join('\n');
    const text = `${outfit.name}\n${list}\n— made with CLOSET.EXE`;
    try {
      if (navigator.share) await navigator.share({ title: outfit.name, text });
      else {
        await navigator.clipboard.writeText(text);
        toast('Outfit list copied — paste it anywhere.');
      }
    } catch {
      /* cancelled */
    }
  };

  // ---- pointer dragging (canvas pieces & stickers) ----
  const onPointerDown = (e: RPointerEvent, s: NonNullable<Sel>) => {
    e.stopPropagation();
    setSel(s);
    const pos = s.kind === 'item' ? outfit.items[s.index] : outfit.stickers.find((x) => x.id === s.id)!;
    drag.current = { start: outfit, px: e.clientX, py: e.clientY, x0: pos.x, y0: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: RPointerEvent, s: NonNullable<Sel>) => {
    const d = drag.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!d || !rect) return;
    let x = d.x0 + (e.clientX - d.px) / rect.width;
    let y = d.y0 + (e.clientY - d.py) / rect.height;
    if (!d.moved && Math.hypot(e.clientX - d.px, e.clientY - d.py) < 3) return;
    d.moved = true;
    const v = Math.abs(x - 0.5) < SNAP;
    const h = Math.abs(y - 0.5) < SNAP;
    if (v) x = 0.5;
    if (h) y = 0.5;
    setGuides({ v, h });
    x = clamp(x, 0, 1);
    y = clamp(y, 0, 1);
    const next = s.kind === 'item' ? updatePlacement(d.start, s.index, { x, y }) : patchSticker(d.start, s.id, { x, y });
    setHist((hh) => replace(hh, next));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setGuides({ v: false, h: false });
    if (d?.moved) setHist((h) => push({ ...h, present: d.start }, h.present));
  };

  // ---- keyboard shortcuts ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.querySelector('dialog[open]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setHist((h) => (e.shiftKey ? redo(h) : undo(h)));
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        setHist((h) => redo(h));
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicate();
      } else if (sel && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        removeSel();
      } else if (sel && e.key.startsWith('Arrow')) {
        const pos = selItem?.p ?? selSticker;
        if (!pos) return;
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        patchSel({ x: pos.x + dx, y: pos.y + dy });
      } else if (sel && (e.key === '+' || e.key === '=')) {
        const pos = selItem?.p ?? selSticker;
        if (pos) patchSel({ scale: pos.scale + 0.1 });
      } else if (sel && e.key === '-') {
        const pos = selItem?.p ?? selSticker;
        if (pos) patchSel({ scale: Math.max(0.3, pos.scale - 0.1) });
      } else if (sel && (e.key === '[' || e.key === ']')) {
        const pos = selItem?.p ?? selSticker;
        if (pos) patchSel({ rotation: pos.rotation + (e.key === ']' ? 15 : -15) });
      } else if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- picker list ----
  const pickerItems = useMemo(
    () => items.filter((i) => matchesFilters(i, { ...EMPTY_FILTERS, category: pickerCat, query: pickerQuery })),
    [items, pickerCat, pickerQuery],
  );

  const showDecor = outfit.mode === 'collage' && !clean;
  const addSticker = (kind: Sticker['kind']) => {
    const colorsInLook = placed.map((x) => colorById(x.item?.primaryColor)?.hex).filter(Boolean) as string[];
    const st: Sticker = {
      id: uid('s_'),
      kind,
      x: 0.2 + Math.random() * 0.6,
      y: 0.15 + Math.random() * 0.2,
      scale: 1,
      rotation: Math.round(Math.random() * 30 - 15),
      text: kind === 'text' ? outfit.name : undefined,
      color: kind === 'swatch' ? colorsInLook[outfit.stickers.filter((s) => s.kind === 'swatch').length % Math.max(1, colorsInLook.length)] ?? '#E84A9B' : undefined,
    };
    commit({ ...outfit, stickers: [...outfit.stickers, st] });
    setSel({ kind: 'sticker', id: st.id });
  };

  const selName = selItem ? selItem.item?.name ?? 'Removed piece' : selSticker ? STICKER_KINDS.find((k) => k.kind === selSticker.kind)?.label : '';
  const selPos = selItem?.p ?? selSticker;

  return (
    <main id="main" tabIndex={-1} className="screen studio">
      <Window
        title={
          <span className="studio-title">
            {outfit.name}
            <span className="save-state">{isSaved ? ' · autosaved' : outfit.items.length ? ' · draft' : ''}</span>
          </span>
        }
        icon="studio"
        headingLevel={1}
        id="studio-title"
        actions={
          <a className="titlebar-link" href="#/outfits">
            Saved looks
          </a>
        }
      >
        <div className="studio-toolbar" role="toolbar" aria-label="Outfit tools">
          <div className="row">
            <button type="button" className="icon-btn" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!hist.past.length} onClick={() => setHist(undo)}>
              <Icon name="undo" />
            </button>
            <button type="button" className="icon-btn" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!hist.future.length} onClick={() => setHist(redo)}>
              <Icon name="redo" />
            </button>
            <Button size="sm" icon="shuffle" onClick={surprise}>
              Surprise me
            </Button>
          </div>
          <div className="row">
            <Button size="sm" icon="edit" onClick={() => setDetailsOpen(true)}>
              Details
            </Button>
            <Button size="sm" icon="share" onClick={share} disabled={!outfit.items.length}>
              Share
            </Button>
            <Button size="sm" variant="primary" icon="save" onClick={save}>
              {isSaved ? 'Saved' : 'Save'}
            </Button>
          </div>
        </div>

        <div className="mode-toggle" role="radiogroup" aria-label="Preview mode">
          {(
            [
              ['flatlay', 'Flat-lay'],
              ['collage', 'Collage'],
            ] as const
          ).map(([m, l]) => (
            <button key={m} type="button" role="radio" aria-checked={outfit.mode === m} onClick={() => commit({ ...outfit, mode: m })}>
              {outfit.mode === m && <Icon name="check" size={14} />} {l}
            </button>
          ))}
          <button type="button" role="radio" aria-checked={false} aria-disabled="true" disabled title="Avatar mode is planned for v1.1">
            Avatar <span className="soon">soon</span>
          </button>
        </div>

        <div className="studio-layout">
          <div className="studio-stage">
            <div
              ref={canvasRef}
              className={`canvas mode-${outfit.mode} ${showDecor ? 'decor' : ''}`}
              onPointerDown={() => setSel(null)}
              role="group"
              aria-label={`Outfit canvas with ${outfit.items.length} piece${outfit.items.length === 1 ? '' : 's'}. Select a piece, then use arrow keys to move it.`}
            >
              {guides.v && <span className="guide v" aria-hidden="true" />}
              {guides.h && <span className="guide h" aria-hidden="true" />}
              {placed.length === 0 && (
                <div className="canvas-empty">
                  <PixelHeart size={36} />
                  <p>Tap pieces below to start a look.</p>
                </div>
              )}
              {placed.map(({ p, index, item }) => (
                <button
                  type="button"
                  key={`${p.itemId}-${index}`}
                  className={`piece ${sel?.kind === 'item' && sel.index === index ? 'selected' : ''}`}
                  style={{
                    left: `${p.x * 100}%`,
                    top: `${p.y * 100}%`,
                    transform: `translate(-50%,-50%) rotate(${p.rotation}deg) scale(${p.scale})`,
                    zIndex: index + 1,
                  }}
                  aria-label={`${item?.name ?? 'Removed piece'}, layer ${index + 1} of ${placed.length}`}
                  aria-pressed={sel?.kind === 'item' && sel.index === index}
                  onPointerDown={(e) => onPointerDown(e, { kind: 'item', index })}
                  onPointerMove={(e) => onPointerMove(e, { kind: 'item', index })}
                  onPointerUp={onPointerUp}
                  onPointerCancel={onPointerUp}
                  onFocus={() => setSel({ kind: 'item', index })}
                >
                  {item ? <ItemArt item={item} /> : <Icon name="hanger" size={40} />}
                </button>
              ))}
              {showDecor &&
                outfit.stickers.map((s) => (
                  <button
                    type="button"
                    key={s.id}
                    className={`sticker ${sel?.kind === 'sticker' && sel.id === s.id ? 'selected' : ''}`}
                    style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, transform: `translate(-50%,-50%) rotate(${s.rotation}deg) scale(${s.scale})`, zIndex: 100 }}
                    aria-label={`${STICKER_KINDS.find((k) => k.kind === s.kind)?.label} sticker${s.text ? `: ${s.text}` : ''}`}
                    aria-pressed={sel?.kind === 'sticker' && sel.id === s.id}
                    onPointerDown={(e) => onPointerDown(e, { kind: 'sticker', id: s.id })}
                    onPointerMove={(e) => onPointerMove(e, { kind: 'sticker', id: s.id })}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onFocus={() => setSel({ kind: 'sticker', id: s.id })}
                  >
                    <StickerArt sticker={s} />
                  </button>
                ))}
            </div>
            <p className="preview-note">
              <Icon name="info" size={14} /> Styling visualisation from your photos — not a realistic try-on or fit guarantee.
            </p>
            {(unavailable.length > 0 || missing > 0) && (
              <p className="note-warn" role="status">
                <Icon name="warning" size={14} />
                {unavailable.length > 0 && ` ${unavailable.map((i) => `${i.name} (${i.archivedAt ? 'archived' : AVAILABILITY_LABELS[i.availability].toLowerCase()})`).join(', ')}.`}
                {missing > 0 && ` ${missing} piece${missing === 1 ? ' was' : 's were'} deleted from your closet.`} You can still keep them in this look.
              </p>
            )}
          </div>

          <div className="studio-side">
            {sel && selPos ? (
              <div className="sel-panel" role="group" aria-label={`Adjust ${selName}`}>
                <p className="sel-name">
                  <strong>{selName}</strong>
                </p>
                <div className="sel-grid">
                  <div className="dpad" role="group" aria-label="Move">
                    <span />
                    <button type="button" className="icon-btn" aria-label="Move up" onClick={() => patchSel({ y: selPos.y - 0.03 })}>
                      <Icon name="up" />
                    </button>
                    <span />
                    <button type="button" className="icon-btn" aria-label="Move left" onClick={() => patchSel({ x: selPos.x - 0.03 })}>
                      <Icon name="left" />
                    </button>
                    <span className="dpad-center" aria-hidden="true" />
                    <button type="button" className="icon-btn" aria-label="Move right" onClick={() => patchSel({ x: selPos.x + 0.03 })}>
                      <Icon name="right" />
                    </button>
                    <span />
                    <button type="button" className="icon-btn" aria-label="Move down" onClick={() => patchSel({ y: selPos.y + 0.03 })}>
                      <Icon name="down" />
                    </button>
                    <span />
                  </div>
                  <div className="sel-actions">
                    <Button size="sm" icon="minus" onClick={() => patchSel({ scale: Math.max(0.3, selPos.scale - 0.1) })} aria-label="Smaller">
                      Smaller
                    </Button>
                    <Button size="sm" icon="plus" onClick={() => patchSel({ scale: selPos.scale + 0.1 })} aria-label="Bigger">
                      Bigger
                    </Button>
                    <Button size="sm" icon="rotate" onClick={() => patchSel({ rotation: selPos.rotation + 15 })}>
                      Rotate
                    </Button>
                    {sel.kind === 'item' && (
                      <>
                        <Button size="sm" icon="up" onClick={() => layer(1)} disabled={sel.index >= outfit.items.length - 1}>
                          Forward
                        </Button>
                        <Button size="sm" icon="down" onClick={() => layer(-1)} disabled={sel.index <= 0}>
                          Back
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="danger" icon="trash" onClick={removeSel}>
                      Remove
                    </Button>
                  </div>
                </div>
                {selSticker?.kind === 'text' && (
                  <Field label="Label text" htmlFor="st-text">
                    <input
                      id="st-text"
                      className="input"
                      maxLength={40}
                      value={selSticker.text ?? ''}
                      onChange={(e) => setHist((h) => replace(h, patchSticker(h.present, selSticker.id, { text: e.target.value })))}
                      onBlur={() => setHist((h) => push({ ...h, present: h.past[h.past.length - 1] ?? h.present }, h.present))}
                    />
                  </Field>
                )}
                <p className="hint">Tip: drag on the canvas, or use arrow keys, + / − and [ / ].</p>
              </div>
            ) : (
              <p className="hint sel-placeholder">Select a piece on the canvas or in the tray to move, resize, rotate or remove it.</p>
            )}

            {outfit.mode === 'collage' && (
              <div className="sticker-palette">
                <div className="row between">
                  <h2 className="section-title">Stickers</h2>
                  <label className="toggle small">
                    <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />
                    <span>Clean mode</span>
                  </label>
                </div>
                {!clean && (
                  <div className="chip-row wrap">
                    {STICKER_KINDS.map((k) => (
                      <button key={k.kind} type="button" className="sticker-btn" onClick={() => addSticker(k.kind)} aria-label={`Add ${k.label} sticker`} title={`${k.label} sticker`}>
                        <StickerArt sticker={{ kind: k.kind, text: 'Aa', color: 'var(--primary)' }} />
                      </button>
                    ))}
                  </div>
                )}
                {outfit.stickers.length > 0 && (
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => commit({ ...outfit, stickers: [] })}>
                    Remove all stickers
                  </Button>
                )}
              </div>
            )}

            <div className="tray">
              <h2 className="section-title">In this look ({outfit.items.length})</h2>
              {outfit.items.length === 0 ? (
                <p className="hint">No pieces yet.</p>
              ) : (
                <ol className="tray-list" reversed>
                  {[...placed].reverse().map(({ index, item }) => (
                    <li key={index} className={sel?.kind === 'item' && sel.index === index ? 'on' : ''}>
                      <button type="button" className="tray-item" onClick={() => setSel({ kind: 'item', index })} aria-pressed={sel?.kind === 'item' && sel.index === index}>
                        <span className="tray-thumb">{item ? <ItemArt item={item} /> : <Icon name="hanger" />}</span>
                        <span>{item?.name ?? 'Removed piece'}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove ${item?.name ?? 'piece'} from look`}
                        onClick={() => {
                          commit(removePlacement(outfit, index));
                          setSel(null);
                        }}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>

        <section className="picker" aria-labelledby="picker-title">
          <div className="row between wrap">
            <h2 className="section-title" id="picker-title">
              Add from your closet
            </h2>
            <div className="search small">
              <Icon name="search" size={16} />
              <label htmlFor="picker-q" className="sr-only">
                Search pieces
              </label>
              <input id="picker-q" type="search" placeholder="Search pieces" value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} />
            </div>
          </div>
          <div className="chip-row scroll" role="group" aria-label="Filter pieces by category">
            <Chip selected={pickerCat === 'all'} onClick={() => setPickerCat('all')}>
              All
            </Chip>
            {CATEGORIES.filter((c) => items.some((i) => i.category === c.id && !i.archivedAt)).map((c) => (
              <Chip key={c.id} selected={pickerCat === c.id} onClick={() => setPickerCat(c.id)}>
                {c.label}
              </Chip>
            ))}
          </div>
          {items.filter((i) => !i.archivedAt).length === 0 ? (
            <div className="row wrap">
              <p className="hint">Your closet is empty.</p>
              <Button size="sm" icon="plus" onClick={() => navigate('/item/new')}>
                Add an item
              </Button>
              <Button size="sm" icon="sparkle" onClick={() => dispatch({ type: 'demo/add' })}>
                Try demo pieces
              </Button>
            </div>
          ) : pickerItems.length === 0 ? (
            <p className="hint">Nothing in this rack yet. Try a different search.</p>
          ) : (
            <ul className="picker-grid">
              {pickerItems.map((i) => {
                const count = outfit.items.filter((p) => p.itemId === i.id).length;
                return (
                  <li key={i.id}>
                    <button
                      type="button"
                      className={`picker-item ${count ? 'in' : ''}`}
                      onClick={() => addItem(i.id)}
                      aria-label={`Add ${i.name}${count ? `, already in look ${count === 1 ? 'once' : `${count} times`}` : ''}${i.availability !== 'available' ? `, ${AVAILABILITY_LABELS[i.availability]}` : ''}`}
                    >
                      <span className="picker-art">
                        <ItemArt item={i} />
                      </span>
                      <span className="picker-name">{i.name}</span>
                      {count > 0 && (
                        <span className="picker-count" aria-hidden="true">
                          <Icon name="check" size={12} />
                          {count > 1 ? count : ''}
                        </span>
                      )}
                      {i.availability !== 'available' && (
                        <span className="picker-flag" aria-hidden="true">
                          {AVAILABILITY_LABELS[i.availability]}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </Window>

      <DetailsDialog
        open={detailsOpen}
        outfit={outfit}
        isSaved={isSaved}
        onClose={() => setDetailsOpen(false)}
        onApply={(o, andSave) => {
          commit(o);
          setDetailsOpen(false);
          if (andSave) {
            dispatch({ type: 'outfit/upsert', outfit: o });
            dispatch({ type: 'draft', draft: undefined });
            setSavedOpen(true);
          }
        }}
        onDuplicate={duplicate}
      />

      <Dialog
        open={savedOpen}
        onClose={() => setSavedOpen(false)}
        title="Look saved!"
        icon="heart"
        footer={
          <>
            <Button onClick={() => navigate('/outfits')}>View saved looks</Button>
            <Button
              variant="primary"
              onClick={() => {
                setSavedOpen(false);
                if (!route.id) navigate(`/studio/${outfit.id}`);
              }}
            >
              Keep styling
            </Button>
          </>
        }
      >
        <div className="saved-dialog">
          <PixelHeart size={56} className="pop" />
          <p>Your outfit is tucked away safely.</p>
          <Button
            size="sm"
            icon="calendar"
            onClick={() => {
              setSavedOpen(false);
              navigate(`/calendar?outfit=${outfit.id}`);
            }}
          >
            Plan it on the calendar
          </Button>
        </div>
      </Dialog>
    </main>
  );
}

function patchSticker(o: Outfit, id: string, patch: Partial<Sticker>): Outfit {
  return {
    ...o,
    stickers: o.stickers.map((s) =>
      s.id === id
        ? { ...s, ...patch, x: clamp(patch.x ?? s.x, 0, 1), y: clamp(patch.y ?? s.y, 0, 1), scale: clamp(patch.scale ?? s.scale, 0.3, 3) }
        : s,
    ),
  };
}

function DetailsDialog({
  open,
  outfit,
  isSaved,
  onClose,
  onApply,
  onDuplicate,
}: {
  open: boolean;
  outfit: Outfit;
  isSaved: boolean;
  onClose: () => void;
  onApply: (o: Outfit, andSave: boolean) => void;
  onDuplicate: () => void;
}) {
  const [o, setO] = useState(outfit);
  const [tag, setTag] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (open) {
      setO({ ...outfit, name: outfit.name === 'Untitled look' && !isSaved ? '' : outfit.name });
      setErr('');
    }
  }, [open, outfit, isSaved]);
  const apply = (andSave: boolean) => {
    if (!o.name.trim()) return setErr('Give your look a name.');
    onApply({ ...o, name: o.name.trim().slice(0, 60) }, andSave);
  };
  const addTag = () => {
    const t = tag.trim().slice(0, 24);
    if (t && !o.tags.includes(t)) setO({ ...o, tags: [...o.tags, t] });
    setTag('');
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Look details"
      icon="edit"
      footer={
        <>
          {isSaved && (
            <Button variant="ghost" icon="copy" onClick={onDuplicate}>
              Duplicate
            </Button>
          )}
          <Button onClick={() => apply(false)}>Apply</Button>
          {!isSaved && (
            <Button variant="primary" icon="save" onClick={() => apply(true)}>
              Save look
            </Button>
          )}
        </>
      }
    >
      <Field label="Name" htmlFor="o-name">
        <input
          id="o-name"
          className="input"
          value={o.name}
          maxLength={60}
          autoFocus
          placeholder="e.g. Rainy Monday"
          aria-invalid={Boolean(err)}
          onChange={(e) => setO({ ...o, name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && apply(!isSaved)}
        />
        {err && <p className="error">{err}</p>}
      </Field>
      <div className="two-col">
        <Field label="Occasion" htmlFor="o-occ">
          <select id="o-occ" className="select" value={o.occasion ?? ''} onChange={(e) => setO({ ...o, occasion: (e.target.value || undefined) as Outfit['occasion'] })}>
            <option value="">—</option>
            {OCCASIONS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Season" htmlFor="o-sea">
          <select id="o-sea" className="select" value={o.season ?? ''} onChange={(e) => setO({ ...o, season: (e.target.value || undefined) as Outfit['season'] })}>
            <option value="">—</option>
            {SEASONS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Tags" htmlFor="o-tag">
        <div className="row">
          <input
            id="o-tag"
            className="input"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag();
              }
            }}
          />
          <Button icon="plus" onClick={addTag} aria-label="Add tag" />
        </div>
        <div className="chip-row wrap">
          {o.tags.map((t) => (
            <button key={t} type="button" className="tag removable" onClick={() => setO({ ...o, tags: o.tags.filter((x) => x !== t) })} aria-label={`Remove tag ${t}`}>
              {t} <Icon name="close" size={12} />
            </button>
          ))}
        </div>
      </Field>
      <Field label="Notes" htmlFor="o-notes">
        <textarea id="o-notes" className="input" rows={2} maxLength={500} value={o.notes ?? ''} onChange={(e) => setO({ ...o, notes: e.target.value })} />
      </Field>
      <label className="toggle">
        <input type="checkbox" checked={o.isFavorite} onChange={(e) => setO({ ...o, isFavorite: e.target.checked })} />
        <span>Favourite</span>
      </label>
      <p className="hint">Any combination is welcome — there’s no required top + bottom.</p>
    </Dialog>
  );
}

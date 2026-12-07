// M6: the island pictures read from the lab PDF, shown with the grid the
// engine found, what it read, and the cells it is unsure of. Any cell can be
// corrected; a correction is a taught example and every picture is read
// again with it.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type MouseEvent as ReactMouse } from "react";
import { Eraser, GraduationCap, Image as ImageIcon, Loader2, X } from "lucide-react";
import { activeAssignment, useStore } from "../state/store";
import type { Dir, Example, Figure, PicClass } from "../lib/api";

const SIZE = 24;
const OPTIONS: { cls: PicClass; label: string; key: string }[] = [
  { cls: "clear", label: "Grass", key: "1" },
  { cls: "net", label: "Net", key: "2" },
  { cls: "water", label: "Water", key: "3" },
  { cls: "flower", label: "Flower", key: "4" },
  { cls: "jeroo_N", label: "Jeroo ↑ north", key: "5" },
  { cls: "jeroo_E", label: "Jeroo → east", key: "6" },
  { cls: "jeroo_S", label: "Jeroo ↓ south", key: "7" },
  { cls: "jeroo_W", label: "Jeroo ← west", key: "8" },
];
const CELL_WORD: Record<string, string> = { ".": "grass", N: "net", W: "water", F: "flower", "?": "outside the picture" };
const DIR_WORD: Record<Dir, string> = { NORTH: "north", EAST: "east", SOUTH: "south", WEST: "west" };
const ARROW: Record<Dir, string> = { NORTH: "↑", EAST: "→", SOUTH: "↓", WEST: "←" };
const ROLE_WORD = { start: "Starting island", end: "Ending island", unknown: "Island picture" };

type Cursor = { r: number; c: number };
const figKey = (f: Figure) => `${f.page}:${f.index}`;

/** Width and height from a base64 PNG's header. */
function pngSize(b64: string): [number, number] | null {
  try {
    const bin = atob(b64.slice(0, 44));
    const n = (i: number) => ((bin.charCodeAt(i) << 24) | (bin.charCodeAt(i + 1) << 16) | (bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3)) >>> 0;
    return [n(16), n(20)];
  } catch {
    return null;
  }
}

/** What the engine read at map cell (r, c), in words. */
export function cellText(f: Figure, r: number, c: number): string {
  const j = f.jeroos.find((x) => x.row === r && x.col === c);
  const what = j ? `Jeroo facing ${DIR_WORD[j.dir]}` : CELL_WORD[f.rows[r]?.[c] ?? "?"] ?? "unknown";
  const conf = f.confidence[r]?.[c];
  const sure = conf == null ? "" : `, ${Math.round(conf * 100)}% sure`;
  const unsure = f.uncertain.some(([a, b]) => a === r && b === c) ? ", please check" : "";
  return `Row ${r}, column ${c}: ${what}${sure}${unsure}`;
}

export default function PicturesSheet() {
  const open = useStore((s) => s.picturesOpen);
  const setOpen = useStore((s) => s.setPicturesOpen);
  const a = useStore((s) => activeAssignment(s));
  const pictures = useStore((s) => s.pictures);
  const busy = useStore((s) => s.picturesBusy);
  const error = useStore((s) => s.picturesError);
  const teach = useStore((s) => s.teachPicture);
  const forget = useStore((s) => s.forgetTeaching);
  const [teachMode, setTeachMode] = useState(false);
  const [brush, setBrush] = useState<PicClass>("clear");
  const [readout, setReadout] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement as HTMLElement;
    const t = window.setTimeout(() => dialog.current?.querySelector<HTMLElement>("button")?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setOpen(false);
      if (e.key === "Tab" && dialog.current) {
        const f = [...dialog.current.querySelectorAll<HTMLElement>("button, input, [tabindex='0']")].filter((x) => !x.hasAttribute("disabled"));
        if (!f.length) return;
        const [first, last] = [f[0], f[f.length - 1]];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      back.current?.focus?.();
    };
  }, [open, setOpen]);

  const pairs = useMemo(() => pairUp(pictures ?? []), [pictures]);
  if (!open) return null;

  const taught = a?.examples ?? [];
  const unsure = (pictures ?? []).reduce((n, f) => n + f.uncertain.length, 0);
  const correct = (f: Figure, at: Cursor, cls: PicClass) => {
    const ex: Example = { page: f.page, index: f.index, r: at.r + f.align.dr, c: at.c + f.align.dc, cls };
    const label = OPTIONS.find((o) => o.cls === cls)?.label ?? cls;
    setReadout(`Taught row ${at.r}, column ${at.c} as ${label}. Reading the pictures again.`);
    void teach(ex);
  };

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div ref={dialog} className="sheet glass pictures-sheet" role="dialog" aria-modal="true" aria-labelledby="pictures-title">
        <header className="flex flex-wrap items-center gap-3">
          <h2 id="pictures-title" className="text-lg font-semibold">
            Island pictures{a ? ` · ${a.name}` : ""}
          </h2>
          {busy && (
            <span className="flex items-center gap-1.5 text-sm text-[var(--text-dim)]" role="status">
              <Loader2 size={14} className="spin" aria-hidden /> Reading…
            </span>
          )}
          <span className="ml-auto flex items-center gap-2">
            <button type="button" className="chip" aria-pressed={teachMode} onClick={() => setTeachMode(!teachMode)} title="Click cells to paint the chosen tile">
              <GraduationCap size={14} aria-hidden /> Teach
            </button>
            {taught.length > 0 && (
              <button type="button" className="chip" onClick={() => (setReadout("Forgot every taught cell."), void forget())}>
                <Eraser size={14} aria-hidden /> Forget {taught.length} taught cell{taught.length === 1 ? "" : "s"}
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close pictures" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </span>
        </header>

        {teachMode && (
          <div className="pic-brushes" role="radiogroup" aria-label="Tile to paint">
            {OPTIONS.map((o) => (
              <button key={o.cls} type="button" role="radio" aria-checked={brush === o.cls} className="chip" onClick={() => setBrush(o.cls)}>
                <kbd>{o.key}</kbd> {o.label}
              </button>
            ))}
          </div>
        )}

        {!a?.pdf && <p>This assignment has no PDF, so there are no pictures to read.</p>}
        {error && (
          <p className="banner banner-bad" role="alert">
            {error}
          </p>
        )}
        {a?.figures_note && <p className="note">{a.figures_note}</p>}
        {a?.pdf && pictures && pictures.length === 0 && !busy && <p>No island pictures were found in {a.pdf.name}.</p>}
        {pictures && pictures.length > 0 && (
          <p className="text-sm text-[var(--text-dim)]">
            {unsure
              ? `${unsure} cell${unsure === 1 ? "" : "s"} glow amber: check them, and click any cell that was read wrong.`
              : "Every cell was read with confidence. Click any cell that was read wrong."}{" "}
            Arrow keys move around a picture; Enter corrects a cell; 1–8 set it directly.
          </p>
        )}

        <div className="pic-pairs">
          {pairs.map((pair) => (
            <section key={pair.map((f) => figKey(f)).join("+")} className="pic-pair" aria-label={`Page ${pair[0].page}${pair[0].map ? `, map ${pair[0].map}` : ""}`}>
              {pair.map((f) => (
                <FigureCard
                  key={figKey(f)}
                  f={f}
                  taught={taught.filter((e) => e.page === f.page && e.index === f.index)}
                  teachMode={teachMode}
                  brush={brush}
                  onCorrect={(at, cls) => correct(f, at, cls)}
                  onReadout={setReadout}
                />
              ))}
            </section>
          ))}
        </div>
        <div className="sr-only" aria-live="polite" role="status" data-testid="pic-readout">
          {readout}
        </div>
      </div>
    </div>
  );
}

function pairUp(figs: Figure[]): Figure[][] {
  const sorted = [...figs].sort((x, y) => x.page - y.page || x.index - y.index);
  const out: Figure[][] = [];
  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i];
    const n = sorted[i + 1];
    if (f.role === "start" && n && n.role === "end" && n.page === f.page) {
      out.push([f, n]);
      i++;
    } else out.push([f]);
  }
  return out;
}

function FigureCard({
  f,
  taught,
  teachMode,
  brush,
  onCorrect,
  onReadout,
}: {
  f: Figure;
  taught: Example[];
  teachMode: boolean;
  brush: PicClass;
  onCorrect: (at: Cursor, cls: PicClass) => void;
  onReadout: (s: string) => void;
}) {
  const [cur, setCur] = useState<Cursor | null>(null);
  const [menu, setMenu] = useState<Cursor | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const size = f.image ? pngSize(f.image) : null;
  const { pitch, ox, oy } = f.lattice;
  const { dr, dc } = f.align;
  const W = size?.[0] ?? ox * 2 + pitch * f.lattice.cols;
  const H = size?.[1] ?? oy * 2 + pitch * f.lattice.rows;
  const unsure = new Set(f.uncertain.map(([r, c]) => `${r},${c}`));
  const taughtCells = new Set(taught.map((e) => `${e.r - dr},${e.c - dc}`));
  const title = `${ROLE_WORD[f.role]}, page ${f.page}`;

  const move = (at: Cursor) => {
    setCur(at);
    onReadout(cellText(f, at.r, at.c));
  };
  const openMenu = (at: Cursor) => {
    move(at);
    setMenu(at);
    window.setTimeout(() => menuRef.current?.querySelector<HTMLElement>("button")?.focus(), 0);
  };
  const closeMenu = () => {
    setMenu(null);
    grid.current?.focus();
  };
  const pick = (at: Cursor, cls: PicClass) => {
    setMenu(null);
    onCorrect(at, cls);
    grid.current?.focus();
  };

  const cellAt = (e: ReactMouse<SVGSVGElement>, w: number, h: number, x0: number, y0: number, step: number, offR: number, offC: number): Cursor | null => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * w;
    const y = ((e.clientY - box.top) / box.height) * h;
    const r = Math.floor((y - y0) / step) - offR;
    const c = Math.floor((x - x0) / step) - offC;
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE ? { r, c } : null;
  };
  const click = (at: Cursor | null) => {
    if (!at) return;
    grid.current?.focus();
    if (teachMode) {
      move(at);
      onCorrect(at, brush);
    } else openMenu(at);
  };

  const onKey = (e: ReactKey<HTMLDivElement>) => {
    const at = cur ?? { r: 0, c: 0 };
    const d: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (d[e.key]) {
      e.preventDefault();
      const step = e.shiftKey ? 4 : 1;
      move({ r: clamp(at.r + d[e.key][0] * step), c: clamp(at.c + d[e.key][1] * step) });
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      move(e.key === "Home" ? { r: at.r, c: 0 } : { r: at.r, c: SIZE - 1 });
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu(at);
    } else if (e.key === "u" || e.key === "U") {
      // Next uncertain cell.
      const list = f.uncertain;
      if (!list.length) return onReadout("No cells to check in this picture.");
      const i = list.findIndex(([r, c]) => r * SIZE + c > at.r * SIZE + at.c);
      const [r, c] = list[i < 0 ? 0 : i];
      e.preventDefault();
      move({ r, c });
    } else {
      const o = OPTIONS.find((x) => x.key === e.key);
      if (o && cur) {
        e.preventDefault();
        move(cur);
        onCorrect(cur, o.cls);
      }
    }
  };

  const ring = (r: number, c: number, x0: number, y0: number, step: number, offR: number, offC: number, cls: string) => (
    <rect key={`${cls}${r},${c}`} className={cls} x={x0 + (c + offC) * step} y={y0 + (r + offR) * step} width={step} height={step} />
  );

  const marks = (x0: number, y0: number, step: number, offR: number, offC: number) => (
    <>
      {[...taughtCells].map((k) => {
        const [r, c] = k.split(",").map(Number);
        return ring(r, c, x0, y0, step, offR, offC, "pic-taught");
      })}
      {[...unsure].map((k) => {
        const [r, c] = k.split(",").map(Number);
        return ring(r, c, x0, y0, step, offR, offC, "pic-unsure");
      })}
      {cur && ring(cur.r, cur.c, x0, y0, step, offR, offC, "pic-cursor")}
    </>
  );

  return (
    <article className="pic-card" data-role={f.role}>
      <header className="pic-head">
        <ImageIcon size={14} aria-hidden />
        <span className="font-semibold">{ROLE_WORD[f.role]}</span>
        <span className="text-xs text-[var(--text-dim)]">p{f.page}</span>
        {f.map && <span className="tag">{f.map}</span>}
        <span className="rule-badge" title={f.calibrated ? "Tile looks learned from the matching map" : "Read with built-in color rules"}>
          {f.calibrated ? "learned from map" : "color rules"}
        </span>
        {f.uncertain.length > 0 && <span className="rule-badge rule-badge-low">{f.uncertain.length} to check</span>}
      </header>
      <div
        ref={grid}
        className="pic-grid"
        tabIndex={0}
        role="application"
        aria-roledescription="island picture"
        aria-label={`${title}. ${f.uncertain.length} cells to check. Arrow keys move, Enter corrects, U jumps to the next cell to check.`}
        onKeyDown={onKey}
        onFocus={() => !cur && move({ r: f.uncertain[0]?.[0] ?? 0, c: f.uncertain[0]?.[1] ?? 0 })}
      >
        <div className="pic-view">
          {f.image ? <img src={`data:image/png;base64,${f.image}`} alt={`${title} as printed in the PDF`} draggable={false} /> : <div className="pic-noimg" style={{ aspectRatio: `${W} / ${H}` }} />}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden onClick={(e) => click(cellAt(e, W, H, ox, oy, pitch, -dr, -dc))}>
            <g className="pic-lattice">
              {Array.from({ length: SIZE + 1 }, (_, i) => (
                <g key={i}>
                  <line x1={ox + dc * pitch} x2={ox + (dc + SIZE) * pitch} y1={oy + (dr + i) * pitch} y2={oy + (dr + i) * pitch} />
                  <line y1={oy + dr * pitch} y2={oy + (dr + SIZE) * pitch} x1={ox + (dc + i) * pitch} x2={ox + (dc + i) * pitch} />
                </g>
              ))}
            </g>
            {marks(ox, oy, pitch, dr, dc)}
          </svg>
        </div>
        <ReadBack f={f} onClick={(e) => click(cellAt(e, SIZE, SIZE, 0, 0, 1, 0, 0))}>
          {marks(0, 0, 1, 0, 0)}
        </ReadBack>
        {menu && (
          <div
            ref={menuRef}
            className="pic-menu glass"
            role="menu"
            aria-label={`Correct row ${menu.r}, column ${menu.c}`}
            onKeyDown={(e) => {
              e.stopPropagation();
              const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
              const i = items.indexOf(document.activeElement as HTMLElement);
              if (e.key === "Escape") (e.preventDefault(), closeMenu());
              else if (e.key === "ArrowDown") (e.preventDefault(), items[(i + 1) % items.length]?.focus());
              else if (e.key === "ArrowUp") (e.preventDefault(), items[(i - 1 + items.length) % items.length]?.focus());
              else {
                const o = OPTIONS.find((x) => x.key === e.key);
                if (o) (e.preventDefault(), pick(menu, o.cls));
              }
            }}
          >
            <p className="px-2 pb-1 text-xs text-[var(--text-dim)]">{cellText(f, menu.r, menu.c)}</p>
            {OPTIONS.map((o) => (
              <button key={o.cls} type="button" role="menuitem" onClick={() => pick(menu, o.cls)}>
                <kbd>{o.key}</kbd> {o.label}
              </button>
            ))}
            <button type="button" role="menuitem" className="text-[var(--text-dim)]" onClick={closeMenu}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

const clamp = (v: number) => Math.max(0, Math.min(SIZE - 1, v));

/** What the engine read, drawn as a small island. */
function ReadBack({ f, onClick, children }: { f: Figure; onClick: (e: ReactMouse<SVGSVGElement>) => void; children: React.ReactNode }) {
  return (
    <svg className="pic-readback" viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={`What was read from the ${ROLE_WORD[f.role].toLowerCase()}`} onClick={onClick}>
      {f.rows.map((row, r) =>
        [...row].map((ch, c) => (
          <rect key={`${r},${c}`} x={c} y={r} width={1} height={1} className={`rb-${{ ".": "clear", N: "net", W: "water", F: "flower", "?": "none" }[ch] ?? "none"}`} />
        )),
      )}
      {f.rows.map((row, r) =>
        [...row].map((ch, c) => (ch === "F" ? <circle key={`f${r},${c}`} cx={c + 0.5} cy={r + 0.5} r={0.28} className="rb-petal" /> : null)),
      )}
      {f.jeroos.map((j) => (
        <text key={`j${j.row},${j.col}`} x={j.col + 0.5} y={j.row + 0.78} className="rb-jeroo" textAnchor="middle">
          {ARROW[j.dir]}
        </text>
      ))}
      {children}
    </svg>
  );
}

import { useEffect, useRef, useState } from "react";
import { useStore } from "../state/store";
import { IslandRenderer } from "../sim/render";
import { CELL, islandFromRows, SIZE } from "../sim/model";

const CELL_NAME = ["clear", "net", "water", "flower"];

export default function IslandCanvas() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rend = useRef<IslandRenderer | null>(null);
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const mapRows = useStore((s) => s.mapRows);
  const timeline = useStore((s) => s.timeline);
  const pos = useStore((s) => s.pos);

  useEffect(() => {
    const r = new IslandRenderer(canvas.current!);
    rend.current = r;
    const ro = new ResizeObserver(([e]) => r.resize(e.contentRect.width, e.contentRect.height));
    ro.observe(wrap.current!);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => r.refreshPalette();
    mq.addEventListener("change", onTheme);
    const push = () => {
      const s = useStore.getState();
      r.setView({ pos: s.pos, anim: s.anim, motion: s.motion, ghosts: s.ghosts });
    };
    push();
    const unsub = useStore.subscribe((s, p) => {
      if (s.pos !== p.pos || s.anim !== p.anim || s.motion !== p.motion || s.ghosts !== p.ghosts) push();
    });
    void document.fonts?.ready.then(onTheme);
    return () => {
      unsub();
      ro.disconnect();
      mq.removeEventListener("change", onTheme);
      r.destroy();
    };
  }, []);

  useEffect(() => rend.current?.setIsland(islandFromRows(mapRows)), [mapRows]);
  useEffect(() => rend.current?.setTimeline(timeline), [timeline]);

  // Text description for screen readers.
  const world = timeline ? timeline.worldAt(pos) : null;
  const cells = world?.cells ?? islandFromRows(mapRows);
  const flowers = cells.reduce((n, c) => n + (c === CELL.flower ? 1 : 0), 0);
  const nets = cells.reduce((n, c) => n + (c === CELL.net ? 1 : 0), 0);
  const jeroos = (world?.jeroos ?? []).filter(Boolean).map((j) => `${j.name} at row ${j.row}, column ${j.col} facing ${j.dir}`);
  const label = `Island, ${SIZE} by ${SIZE}. ${flowers} flowers, ${nets} nets. ${jeroos.length ? jeroos.join("; ") + "." : "No Jeroos yet."}`;

  const hoverText = (() => {
    if (!hover) return null;
    const k = hover.r * SIZE + hover.c;
    const j = world?.jeroos.find((x) => x && x.row === hover.r && x.col === hover.c);
    return `row ${hover.r}, column ${hover.c} · ${CELL_NAME[cells[k]]}${j ? ` · ${j.name} (${j.flowers} flowers)` : ""}`;
  })();

  return (
    <div ref={wrap} className="relative flex h-full w-full items-center justify-center">
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className="island-canvas"
        onMouseMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          const cell = rend.current?.cellAt(e.clientX - b.left, e.clientY - b.top);
          setHover(cell ? { r: cell[0], c: cell[1], x: e.clientX - b.left, y: e.clientY - b.top } : null);
        }}
        onMouseLeave={() => setHover(null)}
      />
      {hover && hoverText && (
        <div className="cell-tip" aria-hidden>
          {hoverText}
        </div>
      )}
    </div>
  );
}

import { useRef } from "react";
import { FileCode2, Map as MapIcon, Play, Loader2 } from "lucide-react";
import { useStore } from "../state/store";
import type { MotionLevel } from "../motion/tokens";

export default function TitleBar() {
  const s = useStore();
  const jsc = useRef<HTMLInputElement>(null);
  const jev = useRef<HTMLInputElement>(null);
  const stale = s.timeline && s.ranSource !== s.source;

  const open = (input: HTMLInputElement | null, then: (text: string, name: string) => void) => {
    const f = input?.files?.[0];
    if (f) void f.text().then((txt) => then(txt, f.name));
    if (input) input.value = "";
  };

  return (
    <header className="titlebar">
      <div className="flex items-center gap-2">
        <span className="logo" aria-hidden />
        <h1 className="text-base font-semibold tracking-tight">Jeroo Studio</h1>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <button type="button" className="chip" onClick={() => jsc.current?.click()} title="Open a .jsc program">
          <FileCode2 size={15} aria-hidden /> <span className="truncate">{s.sourceName}</span>
        </button>
        <button type="button" className="chip" onClick={() => jev.current?.click()} title="Open a .jev island">
          <MapIcon size={15} aria-hidden /> <span className="truncate">{s.mapName}</span>
        </button>
        <input ref={jsc} type="file" accept=".jsc,.txt,.py" hidden onChange={() => open(jsc.current, s.loadSource)} aria-label="Open program file" />
        <input ref={jev} type="file" accept=".jev,.txt" hidden onChange={() => open(jev.current, (t, n) => void s.loadMap(t, n))} aria-label="Open island file" />
        {s.mapError && <span className="text-[var(--bad)]">{s.mapError}</span>}
      </div>
      <div className="flex items-center gap-2">
        <label className="text-sm text-[var(--text-dim)]">
          <span className="sr-only">Motion</span>
          <select
            className="select"
            aria-label="Motion"
            value={s.motionFromSystem ? "system" : s.motion}
            onChange={(e) => s.setMotion(e.target.value as MotionLevel | "system")}
          >
            <option value="system">Motion: system ({s.motionFromSystem ? s.motion : "auto"})</option>
            <option value="full">Motion: full</option>
            <option value="reduced">Motion: reduced</option>
            <option value="off">Motion: off</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-dim)]">
          <input type="checkbox" checked={s.ghosts} onChange={(e) => s.setGhosts(e.target.checked)} /> End ghosts
        </label>
        <button type="button" className="run-btn" onClick={() => void s.run()} disabled={s.running} title="Run (Ctrl+Enter)">
          {s.running ? <Loader2 size={16} className="spin" aria-hidden /> : <Play size={16} aria-hidden />}
          {stale ? "Run again" : "Run"}
        </button>
      </div>
    </header>
  );
}

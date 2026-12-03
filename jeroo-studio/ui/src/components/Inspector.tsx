import { CircleCheck, CircleX, Flower2, Hourglass, TriangleAlert } from "lucide-react";
import { useStore } from "../state/store";
import { CRASH_TEXT, WARN_TEXT, type Outcome } from "../lib/api";
import { describe } from "../sim/model";

const ARROW = { NORTH: "↑", EAST: "→", SOUTH: "↓", WEST: "←" } as const;

export default function Inspector() {
  const t = useStore((s) => s.timeline);
  const pos = useStore((s) => s.pos);
  const runError = useStore((s) => s.runError);
  const parse = useStore((s) => s.parse);
  const seek = useStore((s) => s.seek);
  const pause = useStore((s) => s.pause);
  const world = t?.worldAt(pos);
  const names = world?.jeroos.map((j) => j?.name ?? "") ?? [];
  const current = t && pos > 0 ? t.steps[pos - 1] : null;
  const warnings = t ? t.steps.map((s, i) => ({ s, i })).filter((x) => x.s.type === "warn") : [];

  return (
    <aside className="glass inspector" aria-label="Run details">
      {t ? <OutcomeBanner outcome={t.outcome} names={names} atEnd={pos >= t.length} /> : <Idle error={runError ? (runError.line ? `Line ${runError.line}: ${runError.message}` : runError.message) : null} />}
      {t?.note && <p className="note">{t.note}</p>}

      {world && world.jeroos.length > 0 && (
        <ul className="jeroo-cards" aria-label="Jeroos">
          {world.jeroos.map((j, id) =>
            j ? (
              <li key={id} className="jeroo-card">
                <span className="jeroo-chip" style={{ background: `var(--jeroo-${(id % 4) + 1})`, color: `var(--jeroo-${(id % 4) + 1}-ink)` }} aria-hidden>
                  {j.name[0]?.toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{j.name}</span>
                  <span className="mono text-xs text-[var(--text-dim)]">
                    ({j.row}, {j.col}) {ARROW[j.dir]} {j.dir}
                  </span>
                </span>
                <span className="ml-auto flex items-center gap-1 mono" aria-label={`${j.flowers} flowers`}>
                  <Flower2 size={14} aria-hidden /> {j.flowers}
                </span>
              </li>
            ) : null,
          )}
        </ul>
      )}

      {current && current.type !== "warn" && (
        <p className="now" aria-hidden>
          <span className="mono text-[var(--text-dim)]">line {current.line}</span> {describe(current, names)}
        </p>
      )}

      {warnings.length > 0 && (
        <details className="warnings" open={warnings.length <= 5}>
          <summary>
            <TriangleAlert size={14} aria-hidden /> {warnings.length} warning{warnings.length === 1 ? "" : "s"}
          </summary>
          <ul>
            {warnings.slice(0, 50).map(({ s, i }) =>
              s.type === "warn" ? (
                <li key={i}>
                  <button type="button" className="link" onClick={() => (pause(), seek(i + 1))}>
                    line {s.line}: {WARN_TEXT[s.kind]} (row {s.at[0]}, column {s.at[1]})
                  </button>
                </li>
              ) : null,
            )}
          </ul>
        </details>
      )}

      {parse?.ok && (
        <p className="stats">
          {parse.methods.length} method{parse.methods.length === 1 ? "" : "s"} · main {parse.main_lines} line{parse.main_lines === 1 ? "" : "s"}
          {t ? ` · ${t.length} steps` : ""}
        </p>
      )}
    </aside>
  );
}

function Idle({ error }: { error: string | null }) {
  if (error)
    return (
      <div className="banner banner-bad" role="status">
        <CircleX size={18} aria-hidden /> <span>{error}</span>
      </div>
    );
  return (
    <div className="banner" role="status">
      <span>
        Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to run.
      </span>
    </div>
  );
}

function OutcomeBanner({ outcome: o, names, atEnd }: { outcome: Outcome; names: string[]; atEnd: boolean }) {
  if (!atEnd)
    return (
      <div className="banner" role="status">
        <span>Playing back…</span>
      </div>
    );
  switch (o.kind) {
    case "finished":
      return (
        <div className="banner banner-ok" role="status">
          <CircleCheck size={18} aria-hidden /> <span>Finished without crashing.</span>
        </div>
      );
    case "crashed":
      return (
        <div className="banner banner-bad" role="status">
          <CircleX size={18} aria-hidden />
          <span>
            Line {o.line}: {names[o.jeroo] ?? "A Jeroo"} {CRASH_TEXT[o.cause]} at row {o.at[0]}, column {o.at[1]}.
          </span>
        </div>
      );
    case "step_limit":
      return (
        <div className="banner banner-warn" role="status">
          <Hourglass size={18} aria-hidden /> <span>Stopped after {o.limit.toLocaleString()} lines. Is there a loop that never ends?</span>
        </div>
      );
    case "error":
      return (
        <div className="banner banner-bad" role="status">
          <CircleX size={18} aria-hidden /> <span>Line {o.line}: {o.message}</span>
        </div>
      );
  }
}

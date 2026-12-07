import { useCallback, useEffect, useState } from "react";
import { CircleCheck, CircleDashed, CircleMinus, CircleX, Loader2, Play, Square, TriangleAlert, X } from "lucide-react";
import { STAGES, sortedAssignments, useStore, type Analysis, type StageId, type StageState } from "../state/store";
import { useDialog } from "./useDialog";

const LABEL: Record<StageId, string> = {
  rules: "Text and rules",
  pictures: "Island pictures",
  goal: "Goal",
  plan: "Plan code",
  verify: "Verify",
};

const STATE_WORD: Record<StageState, string> = {
  waiting: "waiting",
  running: "working",
  done: "done",
  warn: "needs a look",
  fail: "failed",
  skipped: "skipped",
};

function StageIcon({ state }: { state: StageState }) {
  if (state === "running") return <Loader2 size={16} className="spin" aria-hidden />;
  if (state === "done") return <CircleCheck size={16} aria-hidden />;
  if (state === "warn") return <TriangleAlert size={16} aria-hidden />;
  if (state === "fail") return <CircleX size={16} aria-hidden />;
  if (state === "skipped") return <CircleMinus size={16} aria-hidden />;
  return <CircleDashed size={16} aria-hidden />;
}

const overall = (a: Analysis | undefined): StageState => {
  if (!a) return "waiting";
  const s = STAGES.map((id) => a.stages[id].state);
  if (s.includes("running")) return "running";
  if (s.includes("fail")) return "fail";
  if (s.includes("warn")) return "warn";
  if (s.every((x) => x === "waiting")) return "waiting";
  return a.finished ? "done" : "skipped";
};

/** The batch queue: every assignment goes through text and rules, pictures,
 * goal, plan and verify, with each stage lighting up as it finishes. */
export default function AnalyzeSheet() {
  const open = useStore((s) => s.analyzeOpen);
  const setOpen = useStore((s) => s.setAnalyzeOpen);
  const project = useStore((s) => s.project);
  const analysis = useStore((s) => s.analysis);
  const analyzing = useStore((s) => s.analyzing);
  const reports = useStore((s) => s.reports);
  const analyzeAll = useStore((s) => s.analyzeAll);
  const cancel = useStore((s) => s.cancelAnalyze);
  const applyPlanned = useStore((s) => s.applyPlanned);
  const unlocked = useStore((s) => s.solverUnlocked);
  const stages = unlocked ? STAGES : STAGES.filter((id) => id !== "plan");
  const select = useStore((s) => s.select);
  const setReviewOpen = useStore((s) => s.setReviewOpen);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const dialog = useDialog(open, close);
  const list = sortedAssignments(project);
  const [picked, setPicked] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const shown = picked ?? analyzing ?? list[0]?.name ?? null;

  useEffect(() => {
    if (!analyzing) return;
    setPicked(null);
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [analyzing]);

  if (!open) return null;
  const total = list.length * stages.length;
  const finished = list.reduce((k, a) => k + stages.filter((id) => !["waiting", "running"].includes(analysis[a.name]?.stages[id].state ?? "waiting")).length, 0);
  const frac = total ? finished / total : 0;
  const starts = list.map((a) => analysis[a.name]?.started).filter((x): x is number => !!x);
  const ends = list.map((a) => analysis[a.name]?.finished).filter((x): x is number => !!x);
  const elapsed = starts.length ? ((analyzing ? now : Math.max(...ends, ...starts)) - Math.min(...starts)) / 1000 : 0;
  const usable = list.filter((a) => {
    const r = analysis[a.name]?.solved;
    const rep = reports[a.name];
    const mineFails = !a.code || (rep && rep !== "checking" && !rep.ok);
    return r?.verified && r.code && mineFails;
  });
  const cur = shown ? analysis[shown] : undefined;

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="sheet glass analyze-sheet" role="dialog" aria-modal="true" aria-labelledby="analyze-title">
        <header className="flex items-center gap-3">
          <svg className="ring" viewBox="0 0 36 36" width="34" height="34" role="img" aria-label={`${Math.round(frac * 100)}% done`}>
            <circle cx="18" cy="18" r="15" className="ring-track" />
            <circle cx="18" cy="18" r="15" className="ring-fill" strokeDasharray={`${(frac * 94.25).toFixed(2)} 94.25`} />
          </svg>
          <div className="min-w-0">
            <h2 id="analyze-title" className="text-lg font-semibold">
              Analyze assignments
            </h2>
            <p className="text-xs text-[var(--text-dim)]" data-testid="analyze-progress">
              {finished} of {total} steps · <span className="mono">{elapsed.toFixed(1)} s</span>
              {analyzing ? ` · working on ${analyzing}` : ""}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {analyzing ? (
              <button type="button" className="chip" onClick={cancel}>
                <Square size={14} aria-hidden /> Stop
              </button>
            ) : (
              <button type="button" className="chip solve-use" onClick={() => void analyzeAll()} disabled={!list.length} data-autofocus>
                <Play size={14} aria-hidden /> {finished ? "Analyze again" : "Analyze all"}
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close analysis" onClick={close}>
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="analyze-body">
          <ul className="queue" aria-label="Assignments">
            {list.map((a) => {
              const st = overall(analysis[a.name]);
              return (
                <li key={a.name}>
                  <button
                    type="button"
                    className={`queue-item q-${st}`}
                    aria-current={a.name === shown ? "true" : undefined}
                    onClick={() => setPicked(a.name)}
                  >
                    <StageIcon state={st} />
                    <span className="truncate">{a.name}</span>
                    <span className="sr-only">, {STATE_WORD[st]}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <section aria-label={shown ? `Steps for ${shown}` : "Steps"} className="stepper-wrap">
            {shown && (
              <ol className="stepper" data-testid="stepper">
                {stages.map((id) => {
                  const s = cur?.stages[id] ?? { state: "waiting" as StageState, note: "" };
                  return (
                    <li key={id} className={`step step-${s.state}`} data-stage={id} data-state={s.state}>
                      <span className="step-dot">
                        <StageIcon state={s.state} />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {LABEL[id]} <span className="sr-only">: {STATE_WORD[s.state]}</span>
                        </span>
                        {s.note && <span className="step-note">{s.note}</span>}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
            {shown && cur?.finished && (
              <div className="flex flex-wrap gap-2">
                {unlocked && cur.solved?.verified && cur.solved.code && (
                  <button type="button" className="chip solve-use" onClick={() => applyPlanned([shown])}>
                    Use planned code
                  </button>
                )}
                <button
                  type="button"
                  className="chip"
                  onClick={() => {
                    select(shown);
                    setOpen(false);
                    setReviewOpen(true);
                  }}
                >
                  Review {shown}
                </button>
              </div>
            )}
            {unlocked && shown && cur?.solved?.code && cur.solved.verified && (
              <pre className="solve-code mono" tabIndex={0} aria-label={`Planned code for ${shown}`}>
                {cur.solved.code}
              </pre>
            )}
          </section>
        </div>

        {unlocked && !analyzing && usable.length > 0 && (
          <footer className="sheet-actions">
            <button type="button" className="chip solve-use" onClick={() => applyPlanned(usable.map((a) => a.name))}>
              Use planned code where yours is missing or fails ({usable.length})
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}

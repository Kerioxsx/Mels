import { Bot, Undo2, Wand2, X } from "lucide-react";
import { activeAssignment, useStore } from "../state/store";
import { useAssist } from "../state/assist";

/** The planner's result for the active assignment (M7): how the code was
 * made, what credit it reaches, and whether both simulators agree. */
export default function SolvePanel() {
  const a = useStore((s) => activeAssignment(s));
  const solved = useStore((s) => s.solved);
  const solving = useStore((s) => s.solving);
  const before = useStore((s) => s.beforeSolve);
  const source = useStore((s) => s.source);
  const useSolved = useStore((s) => s.useSolved);
  const undo = useStore((s) => s.undoSolved);
  const dismiss = useStore((s) => s.dismissSolved);
  const assistOn = useAssist((s) => !!s.status?.enabled);
  const startAssist = useAssist((s) => s.start);
  if (!a) return null;
  if (solving)
    return (
      <section className="solve" aria-label="Planned code" aria-busy="true">
        <h3 className="solve-title">
          <Wand2 size={14} aria-hidden /> Planning code…
        </h3>
        <p className="text-xs text-[var(--text-dim)]">Trying routes and loops on every map. This takes a few seconds.</p>
      </section>
    );
  const canUndo = before && before.assignment === a.name;
  if (!solved || solved.assignment !== a.name)
    return canUndo ? (
      <section className="solve" aria-label="Planned code">
        <button type="button" className="chip" onClick={undo}>
          <Undo2 size={14} aria-hidden /> Put my code back
        </button>
      </section>
    ) : null;
  const r = solved.result;
  const best = r.solution.best;
  const ok = !!best && r.verified && !!r.code;
  const inEditor = ok && source === r.code;
  return (
    <section className="solve" aria-label="Planned code" data-testid="solve-panel">
      <h3 className="solve-title">
        <Wand2 size={14} aria-hidden /> Planned code
        <button type="button" className="icon-btn ml-auto" onClick={dismiss} aria-label="Close planned code">
          <X size={14} aria-hidden />
        </button>
      </h3>
      {ok ? (
        <>
          <p className={`mini-check mini-pass`} role="status">
            <span aria-hidden>✓</span>
            <span>
              Meets the goal on every map{r.tier != null ? `, ${r.tier}% credit` : ", every rule"}. Checked by both simulators.
            </span>
          </p>
          <p className="text-xs text-[var(--text-dim)]">
            Made by: {best.how}. {best.eval.lines} lines.
            {best.eval.variants && ` Also meets the goal on ${best.eval.variants[0]} of ${best.eval.variants[1]} maps with the flowers moved.`}
            {r.to_confirm > 0 && ` ${r.to_confirm} rule${r.to_confirm === 1 ? "" : "s"} from the PDF still need confirming.`}
          </p>
          <pre className="solve-code mono" tabIndex={0} aria-label="Planned code">
            {r.code}
          </pre>
          <div className="flex gap-2">
            <button type="button" className="chip solve-use" onClick={useSolved} disabled={inEditor}>
              {inEditor ? "In the editor" : "Use this code"}
            </button>
            {canUndo && (
              <button type="button" className="chip" onClick={undo}>
                <Undo2 size={14} aria-hidden /> Put my code back
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="mini-check mini-fail" role="status">
            <span aria-hidden>✗</span>
            <span>No code found that meets the goal{best ? " and passes both simulators" : ""}.</span>
          </p>
          {r.solution.closest && (
            <ul className="text-xs text-[var(--text-dim)]">
              {r.solution.closest.eval.problems.slice(0, 4).map((p) => (
                <li key={p}>Closest try: {p}</li>
              ))}
            </ul>
          )}
          {assistOn && (r.solution.closest ?? best) && (
            <button
              type="button"
              className="chip self-start"
              onClick={() => {
                const c = r.solution.closest ?? best!;
                void startAssist({ task: "explain", problems: c.eval.problems, code: c.code });
              }}
            >
              <Bot size={14} aria-hidden /> Ask the model why
            </button>
          )}
        </>
      )}
      {r.solution.notes.length > 0 && (
        <ul className="solve-notes text-xs text-[var(--text-dim)]">
          {r.solution.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

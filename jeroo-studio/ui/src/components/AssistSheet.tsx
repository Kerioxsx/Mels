import { useCallback, useEffect, useState } from "react";
import { Bot, Image as ImageIcon, Loader2, Send, Settings, X } from "lucide-react";
import { useAssist } from "../state/assist";
import { useStore } from "../state/store";
import { describeRule } from "./RulesPanel";
import { useDialog } from "./useDialog";

const TITLE = { rules: "Ask the model to read the rules", figure: "Ask the model to read a picture", explain: "Ask the model why the plan fails" };

const kb = (n: number) => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`);

/** Preview, then send, then pick suggestions. Nothing is sent before the
 * user presses Send on the preview shown; nothing is applied silently. */
export default function AssistSheet() {
  const as = useAssist();
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const close = useCallback(() => as.close(), [as]);
  const dialog = useDialog(as.open, close);
  const [rules, setRules] = useState<string[]>([]);
  const [goal, setGoal] = useState(false);

  useEffect(() => {
    setRules(as.result?.rules.map((r) => r.id) ?? []);
    setGoal(false);
  }, [as.result]);

  if (!as.open || !as.ask) return null;
  const st = as.status;
  const blocked = !st ? "Checking settings…" : !st.enabled ? "The model assist is off." : !st.has_key ? "No API key is saved." : null;
  const r = as.result;

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="sheet glass assist-sheet" role="dialog" aria-modal="true" aria-labelledby="assist-title">
        <header className="flex items-center gap-3">
          <Bot size={20} aria-hidden />
          <h2 id="assist-title" className="text-lg font-semibold">
            {TITLE[as.ask.task]}
          </h2>
          <button type="button" className="icon-btn ml-auto" onClick={close} aria-label="Close">
            <X size={16} aria-hidden />
          </button>
        </header>

        {as.error && (
          <p className="settings-error" role="alert">
            {as.error}
          </p>
        )}

        {!r && (
          <section className="assist-preview" aria-labelledby="assist-what" data-testid="assist-preview">
            <h3 id="assist-what" className="settings-h">
              What will be sent
            </h3>
            {as.busy === "preview" && (
              <p className="text-sm">
                <Loader2 size={14} className="spin inline" aria-hidden /> Building the request…
              </p>
            )}
            {as.preview && (
              <>
                <p className="text-sm text-[var(--text-dim)]">
                  To <span className="mono">{as.preview.destination}</span>, model <span className="mono">{as.preview.model}</span>, about{" "}
                  {kb(as.preview.bytes)}. Your API key goes in the request header only.
                </p>
                <div className="assist-parts">
                  {as.preview.parts.map((p, i) =>
                    p.type === "text" ? (
                      <pre key={i} className="assist-text mono" tabIndex={0}>
                        {p.text}
                      </pre>
                    ) : (
                      <p key={i} className="assist-image text-sm">
                        <ImageIcon size={14} aria-hidden /> One page image ({kb(p.bytes)})
                      </p>
                    ),
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {r && (
          <section className="assist-result" aria-labelledby="assist-got" data-testid="assist-result">
            <h3 id="assist-got" className="settings-h">
              Suggestions from {r.model}
            </h3>
            <p className="text-xs text-[var(--text-dim)]">
              These are suggestions. Added rules still need your confirmation, and everything goes through the verifier.
            </p>
            {r.rules.length > 0 && (
              <ul className="assist-list">
                {r.rules.map((x) => (
                  <li key={x.id}>
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={rules.includes(x.id)}
                        onChange={(e) => setRules(e.target.checked ? [...rules, x.id] : rules.filter((y) => y !== x.id))}
                      />
                      <span>
                        {describeRule(x)}
                        {x.tier != null && <span className="mono text-[var(--text-dim)]"> · {x.tier}%</span>}
                        <span className="rule-badge rule-badge-llm"> model · {Math.round(x.confidence * 100)}% sure</span>
                        {x.source_text && (
                          <span className="block text-xs text-[var(--text-dim)]">
                            {x.page != null && <span className="mono">p{x.page} </span>}“{x.source_text}”
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {r.task === "rules" && r.rules.length === 0 && <p className="text-sm">No new rules suggested.</p>}
            {r.known.length > 0 && <p className="text-xs text-[var(--text-dim)]">Already in your rules: {r.known.join("; ")}</p>}
            {r.goal && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={goal} onChange={(e) => setGoal(e.target.checked)} />
                <span>
                  Use the suggested goal for <span className="mono">{r.goal.map}</span>: {r.goal.end.length} Jeroo(s) at the end,{" "}
                  {r.goal.flowers.length} flower(s), {r.goal.nets.length} net(s) left
                  <span className="rule-badge rule-badge-llm"> model · {Math.round(r.goal.confidence * 100)}% sure</span>
                </span>
              </label>
            )}
            {r.explanation && (
              <div className="assist-explain">
                <p className="text-sm">{r.explanation.summary}</p>
                <ol className="list-decimal pl-5 text-sm">
                  {r.explanation.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            )}
            {r.notes && <p className="text-xs text-[var(--text-dim)]">{r.notes}</p>}
            {r.dropped.length > 0 && <p className="text-xs text-[var(--text-dim)]">Left out (did not fit): {r.dropped.join("; ")}</p>}
          </section>
        )}

        <footer className="sheet-actions">
          {!r && blocked && (
            <>
              <span className="text-sm">{blocked}</span>
              <button type="button" className="chip" onClick={() => (close(), setSettingsOpen(true))}>
                <Settings size={15} aria-hidden /> Open settings
              </button>
            </>
          )}
          {!r && (
            <button type="button" className="chip solve-use" disabled={!!blocked || !as.preview || !!as.busy} onClick={() => void as.send()}>
              {as.busy === "send" ? <Loader2 size={15} className="spin" aria-hidden /> : <Send size={15} aria-hidden />} Send this
            </button>
          )}
          {r && (r.rules.length > 0 || r.goal) && (
            <button
              type="button"
              className="chip solve-use"
              disabled={!!as.busy || (!rules.length && !goal)}
              onClick={() => void as.accept(rules, goal)}
            >
              Add selected
            </button>
          )}
          <button type="button" className="chip" onClick={close}>
            {r ? "Close" : "Cancel"}
          </button>
        </footer>
      </div>
    </div>
  );
}

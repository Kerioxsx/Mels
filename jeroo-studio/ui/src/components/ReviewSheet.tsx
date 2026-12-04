import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Check, ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, RotateCcw, Trash2, X } from "lucide-react";
import { activeAssignment, useStore } from "../state/store";
import { useAssist } from "../state/assist";
import { pdfPage, type Dir, type MapGoal, type PdfPage, type Rule } from "../lib/api";
import { describeRule } from "./RulesPanel";
import { useDialog } from "./useDialog";

const DIRS: Dir[] = ["NORTH", "EAST", "SOUTH", "WEST"];

/** Lower case, no invisible characters, single spaces, no punctuation. */
export const norm = (s: string) =>
  s
    .replace(/[​-‍﻿]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9()]+/g, " ")
    .trim();

/** Lines of the page that belong to the rule's sentence. */
export function ruleLines(r: Rule, page: PdfPage): number[] {
  const src = norm(r.source_text);
  if (src.length < 4) return [];
  const out: number[] = [];
  page.lines.forEach((l, i) => {
    const t = norm(l.text);
    if (t.length >= 4 && (src.includes(t) || (t.length > src.length && t.includes(src)))) out.push(i);
  });
  return out;
}

/** Review: what was read from the PDF, in place, next to the facts it gave. */
export default function ReviewSheet() {
  const open = useStore((s) => s.reviewOpen);
  const setOpen = useStore((s) => s.setReviewOpen);
  const a = useStore((s) => activeAssignment(s));
  const editRules = useStore((s) => s.editRules);
  const openPictures = useStore((s) => s.setPicturesOpen);
  const activeMap = useStore((s) => s.activeMap);
  const assistOn = useAssist((s) => !!s.status?.enabled);
  const startAssist = useAssist((s) => s.start);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const dialog = useDialog(open, close);
  const [pageNo, setPageNo] = useState(1);
  const [pages, setPages] = useState<Record<string, PdfPage>>({});
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const key = a?.pdf ? `${a.name}:${a.pdf.name}:${pageNo}` : null;
  const page = key ? pages[key] : undefined;

  useEffect(() => {
    if (!open || !a?.pdf || !key || pages[key]) return;
    let live = true;
    setError(null);
    pdfPage(a, pageNo).then(
      (p) => live && setPages((m) => ({ ...m, [key]: p })),
      (e) => live && setError(String(e instanceof Error ? e.message : e)),
    );
    return () => {
      live = false;
    };
  }, [open, a, key, pageNo, pages]);

  useEffect(() => {
    if (open) setPageNo(1);
  }, [open, a?.name]);

  const rules = useMemo(() => a?.rules ?? [], [a?.rules]);
  const marks = useMemo(() => (page ? rules.filter((r) => (r.page ?? 1) === page.page).map((r) => ({ r, lines: ruleLines(r, page) })) : []), [page, rules]);

  if (!open || !a) return null;
  const figs = (a.figures ?? []).filter((f) => f.page === pageNo);
  const total = page?.pages ?? 1;
  const goTo = (r: Rule) => {
    setFocus(r.id);
    if (r.page && r.page !== pageNo) setPageNo(r.page);
  };

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="sheet glass review-sheet" role="dialog" aria-modal="true" aria-labelledby="review-title">
        <header className="flex items-center gap-3">
          <h2 id="review-title" className="text-lg font-semibold">
            Review {a.name}
          </h2>
          <button type="button" className="icon-btn ml-auto" aria-label="Close review" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="review-body">
          <section className="review-page" aria-label="Lab sheet">
            {!a.pdf ? (
              <p className="text-sm text-[var(--text-dim)]">No PDF for this assignment. Set the goal on the right.</p>
            ) : (
              <>
                <div className="flex items-center gap-2 text-sm">
                  <button type="button" className="icon-btn" aria-label="Previous page" disabled={pageNo <= 1} onClick={() => setPageNo(pageNo - 1)}>
                    <ChevronLeft size={16} />
                  </button>
                  <span aria-live="polite">
                    Page {pageNo} of {total}
                  </span>
                  <button type="button" className="icon-btn" aria-label="Next page" disabled={pageNo >= total} onClick={() => setPageNo(pageNo + 1)}>
                    <ChevronRight size={16} />
                  </button>
                </div>
                {error && <p className="banner banner-bad">{error}</p>}
                {!page && !error && (
                  <p className="flex items-center gap-2 text-sm text-[var(--text-dim)]" role="status">
                    <Loader2 size={14} className="spin" aria-hidden /> Drawing the page…
                  </p>
                )}
                {page && (
                  <div className="page-view">
                    <img src={`data:image/png;base64,${page.png}`} width={page.width} height={page.height} alt={`Page ${page.page} of the lab sheet`} />
                    <svg viewBox={`0 0 ${page.width} ${page.height}`} className="page-marks" aria-hidden>
                      {figs.map((f) => {
                        const [x0, y0, x1, y1] = f.bbox.map((v) => v * page.scale);
                        return (
                          <g key={`${f.page}-${f.index}`} className={`fig-mark fig-${f.role}`} data-testid="fig-mark">
                            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={6} />
                            <text x={x0 + 4} y={y0 - 5}>
                              {f.role === "start" ? "start" : f.role === "end" ? "end" : "picture"}
                              {f.map ? ` · ${f.map}` : ""}
                            </text>
                          </g>
                        );
                      })}
                      {marks.flatMap(({ r, lines }) =>
                        lines.map((i) => {
                          const [x0, y0, x1, y1] = page.lines[i].bbox;
                          return (
                            <rect
                              key={`${r.id}-${i}`}
                              x={x0 - 3}
                              y={y0 - 2}
                              width={x1 - x0 + 6}
                              height={y1 - y0 + 4}
                              rx={4}
                              className={`sentence-mark ${r.confirmed ? "sentence-mark-ok" : ""} ${focus === r.id ? "sentence-mark-focus" : ""}`}
                              data-testid="rule-mark"
                            />
                          );
                        }),
                      )}
                    </svg>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="review-facts" aria-label="What was read">
            <h3 className="facts-title flex items-center gap-2">
              Rules ({rules.length})
              {assistOn && a.pdf && (
                <button type="button" className="btn-mini ml-auto" onClick={() => void startAssist({ task: "rules" })}>
                  <Bot size={13} aria-hidden /> Ask the model
                </button>
              )}
            </h3>
            {a.rules_note && <p className="text-xs text-[var(--warn)]">{a.rules_note}</p>}
            <ul className="facts-rules">
              {rules.map((r) => (
                <li key={r.id} className="rule-chip" data-state={r.confirmed ? "confirmed" : "open"}>
                  <button type="button" className="link text-left" onClick={() => goTo(r)} aria-label={`${describeRule(r)}, show on page ${r.page ?? 1}`}>
                    {describeRule(r)}
                  </button>
                  {r.provenance === "llm" && <span className="rule-badge rule-badge-llm">model</span>}
                  <span className="text-xs text-[var(--text-dim)]">
                    {" "}
                    {r.tier ? `${r.tier}% · ` : ""}p. {r.page ?? "?"}
                  </span>
                  <span className="ml-auto flex gap-1">
                    {!r.confirmed && (
                      <button type="button" className="icon-mini" aria-label={`Confirm: ${describeRule(r)}`} onClick={() => editRules((rs) => rs.map((x) => (x.id === r.id ? { ...x, confirmed: true } : x)))}>
                        <Check size={14} />
                      </button>
                    )}
                    <button type="button" className="icon-mini" aria-label={`Delete: ${describeRule(r)}`} onClick={() => editRules((rs) => rs.filter((x) => x.id !== r.id))}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <GoalPanel />
            {assistOn && a.pdf && (
              <button
                type="button"
                className="chip self-start"
                onClick={() => void startAssist({ task: "figure", page: pageNo, map: activeMap ?? a.maps[0]?.name })}
                disabled={!a.maps.length}
              >
                <Bot size={14} aria-hidden /> Ask the model to read the pictures on page {pageNo}
              </button>
            )}
            {a.pdf && (
              <button
                type="button"
                className="chip self-start"
                onClick={() => {
                  close();
                  openPictures(true);
                }}
              >
                <ImageIcon size={14} aria-hidden /> Correct the pictures
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Each map's goal: where the Jeroos start and end, what the island holds.
 * End poses can be edited; an edited goal is yours and is kept. */
export function GoalPanel() {
  const a = useStore((s) => activeAssignment(s));
  const editGoals = useStore((s) => s.editGoals);
  const resetGoal = useStore((s) => s.resetGoal);
  if (!a) return null;
  const goals = a.goals ?? [];
  const setEnd = (g: MapGoal, i: number, f: Partial<MapGoal["end"][number]>) =>
    editGoals((gs) =>
      gs.map((x) => (x.map === g.map ? { ...x, source: "user", end: x.end.map((e, k) => (k === i ? { ...e, ...f } : e)), ignore: x.end.map((e, k) => (k === i ? [f.row ?? e.row, f.col ?? e.col] : [e.row, e.col])) as [number, number][] } : x)),
    );
  return (
    <section aria-label="Goal" className="goal-panel" data-testid="goal-panel">
      <h3 className="facts-title">Goal</h3>
      {!goals.length && <p className="text-xs text-[var(--text-dim)]">No goal yet: no pair of start and end pictures matched a map.</p>}
      {goals.map((g) => (
        <div key={g.map} className="goal-card">
          <div className="flex items-center gap-2 text-sm">
            <span className="mono truncate">{g.map}</span>
            <span className={`rule-badge ${g.source === "user" ? "" : "rule-badge-low"}`}>{g.source === "user" ? "set by you" : `from pictures · ${Math.round(g.confidence * 100)}%`}</span>
            {g.source === "user" && a.pdf && (
              <button type="button" className="icon-mini ml-auto" aria-label={`Build the goal for ${g.map} from the pictures again`} onClick={() => void resetGoal(g.map)}>
                <RotateCcw size={14} />
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--text-dim)]">
            Starts: {g.start.map((s) => `(${s.row}, ${s.col}) ${s.dir}`).join("; ")} · {g.flowers.length} flower{g.flowers.length === 1 ? "" : "s"}, {g.nets.length} net{g.nets.length === 1 ? "" : "s"} at the end
            {g.unsure.length ? ` · ${g.unsure.length} cell${g.unsure.length === 1 ? "" : "s"} unsure` : ""}
          </p>
          {g.end.map((e, i) => (
            <fieldset key={i} className="goal-end">
              <legend className="text-xs">Jeroo {i + 1} ends at</legend>
              <label>
                row <input type="number" min={0} max={23} value={e.row} onChange={(ev) => setEnd(g, i, { row: clamp(ev.target.valueAsNumber) })} />
              </label>
              <label>
                column <input type="number" min={0} max={23} value={e.col} onChange={(ev) => setEnd(g, i, { col: clamp(ev.target.valueAsNumber) })} />
              </label>
              <label>
                facing{" "}
                <select value={e.dir ?? ""} onChange={(ev) => setEnd(g, i, { dir: (ev.target.value || null) as Dir | null })}>
                  <option value="">any</option>
                  {DIRS.map((d) => (
                    <option key={d} value={d}>
                      {d.toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>
          ))}
        </div>
      ))}
    </section>
  );
}

const clamp = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(23, Math.round(n))) : 0);

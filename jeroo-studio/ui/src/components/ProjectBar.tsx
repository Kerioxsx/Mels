import { CircleCheck, CircleDashed, CircleX, FileText, Image as ImageIcon, Loader2, ListChecks, Map as MapIcon, ScanSearch, Wand2 } from "lucide-react";
import { sortedAssignments, useStore } from "../state/store";

/** One tab per assignment, with its verification state, plus the map picker. */
export default function ProjectBar() {
  const project = useStore((s) => s.project);
  const active = useStore((s) => s.active);
  const activeMap = useStore((s) => s.activeMap);
  const reports = useStore((s) => s.reports);
  const select = useStore((s) => s.select);
  const selectMap = useStore((s) => s.selectMap);
  const openPictures = useStore((s) => s.setPicturesOpen);
  const solve = useStore((s) => s.solveActive);
  const unlocked = useStore((s) => s.solverUnlocked);
  const solving = useStore((s) => s.solving);
  const setAnalyzeOpen = useStore((s) => s.setAnalyzeOpen);
  const setReviewOpen = useStore((s) => s.setReviewOpen);
  const list = sortedAssignments(project);
  const current = list.find((a) => a.name === active);

  if (!project || !list.length)
    return (
      <div className="project-bar empty-bar">
        <span className="text-sm text-[var(--text-dim)]">
          Practice mode. Drop PDFs, <span className="mono">.jev</span> maps, <span className="mono">.jsc</span> code, a zip, or a folder anywhere to open assignments.
        </span>
      </div>
    );

  return (
    <div className="project-bar">
      <div className="tabs" role="tablist" aria-label="Assignments">
        {list.map((a) => {
          const r = reports[a.name];
          const state = r === "checking" ? "checking" : r ? (r.ok ? "pass" : "fail") : "unknown";
          const label = { checking: "checking", pass: "verified", fail: "needs work", unknown: "not checked yet" }[state];
          return (
            <button
              key={a.name}
              type="button"
              role="tab"
              aria-selected={a.name === active}
              className={`tab tab-${state}`}
              onClick={() => select(a.name)}
              title={`${a.name}: ${label}`}
            >
              {state === "checking" ? (
                <Loader2 size={14} className="spin" aria-hidden />
              ) : state === "pass" ? (
                <CircleCheck size={14} aria-hidden />
              ) : state === "fail" ? (
                <CircleX size={14} aria-hidden />
              ) : (
                <CircleDashed size={14} aria-hidden />
              )}
              <span className="truncate">{a.name}</span>
              <span className="sr-only">, {label}</span>
            </button>
          );
        })}
      </div>
      {current && (
        <div className="flex items-center gap-2 text-sm">
          <button type="button" className="chip" onClick={() => setAnalyzeOpen(true)} title="Read, plan and verify every assignment, one after another">
            <ListChecks size={14} aria-hidden /> Analyze
          </button>
          <button type="button" className="chip" onClick={() => setReviewOpen(true)} title="See what was read from the PDF next to the rules and goal">
            <ScanSearch size={14} aria-hidden /> Review
          </button>
          {current.pdf && (
            <span className="chip" title={current.pdf.name}>
              <FileText size={14} aria-hidden /> <span className="truncate">{current.pdf.name}</span>
            </span>
          )}
          {current.pdf && (
            <button type="button" className="chip" onClick={() => openPictures(true)} title="See and correct the island pictures read from the PDF">
              <ImageIcon size={14} aria-hidden /> Pictures
              {(() => {
                const n = (current.figures ?? []).reduce((k, f) => k + f.uncertain.length, 0);
                return n ? <span className="rule-badge rule-badge-low">{n} to check</span> : null;
              })()}
            </button>
          )}
          {unlocked && (current.goals?.length ?? 0) > 0 && (
            <button
              type="button"
              className="chip"
              onClick={() => void solve()}
              disabled={solving}
              aria-busy={solving}
              title="Plan code that meets the goal in the pictures and the lab's rules"
            >
              {solving ? <Loader2 size={14} className="spin" aria-hidden /> : <Wand2 size={14} aria-hidden />} Solve
            </button>
          )}
          {current.maps.length > 1 ? (
            <label className="chip">
              <MapIcon size={14} aria-hidden />
              <span className="sr-only">Map</span>
              <select className="bare-select" aria-label="Map" value={activeMap ?? ""} onChange={(e) => selectMap(e.target.value)}>
                {[...current.maps].sort((x, y) => (x.name < y.name ? -1 : 1)).map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ) : current.maps.length === 1 ? (
            <span className="chip">
              <MapIcon size={14} aria-hidden /> {current.maps[0].name}
            </span>
          ) : (
            <span className="chip text-[var(--warn)]">no map yet</span>
          )}
        </div>
      )}
    </div>
  );
}

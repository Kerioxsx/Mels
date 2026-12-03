import { useEffect, useRef, useState } from "react";
import { Check as CheckIcon, CircleAlert, CircleCheck, CircleMinus, CircleX, Download, FileCode2, Folder, Loader2, X } from "lucide-react";
import { useStore } from "../state/store";
import { exportJsc, exportZip, planExport, type Check, type ExportPlan, type VerifyReport } from "../lib/api";
import { saveBytes, textToB64 } from "../lib/files";

const ICON = {
  pass: <CircleCheck size={15} aria-hidden className="text-[var(--ok)]" />,
  warn: <CircleAlert size={15} aria-hidden className="text-[var(--warn)]" />,
  fail: <CircleX size={15} aria-hidden className="text-[var(--bad)]" />,
  skip: <CircleMinus size={15} aria-hidden className="text-[var(--text-dim)]" />,
};
const WORD = { pass: "passed", warn: "warning", fail: "failed", skip: "skipped" };

function CheckRow({ c }: { c: Check }) {
  return (
    <li className="check-row">
      {ICON[c.status]}
      <span className="sr-only">{WORD[c.status]}:</span>
      <span>
        <span className="font-medium">{c.label}</span>
        {c.detail && <span className="block text-xs text-[var(--text-dim)]">{c.detail}</span>}
      </span>
    </li>
  );
}

export default function ExportSheet() {
  const open = useStore((s) => s.exportOpen);
  const project = useStore((s) => s.project);
  const setOpen = useStore((s) => s.setExportOpen);
  const toast = useStore((s) => s.toast);
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement as HTMLElement;
    setPlan(null);
    setError(null);
    setDone(null);
    setUnderstood(false);
    if (project) planExport(project).then(setPlan, (e) => setError(String(e instanceof Error ? e.message : e)));
    const t = window.setTimeout(() => dialog.current?.querySelector<HTMLElement>("button")?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "Tab" && dialog.current) {
        // Keep focus inside the dialog.
        const f = [...dialog.current.querySelectorAll<HTMLElement>("button, input, summary, [tabindex]")].filter((x) => !x.hasAttribute("disabled"));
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
  }, [open, project, setOpen]);

  if (!open) return null;

  const doZip = async (force: boolean) => {
    if (!project) return;
    setBusy(true);
    try {
      const r = await exportZip(project, force);
      setPlan(r.plan);
      if (!r.zip) return setError("Export refused: some checks failed.");
      const where = await saveBytes("Jeroo_Assignments.zip", r.zip, "zip");
      if (where) {
        setDone(where);
        toast(r.forced ? `Exported anyway to ${where}. It did not pass every check.` : `Exported ${where}`, r.forced ? "bad" : "ok");
      }
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const doJsc = async (r: VerifyReport) => {
    const a = project?.assignments.find((x) => x.name === r.assignment);
    if (!a) return;
    const out = await exportJsc(a, false);
    if (!out.text) return toast(`${a.name}.jsc not exported: it does not pass yet.`, "bad");
    const where = await saveBytes(`${a.name}.jsc`, textToB64(out.text), "jsc");
    if (where) toast(`Saved ${where}`, "ok");
  };

  const failures = plan ? plan.reports.filter((r) => !r.ok).length + plan.extras.filter((c) => c.status === "fail").length : 0;
  const folders = plan ? groupByFolder(plan.files.map((f) => f.path)) : [];

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div ref={dialog} className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="flex items-center justify-between gap-3">
          <h2 id="export-title" className="text-lg font-semibold">
            Export assignments
          </h2>
          <button type="button" className="icon-btn" aria-label="Close export" onClick={() => setOpen(false)}>
            <X size={18} />
          </button>
        </header>

        {!project && <p>Open some assignments first.</p>}
        {error && (
          <p className="banner banner-bad" role="alert">
            <CircleX size={16} aria-hidden /> {error}
          </p>
        )}
        {project && !plan && !error && (
          <p className="flex items-center gap-2 text-[var(--text-dim)]" role="status">
            <Loader2 size={16} className="spin" aria-hidden /> Verifying every assignment on every map, in both simulators…
          </p>
        )}

        {plan && (
          <>
            <div className={`banner ${plan.ok ? "banner-ok" : "banner-bad"}`} role="status">
              {plan.ok ? <CircleCheck size={18} aria-hidden /> : <CircleX size={18} aria-hidden />}
              <span>
                {plan.ok
                  ? "Everything passed. Ready to export."
                  : `${failures} item${failures === 1 ? "" : "s"} did not pass. Fix them, or export anyway.`}
              </span>
            </div>
            <div className="sheet-body">
              <section aria-label="Checks" className="min-w-0">
                {plan.reports.map((r) => (
                  <details key={r.assignment} className="report" open={!r.ok}>
                    <summary>
                      {r.ok ? ICON.pass : ICON.fail}
                      <span className="font-semibold">{r.assignment}</span>
                      <span className="sr-only">{r.ok ? "passed" : "failed"}</span>
                      <span className="ml-auto text-xs text-[var(--text-dim)]">
                        {Object.entries(r.line_counts)
                          .map(([k, v]) => `${k} ${v}`)
                          .join(" · ")}
                      </span>
                    </summary>
                    <ul>
                      {r.checks.map((c) => (
                        <CheckRow key={c.id} c={c} />
                      ))}
                    </ul>
                    <button type="button" className="chip mt-2" disabled={!r.ok} onClick={() => void doJsc(r)} title={r.ok ? "Save just this .jsc" : "Passes first"}>
                      <FileCode2 size={14} aria-hidden /> Save {r.assignment}.jsc
                    </button>
                  </details>
                ))}
                {plan.extras.length > 0 && (
                  <details className="report" open>
                    <summary>
                      {plan.extras.some((c) => c.status === "fail") ? ICON.fail : ICON.warn}
                      <span className="font-semibold">Extra files</span>
                    </summary>
                    <ul>
                      {plan.extras.map((c) => (
                        <CheckRow key={c.id} c={c} />
                      ))}
                    </ul>
                  </details>
                )}
              </section>
              <section aria-label="Zip contents" className="zip-tree">
                <h3 className="text-sm font-semibold">Jeroo_Assignments.zip</h3>
                <ul>
                  {folders.map(([folder, files]) => (
                    <li key={folder}>
                      <span className="flex items-center gap-1.5">
                        <Folder size={14} aria-hidden /> {folder}
                      </span>
                      <ul className="pl-5">
                        {files.map((f) => {
                          const info = plan.files.find((x) => x.path === `${folder}/${f}`);
                          return (
                            <li key={f} className="mono text-xs">
                              {f}
                              {info?.rewritten && <span className="tag">cleaned</span>}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}

        <footer className="sheet-actions">
          {done && (
            <span className="flex items-center gap-1.5 text-[var(--ok)]" role="status">
              <CheckIcon size={16} aria-hidden /> Saved {done}
            </span>
          )}
          {plan && !plan.ok && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />I understand these files did not pass
            </label>
          )}
          {plan && !plan.ok && (
            <button type="button" className="chip" disabled={!understood || busy} onClick={() => void doZip(true)}>
              Export anyway
            </button>
          )}
          <button type="button" className="run-btn" disabled={!plan?.ok || busy} onClick={() => void doZip(false)}>
            {busy ? <Loader2 size={16} className="spin" aria-hidden /> : <Download size={16} aria-hidden />} Export zip
          </button>
        </footer>
      </div>
    </div>
  );
}

function groupByFolder(paths: string[]): [string, string[]][] {
  const out: [string, string[]][] = [];
  for (const p of paths) {
    const i = p.indexOf("/");
    const [folder, file] = i < 0 ? ["(top level)", p] : [p.slice(0, i), p.slice(i + 1)];
    const g = out.find((x) => x[0] === folder);
    if (g) g[1].push(file);
    else out.push([folder, [file]]);
  }
  return out;
}

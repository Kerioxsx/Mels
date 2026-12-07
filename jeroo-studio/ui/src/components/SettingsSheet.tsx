import { useCallback, useEffect, useRef, useState } from "react";
import { FilePlus2, KeyRound, Settings, Trash2, Wand2, X } from "lucide-react";
import { sortedAssignments, useStore } from "../state/store";
import { filesToInFiles } from "../lib/files";
import { useAssist } from "../state/assist";
import type { MotionLevel } from "../motion/tokens";
import { useDialog } from "./useDialog";

/** Settings: motion, and the optional model assist (off by default). The
 * key goes straight to the system's credential store; it is never shown
 * again, saved in the project, or sent anywhere but the API. */
export default function SettingsSheet() {
  const open = useStore((s) => s.settingsOpen);
  const setOpen = useStore((s) => s.setSettingsOpen);
  const motion = useStore((s) => s.motion);
  const fromSystem = useStore((s) => s.motionFromSystem);
  const setMotion = useStore((s) => s.setMotion);
  const as = useAssist();
  const tap = useStore((s) => s.tapSettings);
  const unlocked = useStore((s) => s.solverUnlocked);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const close = useCallback(() => setOpen(false), [setOpen]);
  const dialog = useDialog(open, close);

  useEffect(() => {
    if (open) void as.loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => setModel(as.status?.model ?? ""), [as.status?.model]);

  if (!open) return null;
  const st = as.status;
  const saveKey = async () => {
    if (await as.saveKey(key)) setKey("");
  };

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={dialog} className="sheet glass settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="flex items-center gap-3">
          {/* Tapping the gear counts like tapping the Settings button. */}
          <button type="button" className="icon-btn settings-gear" onClick={tap} aria-label="Settings">
            <Settings size={18} aria-hidden />
          </button>
          <h2 id="settings-title" className="text-lg font-semibold">
            Settings
          </h2>
          <button type="button" className="icon-btn ml-auto" onClick={close} aria-label="Close settings">
            <X size={16} aria-hidden />
          </button>
        </header>

        <section className="settings-group" aria-labelledby="set-motion">
          <h3 id="set-motion" className="settings-h">Motion</h3>
          <select
            className="select"
            aria-label="Motion level"
            value={fromSystem ? "system" : motion}
            onChange={(e) => setMotion(e.target.value as MotionLevel | "system")}
          >
            <option value="system">Follow the system ({fromSystem ? motion : "auto"})</option>
            <option value="full">Full</option>
            <option value="reduced">Reduced</option>
            <option value="off">Off</option>
          </select>
        </section>

        <section className="settings-group" aria-labelledby="set-assist">
          <h3 id="set-assist" className="settings-h">Model assist (optional)</h3>
          <p className="text-sm text-[var(--text-dim)]">
            When the built-in reader is unsure, Claude can suggest rules, read a picture, or explain a failed plan. It is off unless
            you turn it on and add your own Anthropic API key. You see exactly what will be sent before anything is sent, and every
            suggestion is checked by the verifier and confirmed by you.
          </p>
          {as.statusError && (
            <p className="settings-error" role="alert">
              {as.statusError}
            </p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!st?.enabled} disabled={!st} onChange={(e) => void as.setEnabled(e.target.checked)} />
            Use the model assist
          </label>
          <div className="settings-row">
            <label className="text-sm" htmlFor="assist-key">
              API key
            </label>
            <span className="text-xs text-[var(--text-dim)]" data-testid="key-state">
              {st?.has_key ? "A key is saved in the system's credential store." : "No key saved."}
              {st?.store === "test" ? " (test store)" : ""}
            </span>
          </div>
          <div className="settings-row">
            <input
              id="assist-key"
              className="input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder={st?.has_key ? "Paste a new key to replace it" : "sk-ant-…"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && key && void saveKey()}
            />
            <button type="button" className="chip" disabled={!key.trim()} onClick={() => void saveKey()}>
              <KeyRound size={15} aria-hidden /> Save key
            </button>
            <button type="button" className="chip" disabled={!st?.has_key} onClick={() => void as.clearKey()}>
              <Trash2 size={15} aria-hidden /> Remove key
            </button>
          </div>
          <div className="settings-row">
            <label className="text-sm" htmlFor="assist-model">
              Model
            </label>
            <input
              id="assist-model"
              className="input mono"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => model !== st?.model && void as.setModel(model)}
            />
          </div>
          {st?.store_error && <p className="settings-error">{st.store_error}</p>}
        </section>

        {unlocked && <AutoSolve />}
      </div>
    </div>
  );
}

/** Hidden until the Settings button is tapped 5 times: plan code for any
 * assignment, or for a new PDF and .jev map. */
function AutoSolve() {
  const project = useStore((s) => s.project);
  const active = useStore((s) => s.active);
  const select = useStore((s) => s.select);
  const analyzeAll = useStore((s) => s.analyzeAll);
  const importInFiles = useStore((s) => s.importInFiles);
  const setOpen = useStore((s) => s.setSettingsOpen);
  const lock = useStore((s) => s.setSolverUnlocked);
  const toast = useStore((s) => s.toast);
  const list = sortedAssignments(project);
  const [pick, setPick] = useState<string>("");
  const input = useRef<HTMLInputElement>(null);
  const chosen = pick || active || list[0]?.name || "";

  const solve = (names: string[]) => {
    if (!names.length) return;
    setOpen(false);
    select(names[0]);
    void analyzeAll(names);
  };
  const addAndSolve = async () => {
    const files = Array.from(input.current?.files ?? []);
    if (input.current) input.current.value = "";
    if (!files.length) return;
    if (!files.some((f) => /\.pdf$/i.test(f.name)) || !files.some((f) => /\.jev$/i.test(f.name))) {
      toast("Pick the assignment's PDF and its .jev map together.", "bad");
      return;
    }
    const before = new Set(useStore.getState().project?.assignments.map((a) => a.name) ?? []);
    await importInFiles(await filesToInFiles(files));
    const after = sortedAssignments(useStore.getState().project);
    const added = after.filter((a) => !before.has(a.name)).map((a) => a.name);
    solve(added.length ? added : [useStore.getState().active ?? ""].filter(Boolean));
  };

  return (
    <section className="settings-group autosolve" aria-labelledby="set-autosolve">
      <h3 id="set-autosolve" className="settings-h">
        <Wand2 size={15} aria-hidden /> Auto-solve
      </h3>
      <p className="text-sm text-[var(--text-dim)]">
        Plans code that meets an assignment&apos;s goal pictures and rules, then checks it with both simulators. You choose whether
        to use it.
      </p>
      <div className="settings-row">
        <select className="select" aria-label="Assignment to solve" value={chosen} onChange={(e) => setPick(e.target.value)} disabled={!list.length}>
          {list.length ? (
            list.map((a) => (
              <option key={a.name} value={a.name}>
                {a.name}
              </option>
            ))
          ) : (
            <option value="">No assignments open</option>
          )}
        </select>
        <button type="button" className="chip solve-use" disabled={!chosen} onClick={() => solve([chosen])}>
          <Wand2 size={15} aria-hidden /> Solve it
        </button>
      </div>
      <div className="settings-row">
        <button type="button" className="chip" onClick={() => input.current?.click()}>
          <FilePlus2 size={15} aria-hidden /> Add a PDF and .jev map, then solve
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".pdf,.jev,.jsc"
          aria-label="PDF and map to solve"
          onChange={() => void addAndSolve()}
        />
      </div>
      <button type="button" className="chip" onClick={() => lock(false)}>
        Hide auto-solve again
      </button>
    </section>
  );
}

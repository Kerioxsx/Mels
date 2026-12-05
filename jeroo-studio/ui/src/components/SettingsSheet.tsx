import { useCallback, useEffect, useState } from "react";
import { KeyRound, Trash2, X } from "lucide-react";
import { useStore } from "../state/store";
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
      </div>
    </div>
  );
}

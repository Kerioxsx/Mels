// The code area: two tabs like Jeroo's own editor, "Main method" and
// "Jeroo methods". Both edit one program, kept in the native .jsc layout.
import { useCallback, useEffect, useMemo, useRef } from "react";
import JerooEditor, { type LineMap } from "./JerooEditor";
import { join, locate, split, type Sections } from "./sections";
import { useStore } from "../state/store";

export type CodeTab = "main" | "methods";

const TABS: { id: CodeTab; label: string; hint: string }[] = [
  { id: "main", label: "Main method", hint: "Create the Jeroos and tell them what to do." },
  { id: "methods", label: "Jeroo methods", hint: "Teach every Jeroo new moves: def name(self):" },
];

export default function CodePane({ playLine }: { playLine: number | null }) {
  const source = useStore((s) => s.source);
  const setSource = useStore((s) => s.setSource);
  const run = useStore((s) => s.run);
  const parse = useStore((s) => s.parse);
  const runError = useStore((s) => s.runError);
  const playing = useStore((s) => s.playing);
  const tab = useStore((s) => s.codeTab);
  const setTab = useStore((s) => s.setCodeTab);

  const parts = useMemo(() => split(source), [source]);
  const latest = useRef(parts);
  latest.current = parts;

  // Keep the program in the native layout so line numbers match the tabs.
  useEffect(() => {
    const j = join(parts);
    if (j !== source) setSource(j);
  }, [parts, source, setSource]);

  const edit = useCallback(
    (part: keyof Sections) => (text: string) => {
      const next = { ...latest.current, [part]: text };
      setSource(join(next));
    },
    [setSource],
  );
  const onMain = useMemo(() => edit("main"), [edit]);
  const onMethods = useMemo(() => edit("methods"), [edit]);

  const mapFor = useCallback(
    (part: keyof Sections): LineMap =>
      (n) => {
        const at = locate(latest.current, n);
        return at && at.part === part ? at.line : null;
      },
    [],
  );
  // New functions when the split moves, so diagnostics are re-placed.
  const mainMap = useMemo(() => mapFor("main"), [mapFor, parts.methods]); // eslint-disable-line react-hooks/exhaustive-deps
  const methodsMap = useMemo(() => mapFor("methods"), [mapFor, parts.methods]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the running line to its tab during playback.
  // Only when the line moves, so the other tab can still be opened by hand.
  useEffect(() => {
    if (!playing || playLine == null) return;
    const at = locate(latest.current, playLine);
    if (at && at.part !== useStore.getState().codeTab) setTab(at.part);
  }, [playing, playLine, setTab]);

  // Errors elsewhere get a dot on the other tab.
  const errLine = parse?.error?.span.line ?? (parse?.error ? null : runError?.line ?? null);
  const errPart = errLine != null ? locate(parts, errLine)?.part : undefined;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tab === "main" ? "methods" : "main";
    setTab(next);
    document.getElementById(`code-tab-${next}`)?.focus();
  };

  return (
    <div className="code-pane">
      <div className="code-tabs" role="tablist" aria-label="Program parts" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`code-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`code-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`code-tab${tab === t.id ? " code-tab-on" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {errPart === t.id && tab !== t.id && <span className="code-tab-dot" aria-label="has a problem" />}
          </button>
        ))}
      </div>
      {TABS.map((t) => (
        <div
          key={t.id}
          id={`code-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`code-tab-${t.id}`}
          className="code-panel"
          hidden={tab !== t.id}
        >
          <p className="code-hint">{t.hint}</p>
          <div className="code-editor">
            <JerooEditor
              value={t.id === "main" ? parts.main : parts.methods}
              onChange={t.id === "main" ? onMain : onMethods}
              onRun={() => void run()}
              parse={parse}
              runError={runError}
              playLine={playLine}
              lineMap={t.id === "main" ? mainMap : methodsMap}
              label={t.label}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

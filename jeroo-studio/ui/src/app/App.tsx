import { useEffect, useRef } from "react";
import TitleBar from "../components/TitleBar";
import IslandCanvas from "../components/IslandCanvas";
import PlaybackBar from "../components/PlaybackBar";
import Inspector from "../components/Inspector";
import JerooEditor from "../editor/JerooEditor";
import { useStore } from "../state/store";

export default function App() {
  const s = useStore();
  const lintTimer = useRef<number>(0);
  const playLine = s.timeline && s.pos > 0 ? s.timeline.steps[s.pos - 1]?.line ?? null : null;

  // Lint shortly after typing stops.
  useEffect(() => {
    window.clearTimeout(lintTimer.current);
    lintTimer.current = window.setTimeout(() => void useStore.getState().lint(), 220);
  }, [s.source]);

  // Global keys. Space and arrows only act outside text fields and the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        void st.run();
        return;
      }
      const el = e.target as HTMLElement;
      if (el.closest(".cm-editor") || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = st.timeline;
      const act: Record<string, () => void> = {
        " ": st.toggle,
        ArrowRight: () => st.stepBy(1),
        ArrowLeft: () => st.stepBy(-1),
        Home: () => st.seek(0),
        End: () => st.seek(t?.length ?? 0),
        "[": () => st.setSpeed(st.speedIdx - 1),
        "]": () => st.setSpeed(st.speedIdx + 1),
      };
      const f = act[e.key];
      if (f && !(e.key === " " && el.tagName === "BUTTON")) {
        e.preventDefault();
        f();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="app" data-motion={s.motion}>
      <a href="#island" className="skip-link">
        Skip to island
      </a>
      <TitleBar />
      <main className="workspace">
        <section className="glass editor-pane" aria-label="Code">
          <JerooEditor value={s.source} onChange={s.setSource} onRun={() => void s.run()} parse={s.parse} runError={s.runError} playLine={playLine} />
        </section>
        <section className="stage" aria-label="Island" id="island" tabIndex={-1}>
          <div className="glass island-pane">
            <IslandCanvas />
          </div>
          <PlaybackBar />
        </section>
        <Inspector />
      </main>
      <div id="announcer" className="sr-only" aria-live="polite" role="status">
        {s.announce}
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";
import TitleBar from "../components/TitleBar";
import IslandCanvas from "../components/IslandCanvas";
import PlaybackBar from "../components/PlaybackBar";
import Inspector from "../components/Inspector";
import ProjectBar from "../components/ProjectBar";
import DropZone from "../components/DropZone";
import ExportSheet from "../components/ExportSheet";
import PicturesSheet from "../components/PicturesSheet";
import AnalyzeSheet from "../components/AnalyzeSheet";
import ReviewSheet from "../components/ReviewSheet";
import SettingsSheet from "../components/SettingsSheet";
import ClassroomSheet from "../components/ClassroomSheet";
import AssistSheet from "../components/AssistSheet";
import { useAssist } from "../state/assist";
import Toasts from "../components/Toasts";
import CodePane from "../editor/CodePane";
import { useStore } from "../state/store";
import { shouldAutoCheck, useUpdates } from "../state/updates";

export default function App() {
  const s = useStore();
  const lintTimer = useRef<number>(0);
  const playLine = s.timeline && s.pos > 0 ? s.timeline.steps[s.pos - 1]?.line ?? null : null;

  // Lint shortly after typing stops.
  useEffect(() => void useAssist.getState().loadStatus(), []);
  // Once a day, look for a new version; say so only if there is one.
  useEffect(() => {
    if (!shouldAutoCheck()) return;
    const t = window.setTimeout(async () => {
      const found = await useUpdates.getState().check(true);
      if (found) useStore.getState().toast(`Jeroo Studio ${found.version} is available. Install it from Settings, Updates.`, "ok");
    }, 4000);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    window.clearTimeout(lintTimer.current);
    lintTimer.current = window.setTimeout(() => void useStore.getState().lint(), 220);
  }, [s.source]);

  // Global keys. Space and arrows only act outside text fields and the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        void st.run();
        return;
      }
      if (mod && !e.shiftKey && (e.key === "s" || e.key === "e" || e.key === "o")) {
        e.preventDefault();
        if (e.key === "s") void st.saveProject();
        else if (e.key === "e") st.project ? st.setExportOpen(true) : st.toast("Open some assignments first.");
        else document.querySelector<HTMLButtonElement>('button[title^="Open files"]')?.click();
        return;
      }
      if (st.exportOpen || st.picturesOpen || st.analyzeOpen || st.reviewOpen || st.settingsOpen || useAssist.getState().open) return;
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
    <div className="app" data-motion={s.motion} data-editor={s.editorMode}>
      <a href="#island" className="skip-link">
        Skip to island
      </a>
      <TitleBar />
      <ProjectBar />
      <main className="workspace">
        <section className="glass editor-pane" aria-label="Code">
          <CodePane playLine={playLine} />
        </section>
        <section className="stage" aria-label="Island" id="island" tabIndex={-1}>
          <div className="glass island-pane">
            <IslandCanvas />
          </div>
          <PlaybackBar />
        </section>
        <Inspector />
      </main>
      <DropZone />
      <ExportSheet />
      <PicturesSheet />
      <AnalyzeSheet />
      <ReviewSheet />
      <SettingsSheet />
      <ClassroomSheet />
      <AssistSheet />
      <Toasts />
      <div id="announcer" className="sr-only" aria-live="polite" role="status">
        {s.announce}
      </div>
    </div>
  );
}

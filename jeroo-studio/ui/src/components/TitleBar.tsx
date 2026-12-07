import { useRef } from "react";
import { Download, FolderOpen, FilePlus2, GraduationCap, Play, Loader2, Save, Settings } from "lucide-react";
import { useStore } from "../state/store";
import type { MotionLevel } from "../motion/tokens";
import { inDesktopShell } from "../lib/tauri";
import { filesToInFiles, pickPaths } from "../lib/files";

export default function TitleBar() {
  const s = useStore();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const stale = s.timeline && s.ranSource !== s.source;

  const openFiles = async (asFolder: boolean) => {
    if (inDesktopShell()) return s.importDesktopPaths(await pickPaths(asFolder));
    (asFolder ? folder : files).current?.click();
  };
  const fromInput = async (input: HTMLInputElement | null) => {
    if (!input?.files?.length) return;
    const list = await filesToInFiles([...input.files]);
    input.value = "";
    await s.importInFiles(list);
  };

  return (
    <header className="titlebar">
      <div className="flex items-center gap-2">
        <span className="logo" aria-hidden />
        <h1 className="text-base font-semibold tracking-tight">Jeroo Studio</h1>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <button type="button" className="chip" onClick={() => void openFiles(false)} title="Open files (Ctrl+O): PDFs, maps, code, zip or project">
          {s.importing ? <Loader2 size={15} className="spin" aria-hidden /> : <FilePlus2 size={15} aria-hidden />} Open files
        </button>
        <button type="button" className="chip" onClick={() => void openFiles(true)} title="Open a folder">
          <FolderOpen size={15} aria-hidden /> Open folder
        </button>
        <button type="button" className="chip" onClick={() => void s.saveProject()} disabled={!s.project} title="Save project (Ctrl+S)">
          <Save size={15} aria-hidden /> Save project
        </button>
        <button type="button" className="chip" onClick={() => s.setExportOpen(true)} disabled={!s.project} title="Export (Ctrl+E)">
          <Download size={15} aria-hidden /> Export
        </button>
        <button type="button" className="chip" onClick={() => s.setClassroomOpen(true)} title="Classroom: assignments from a teacher, submit your work, grade submissions">
          <GraduationCap size={15} aria-hidden /> Classroom
        </button>
        <button type="button" className="chip" onClick={() => {
            s.tapSettings();
            s.setSettingsOpen(true);
          }} title="Settings: motion and the optional model assist">
          <Settings size={15} aria-hidden /> Settings
        </button>
        <input ref={files} type="file" multiple hidden accept=".pdf,.jev,.jsc,.zip,.jstudio,.jassign" onChange={() => void fromInput(files.current)} aria-label="Open files" />
        <input
          ref={(el) => {
            folder.current = el;
            el?.setAttribute("webkitdirectory", "");
          }}
          type="file"
          multiple
          hidden
          onChange={() => void fromInput(folder.current)}
          aria-label="Open folder"
        />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <label className="text-sm text-[var(--text-dim)]">
          <span className="sr-only">Motion</span>
          <select
            className="select"
            aria-label="Motion"
            value={s.motionFromSystem ? "system" : s.motion}
            onChange={(e) => s.setMotion(e.target.value as MotionLevel | "system")}
          >
            <option value="system">Motion: system ({s.motionFromSystem ? s.motion : "auto"})</option>
            <option value="full">Motion: full</option>
            <option value="reduced">Motion: reduced</option>
            <option value="off">Motion: off</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-dim)]">
          <input type="checkbox" checked={s.ghosts} onChange={(e) => s.setGhosts(e.target.checked)} /> End ghosts
        </label>
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-dim)]">
          <input type="checkbox" checked={s.showGoal} onChange={(e) => s.setShowGoal(e.target.checked)} /> Goal
        </label>
        <button type="button" className="run-btn" onClick={() => void s.run()} disabled={s.running} title="Run (Ctrl+Enter)">
          {s.running ? <Loader2 size={16} className="spin" aria-hidden /> : <Play size={16} aria-hidden />}
          {stale ? "Run again" : "Run"}
        </button>
      </div>
    </header>
  );
}

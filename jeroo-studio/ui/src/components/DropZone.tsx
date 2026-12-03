import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { useStore } from "../state/store";
import { inDesktopShell } from "../lib/tauri";
import { droppedFiles, filesToInFiles } from "../lib/files";

/** Whole-window drop target. The desktop app receives file paths from
 * Tauri; a browser receives File objects (folders are walked). */
export default function DropZone() {
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    if (inDesktopShell()) {
      let unlisten: (() => void) | undefined;
      void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) =>
        getCurrentWebview()
          .onDragDropEvent((e) => {
            const p = e.payload;
            if (p.type === "enter" || p.type === "over") setOver(true);
            else if (p.type === "leave") setOver(false);
            else if (p.type === "drop") {
              setOver(false);
              void useStore.getState().importDesktopPaths(p.paths);
            }
          })
          .then((u) => (unlisten = u)),
      );
      return () => unlisten?.();
    }
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setOver(true);
    };
    const overFn = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setOver(false);
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const files = await droppedFiles(e.dataTransfer!);
      await useStore.getState().importInFiles(await filesToInFiles(files));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", overFn);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", overFn);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  if (!over) return null;
  return (
    <div className="drop-overlay" aria-hidden>
      <div className="drop-card">
        <Upload size={36} />
        <p className="text-lg font-semibold">Drop to open</p>
        <p className="text-sm text-[var(--text-dim)]">PDFs, .jev maps, .jsc code, an assignments zip, a .jstudio project, or a folder</p>
      </div>
    </div>
  );
}

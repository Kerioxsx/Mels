// Bytes, base64 and the two ways of opening and saving files: native
// dialogs in the desktop app, file inputs and downloads in a browser.
import { invoke } from "@tauri-apps/api/core";
import { inDesktopShell } from "./tauri";
import type { InFile } from "./api";

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

export function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const textToB64 = (t: string) => bytesToB64(new TextEncoder().encode(t));
export const b64ToText = (b: string) => new TextDecoder().decode(b64ToBytes(b));

export async function filesToInFiles(files: Iterable<File>): Promise<InFile[]> {
  const out: InFile[] = [];
  for (const f of files) out.push({ name: f.webkitRelativePath || f.name, data: bytesToB64(new Uint8Array(await f.arrayBuffer())) });
  return out;
}

/** Files from a browser drop, walking dropped folders. */
export async function droppedFiles(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[];
  if (!entries.length) return [...dt.files];
  const out: File[] = [];
  const walk = async (e: FileSystemEntry, depth: number): Promise<void> => {
    if (e.name.startsWith(".") && depth > 0) return;
    if (e.isFile) out.push(await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej)));
    else if (e.isDirectory && depth < 6) {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const c of batch) await walk(c, depth + 1);
      }
    }
  };
  for (const e of entries) await walk(e, 0);
  return out;
}

export type SaveKind = "zip" | "jsc" | "jev" | "jstudio" | "jassign" | "jsubmit" | "csv";
const FILTERS: Record<SaveKind, { name: string; extensions: string[] }> = {
  zip: { name: "Assignments zip", extensions: ["zip"] },
  jsc: { name: "Jeroo code", extensions: ["jsc"] },
  jev: { name: "Jeroo island", extensions: ["jev"] },
  jstudio: { name: "Jeroo Studio project", extensions: ["jstudio"] },
  jassign: { name: "Jeroo assignment", extensions: ["jassign"] },
  jsubmit: { name: "Jeroo submission", extensions: ["jsubmit"] },
  csv: { name: "Spreadsheet (CSV)", extensions: ["csv"] },
};

/** Save bytes: a native save dialog in the app, a download in a browser.
 * Returns where it went, or null if the user cancelled. */
export async function saveBytes(defaultName: string, b64: string, kind: SaveKind): Promise<string | null> {
  if (inDesktopShell()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: defaultName, filters: [FILTERS[kind]] });
    if (!path) return null;
    await invoke("write_file", { path, data: b64 });
    return path;
  }
  const blob = new Blob([b64ToBytes(b64) as BlobPart]);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return defaultName;
}

/** Desktop: pick files or a folder with the native dialog; returns paths. */
export async function pickPaths(folder: boolean): Promise<string[]> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({
    multiple: !folder,
    directory: folder,
    filters: folder ? undefined : [{ name: "Assignments", extensions: ["pdf", "jev", "jsc", "zip", "jstudio", "jassign"] }],
  });
  if (!r) return [];
  return Array.isArray(r) ? r : [r];
}

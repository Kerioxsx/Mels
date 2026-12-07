// In-app updates (desktop only): ask GitHub for the latest release
// (latest.json), download the signed installer, install it and restart.
// The updater refuses anything not signed with the app's own key.
import { create } from "zustand";
import { inDesktopShell } from "../lib/tauri";

type Found = { version: string; date?: string; notes?: string };
type Phase = "idle" | "checking" | "none" | "available" | "downloading" | "installing" | "error";

type Updates = {
  phase: Phase;
  current: string | null;
  found: Found | null;
  /** Bytes downloaded and total (when the server says). */
  got: number;
  total: number | null;
  error: string | null;
  /** Check now. `quiet` (at start): no message unless an update exists. */
  check: (quiet?: boolean) => Promise<Found | null>;
  install: () => Promise<void>;
};

// The Update object from the plugin, kept outside the store (not plain data).
let pending: { downloadAndInstall: (cb: (e: DownloadEvent) => void) => Promise<void> } | null = null;
type DownloadEvent = { event: "Started"; data: { contentLength?: number } } | { event: "Progress"; data: { chunkLength: number } } | { event: "Finished" };

const CHECKED_KEY = "jeroo.updateChecked";
const DAY = 24 * 60 * 60 * 1000;

/** Check at most once a day on start (failures are silent: offline is fine). */
export function shouldAutoCheck(now = Date.now()): boolean {
  if (!inDesktopShell()) return false;
  try {
    const last = Number(localStorage.getItem(CHECKED_KEY) ?? 0);
    if (now - last < DAY) return false;
    localStorage.setItem(CHECKED_KEY, String(now));
  } catch {
    /* storage unavailable: check anyway */
  }
  return true;
}

export const useUpdates = create<Updates>((set, get) => ({
  phase: "idle",
  current: null,
  found: null,
  got: 0,
  total: null,
  error: null,

  check: async (quiet = false) => {
    if (!inDesktopShell()) {
      set({ phase: "error", error: "Updates work in the desktop app." });
      return null;
    }
    if (!quiet) set({ phase: "checking", error: null });
    try {
      const [{ check }, { getVersion }] = await Promise.all([import("@tauri-apps/plugin-updater"), import("@tauri-apps/api/app")]);
      const current = await getVersion();
      const u = await check();
      if (!u) {
        set({ phase: quiet ? get().phase : "none", current, found: null });
        return null;
      }
      pending = u as unknown as typeof pending;
      const found = { version: u.version, date: u.date ?? undefined, notes: u.body ?? undefined };
      set({ phase: "available", current, found });
      return found;
    } catch (e) {
      if (!quiet) set({ phase: "error", error: String(e instanceof Error ? e.message : e) });
      return null;
    }
  },

  install: async () => {
    if (!pending) return;
    set({ phase: "downloading", got: 0, total: null, error: null });
    try {
      await pending.downloadAndInstall((e) => {
        if (e.event === "Started") set({ total: e.data.contentLength ?? null });
        else if (e.event === "Progress") set({ got: get().got + e.data.chunkLength });
        else set({ phase: "installing" });
      });
      // On Windows the installer closes the app itself; elsewhere restart.
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      set({ phase: "error", error: String(e instanceof Error ? e.message : e) });
    }
  },
}));

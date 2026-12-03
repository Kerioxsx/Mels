// Typed wrappers over Tauri commands. Outside the desktop shell (plain
// browser, UI tests) calls fail with a clear message instead of hanging.
import { invoke } from "@tauri-apps/api/core";

export type PingResult = { version: string; capabilities: string[]; python?: string };
export type CoreInfo = { version: string };

export const inDesktopShell = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inDesktopShell()) throw new Error("Not running inside the Jeroo Studio desktop app.");
  return invoke<T>(cmd, args);
}

export const enginePing = () => call<PingResult>("engine_ping");
export const coreInfo = () => call<CoreInfo>("core_info");

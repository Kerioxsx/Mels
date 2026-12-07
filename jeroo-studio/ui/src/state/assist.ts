// Optional model assist (docs/PLAN.md §7.10). Off by default. Every ask is
// previewed first; sending needs the preview's digest, so what is sent is
// what was shown. Answers are suggestions the user picks from.
import { create } from "zustand";
import {
  assistAccept, assistClearKey, assistPreview, assistRun, assistSetKey, assistSettings, assistStatus,
  type AssistAsk, type AssistPreview, type AssistStatus, type Suggestions,
} from "../lib/api";
import { activeAssignment, useStore } from "./store";

type AssistState = {
  status: AssistStatus | null;
  statusError: string | null;
  open: boolean;
  ask: AssistAsk | null;
  preview: AssistPreview | null;
  result: Suggestions | null;
  busy: "preview" | "send" | "accept" | null;
  error: string | null;

  loadStatus: () => Promise<void>;
  setEnabled: (on: boolean) => Promise<void>;
  setModel: (model: string) => Promise<void>;
  saveKey: (key: string) => Promise<boolean>;
  clearKey: () => Promise<void>;
  /** Open the sheet on an ask and build its preview. */
  start: (ask: AssistAsk) => Promise<void>;
  send: () => Promise<void>;
  accept: (rules: string[], goal: boolean) => Promise<void>;
  close: () => void;
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useAssist = create<AssistState>((set, get) => ({
  status: null,
  statusError: null,
  open: false,
  ask: null,
  preview: null,
  result: null,
  busy: null,
  error: null,

  loadStatus: async () => {
    try {
      set({ status: await assistStatus(), statusError: null });
    } catch (e) {
      set({ statusError: msg(e) });
    }
  },
  setEnabled: async (enabled) => {
    const before = get().status;
    if (before) set({ status: { ...before, enabled } });
    try {
      set({ status: await assistSettings({ enabled }), statusError: null });
    } catch (e) {
      set({ status: before, statusError: msg(e) });
    }
  },
  setModel: async (model) => {
    try {
      set({ status: await assistSettings({ model }), statusError: null });
    } catch (e) {
      set({ statusError: msg(e) });
    }
  },
  saveKey: async (key) => {
    try {
      set({ status: await assistSetKey(key), statusError: null });
      return true;
    } catch (e) {
      set({ statusError: msg(e) });
      return false;
    }
  },
  clearKey: async () => {
    try {
      set({ status: await assistClearKey(), statusError: null });
    } catch (e) {
      set({ statusError: msg(e) });
    }
  },

  start: async (ask) => {
    const a = activeAssignment(useStore.getState());
    set({ open: true, ask, preview: null, result: null, error: null, busy: "preview" });
    void get().loadStatus();
    if (!a) return set({ busy: null, error: "Pick an assignment first." });
    try {
      set({ preview: await assistPreview(a, ask), busy: null });
    } catch (e) {
      set({ busy: null, error: msg(e) });
    }
  },
  send: async () => {
    const { ask, preview } = get();
    const a = activeAssignment(useStore.getState());
    if (!ask || !preview || !a) return;
    set({ busy: "send", error: null });
    try {
      set({ result: await assistRun(a, ask, preview.digest), busy: null });
    } catch (e) {
      set({ busy: null, error: msg(e) });
    }
  },
  accept: async (rules, goal) => {
    const { result } = get();
    const st = useStore.getState();
    const a = activeAssignment(st);
    if (!result || !a) return;
    set({ busy: "accept", error: null });
    try {
      const r = await assistAccept(a, result, rules, goal);
      st.replaceActive(r.assignment);
      const bits = [
        rules.length ? `${rules.length} suggested rule${rules.length === 1 ? "" : "s"} added; confirm each against the PDF` : "",
        goal ? "the suggested goal is now yours" : "",
      ].filter(Boolean);
      st.toast(bits.length ? `${bits.join("; ")}.` : "Nothing added.", bits.length ? "info" : undefined);
      set({ busy: null, open: false });
    } catch (e) {
      set({ busy: null, error: msg(e) });
    }
  },
  close: () => set({ open: false }),
}));

import { useEffect, useRef } from "react";

/** Modal dialog behaviour: focus moves in, Tab stays inside, Escape closes,
 * focus returns to where it was. */
export function useDialog(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>("[data-autofocus], button")?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      // Only the dialog on top answers (one sheet can open another).
      const backs = document.querySelectorAll(".sheet-backdrop");
      if (ref.current && backs.length && backs[backs.length - 1] !== ref.current.parentElement) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "Tab" && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>("button, input, select, summary, [tabindex]")].filter(
          (x) => !x.hasAttribute("disabled") && x.tabIndex >= 0,
        );
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      back?.focus?.();
    };
  }, [open, close]);
  return ref;
}

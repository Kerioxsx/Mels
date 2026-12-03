import { X } from "lucide-react";
import { useStore } from "../state/store";

export default function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`} role={t.tone === "bad" ? "alert" : "status"}>
          <div className="min-w-0 flex-1">
            <p>{t.text}</p>
            {t.detail && t.detail.length > 0 && (
              <details>
                <summary className="text-xs text-[var(--text-dim)]">details ({t.detail.length})</summary>
                <ul className="mt-1 max-h-40 overflow-auto text-xs text-[var(--text-dim)]">
                  {t.detail.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

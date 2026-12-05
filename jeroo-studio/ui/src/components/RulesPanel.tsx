import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { activeAssignment, useStore } from "../state/store";
import type { CheckStatus, Rule } from "../lib/api";

/** Same wording as jeroo_core::rules::describe. */
export function describeRule(r: Rule): string {
  const v = r.value as Record<string, unknown> | string | number[] | null;
  const obj = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const max = Number(obj.max ?? 0);
  switch (r.kind) {
    case "max_uses":
      return max === 0 ? `No ${obj.item}` : `At most ${max} ${obj.item}`;
    case "ban_construct":
      return `No ${v}`;
    case "require_construct":
      return `Uses ${v}`;
    case "single_loop_entry":
      return "The loop starts only once";
    case "start_end_positions":
      return "Starts and stops where the pictures show";
    case "stop_at_end":
      return "Stops when the goal is reached";
    case "same_code_all_maps":
      return "Same code works on every map";
    case "pick_at":
    case "plant_at": {
      const [r0, c0] = Array.isArray(v) ? v : [0, 0];
      return `${r.kind === "pick_at" ? "Picks" : "Plants"} the flower at (${r0}, ${c0})`;
    }
    case "map_files":
      return `Maps: ${(Array.isArray(v) ? v : []).join(", ")}`;
    case "max_lines_main":
      return `Main has at most ${max} lines`;
    case "max_lines_method":
      return `Each method has at most ${max} lines`;
    case "required_method_name":
      return `Has a method named ${v}`;
    case "flower_budget":
      return `Uses at most ${max} flowers`;
    case "max_jeroos":
      return `At most ${max} Jeroos`;
    default:
      return r.source_text || "Custom rule";
  }
}

/** What the edit field changes for a rule, if anything. */
function editable(r: Rule): { label: string; get: () => string; set: (s: string) => unknown } | null {
  const v = r.value as Record<string, unknown>;
  if (v && typeof v === "object" && !Array.isArray(v) && "max" in v)
    return { label: "Maximum", get: () => String(v.max), set: (s) => ({ ...v, max: Math.max(0, parseInt(s, 10) || 0) }) };
  if (r.kind === "required_method_name") return { label: "Method name", get: () => String(r.value), set: (s) => s.trim() };
  if (r.kind === "pick_at" || r.kind === "plant_at") {
    const a = Array.isArray(r.value) ? (r.value as number[]) : [0, 0];
    return {
      label: "Row, column",
      get: () => `${a[0]}, ${a[1]}`,
      set: (s) => s.split(",").map((x) => Math.min(23, Math.max(0, parseInt(x, 10) || 0))).slice(0, 2),
    };
  }
  return null;
}

const MARK: Record<CheckStatus, string> = { pass: "✓", warn: "!", fail: "✗", skip: "–" };

export default function RulesPanel() {
  const a = useStore((s) => activeAssignment(s));
  const report = useStore((s) => (s.active ? s.reports[s.active] : undefined));
  const editRules = useStore((s) => s.editRules);
  if (!a) return null;
  const rules = a.rules ?? [];
  if (!rules.length && !a.rules_note) return null;
  const tiers = [...new Set(rules.map((r) => r.tier).filter((t): t is number => t != null))].sort((x, y) => x - y);
  const target = a.target_tier ?? (tiers.length ? tiers[tiers.length - 1] : null);
  const unconfirmed = rules.filter((r) => !r.confirmed && (r.tier == null || target == null || r.tier <= target)).length;
  const statusOf = (r: Rule) => (report && report !== "checking" ? report.checks.find((c) => c.id === `rule:${r.id}`) : undefined);

  return (
    <section className="rules" aria-label={`Rules for ${a.name}`}>
      <div className="rules-head">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-dim)]">Rules</h3>
        {tiers.length > 0 && (
          <label className="tier-pick">
            <span className="sr-only">Aim for</span>
            <select value={target ?? ""} onChange={(e) => editRules((r) => r, Number(e.target.value))} aria-label="Credit tier to aim for">
              {tiers.map((t) => (
                <option key={t} value={t}>
                  {t}% credit
                </option>
              ))}
            </select>
          </label>
        )}
        {unconfirmed > 0 && (
          <button type="button" className="btn-mini" onClick={() => editRules((rs) => rs.map((r) => ({ ...r, confirmed: true })))}>
            Confirm all
          </button>
        )}
      </div>
      {a.rules_note && <p className="text-xs text-[var(--warn)]">{a.rules_note}</p>}
      {unconfirmed > 0 && (
        <p className="text-xs text-[var(--text-dim)]">
          {unconfirmed} rule{unconfirmed === 1 ? "" : "s"} to confirm. Read each one against the PDF before export.
        </p>
      )}
      <ul>
        {rules.map((r) => (
          <RuleChip
            key={r.id}
            rule={r}
            inactive={r.tier != null && target != null && r.tier > target}
            check={statusOf(r)}
            onChange={(next) => editRules((rs) => rs.map((x) => (x.id === r.id ? next : x)))}
            onDelete={() => editRules((rs) => rs.filter((x) => x.id !== r.id))}
          />
        ))}
      </ul>
    </section>
  );
}

function RuleChip({
  rule: r,
  inactive,
  check,
  onChange,
  onDelete,
}: {
  rule: Rule;
  inactive: boolean;
  check?: { status: CheckStatus; detail?: string };
  onChange: (r: Rule) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const ed = editable(r);
  const [draft, setDraft] = useState("");
  const label = describeRule(r);
  const low = r.confidence < 0.6;
  const state = inactive ? "inactive" : r.confirmed ? "confirmed" : "pending";

  return (
    <li className="rule-chip" data-state={state} data-low={low || undefined}>
      <div className="rule-row">
        {check && !inactive && r.confirmed && (
          <span className={`rule-mark mini-${check.status}`} title={check.detail} aria-label={`${check.status}: ${check.detail ?? ""}`}>
            {MARK[check.status]}
          </span>
        )}
        <span className="rule-text">
          {editing && ed ? (
            <form
              className="rule-edit"
              onSubmit={(e) => {
                e.preventDefault();
                onChange({ ...r, value: ed.set(draft), confirmed: true });
                setEditing(false);
              }}
            >
              <label>
                <span className="sr-only">{ed.label}</span>
                <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`${ed.label} for ${label}`} onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
              </label>
              <button type="submit" className="icon-mini" aria-label="Save">
                <Check size={13} aria-hidden />
              </button>
              <button type="button" className="icon-mini" aria-label="Cancel" onClick={() => setEditing(false)}>
                <X size={13} aria-hidden />
              </button>
            </form>
          ) : (
            label
          )}
          {r.tier != null && <span className="rule-badge">{r.tier}%</span>}
          {r.provenance === "llm" && <span className="rule-badge rule-badge-llm" title="Suggested by the model assist">model</span>}
          {!r.confirmed && <span className={`rule-badge ${low ? "rule-badge-low" : ""}`} title="How sure the reader is">{Math.round(r.confidence * 100)}% sure</span>}
        </span>
        <span className="rule-actions">
          <button
            type="button"
            className="icon-mini"
            aria-pressed={r.confirmed}
            aria-label={r.confirmed ? `Unconfirm: ${label}` : `Confirm: ${label}`}
            onClick={() => onChange({ ...r, confirmed: !r.confirmed })}
          >
            <Check size={13} aria-hidden />
          </button>
          {ed && (
            <button type="button" className="icon-mini" aria-label={`Edit: ${label}`} onClick={() => (setDraft(ed.get()), setEditing(true))}>
              <Pencil size={12} aria-hidden />
            </button>
          )}
          <button type="button" className="icon-mini" aria-label={`Delete: ${label}`} onClick={onDelete}>
            <Trash2 size={12} aria-hidden />
          </button>
        </span>
      </div>
      {r.source_text && (
        <p className="rule-source">
          {r.page != null && <span className="mono">p{r.page} </span>}“{r.source_text}”
        </p>
      )}
      {check && check.status === "fail" && r.confirmed && !inactive && <p className="rule-fail">{check.detail}</p>}
    </li>
  );
}

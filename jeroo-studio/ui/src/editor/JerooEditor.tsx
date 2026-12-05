// CodeMirror 6 editor for .jsc source. Errors come from the Rust parser
// (via parse_jsc); the line being played back is highlighted.
import { useEffect, useRef } from "react";
import { EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration, EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter,
  keymap, lineNumbers, type DecorationSet,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { linter, lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { jeroo } from "./jerooLang";
import type { ParseReply } from "../lib/api";

const setPlayLine = StateEffect.define<number | null>();
const playLineDeco = Decoration.line({ class: "cm-play-line" });
const playLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects)
      if (e.is(setPlayLine)) {
        const n = e.value;
        deco = n && n <= tr.state.doc.lines ? Decoration.set([playLineDeco.range(tr.state.doc.line(n).from)]) : Decoration.none;
      }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function diagnosticsFor(state: EditorState, parse: ParseReply | null, runError: { line: number | null; message: string } | null): Diagnostic[] {
  const out: Diagnostic[] = [];
  const doc = state.doc;
  const lineRange = (n: number) => {
    const l = doc.line(Math.max(1, Math.min(doc.lines, n)));
    return { from: l.from, to: Math.max(l.from, l.to) };
  };
  if (parse?.error) {
    const { line, col } = parse.error.span;
    const l = doc.line(Math.max(1, Math.min(doc.lines, line)));
    // Errors at the end of a line (a missing colon) mark the whole line.
    let from = Math.min(l.to, l.from + Math.max(0, col - 1));
    if (from >= l.to) from = l.from;
    out.push({ from, to: l.to, severity: "error", message: parse.error.message, source: "Jeroo" });
  } else if (runError?.line) {
    out.push({ ...lineRange(runError.line), severity: "error", message: runError.message, source: "Run" });
  }
  for (const n of parse?.comment_lines ?? [])
    out.push({ ...lineRange(n), severity: "info", message: "Comments are removed when the program is saved as .jsc.", source: "Format" });
  for (const n of parse?.odd_indent_lines ?? [])
    out.push({ ...lineRange(n), severity: "warning", message: "Indent with 4 spaces per level.", source: "Format" });
  return out;
}

type Props = {
  value: string;
  onChange: (v: string) => void;
  onRun: () => void;
  parse: ParseReply | null;
  runError: { line: number | null; message: string } | null;
  playLine: number | null;
};

export default function JerooEditor({ value, onChange, onRun, parse, runError, playLine: line }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, onRun });
  cb.current = { onChange, onRun };

  useEffect(() => {
    const exts: Extension[] = [
      lineNumbers(),
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      highlightActiveLine(),
      jeroo(),
      EditorState.tabSize.of(4),
      lintGutter(),
      linter(null),
      playLine,
      keymap.of([
        { key: "Mod-Enter", run: () => (cb.current.onRun(), true) },
        // Tab indents; Escape then Tab leaves the editor (CodeMirror's focus escape).
        { key: "Tab", run: indentMore, shift: indentLess },
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      EditorView.updateListener.of((u) => u.docChanged && cb.current.onChange(u.state.doc.toString())),
      // tabindex makes the editable area count as the scroller's focusable content.
      EditorView.contentAttributes.of({ tabindex: "0", "aria-label": "Jeroo program", spellcheck: "false", autocorrect: "off", autocapitalize: "off" }),
    ];
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: value, extensions: exts }) });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // External loads replace the document.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const v = view.current;
    if (v) v.dispatch(setDiagnostics(v.state, diagnosticsFor(v.state, parse, runError)));
  }, [parse, runError]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const effects: StateEffect<unknown>[] = [setPlayLine.of(line)];
    if (line && line <= v.state.doc.lines) effects.push(EditorView.scrollIntoView(v.state.doc.line(line).from, { y: "nearest" }));
    v.dispatch({ effects });
  }, [line]);

  return <div ref={host} className="jeroo-editor h-full" />;
}

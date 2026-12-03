// Highlighting for Jeroo's Python flavour. A small stream tokenizer is
// enough: the real parser (Rust) supplies errors through the linter.
import { HighlightStyle, StreamLanguage, syntaxHighlighting, indentUnit } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import type { Extension } from "@codemirror/state";

const KEYWORDS = new Set(["def", "if", "elif", "else", "while", "and", "or", "not", "self"]);
const ACTIONS = new Set(["hop", "turn", "pick", "plant", "toss", "give"]);
const SENSORS = new Set(["hasFlower", "isFacing", "isFlower", "isNet", "isWater", "isJeroo", "isClear"]);
const CONSTS = new Set(["NORTH", "EAST", "SOUTH", "WEST", "LEFT", "RIGHT", "AHEAD", "HERE"]);

export const jerooLanguage = StreamLanguage.define<{ afterDef: boolean }>({
  name: "jeroo",
  startState: () => ({ afterDef: false }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (stream.sol() && stream.match(/^@(PYTHON|@)\s*$/)) return "marker";
    if (stream.match(/^#.*/)) return "comment";
    if (stream.match(/^\d+/)) return "number";
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_]*/)) {
      const w = stream.current();
      if (state.afterDef) {
        state.afterDef = false;
        return "methodDef";
      }
      if (w === "def") state.afterDef = true;
      if (KEYWORDS.has(w)) return "keyword";
      if (w === "Jeroo") return "typeName";
      if (ACTIONS.has(w)) return "action";
      if (SENSORS.has(w)) return "sensor";
      if (CONSTS.has(w)) return "constant";
      return "variableName";
    }
    if (stream.match(/^[()=:.,]/)) return "punctuation";
    stream.next();
    return "invalid";
  },
  tokenTable: {
    marker: t.meta,
    methodDef: t.definition(t.function(t.variableName)),
    action: t.function(t.variableName),
    sensor: t.propertyName,
    constant: t.atom,
  },
  languageData: { indentOnInput: /^\s*(elif|else)\b/ },
});

const style = HighlightStyle.define([
  { tag: t.keyword, color: "var(--code-keyword)", fontWeight: "600" },
  { tag: t.meta, color: "var(--code-meta)", fontWeight: "700" },
  { tag: t.comment, color: "var(--code-comment)", fontStyle: "italic" },
  { tag: t.number, color: "var(--code-number)" },
  { tag: t.typeName, color: "var(--code-type)", fontWeight: "600" },
  { tag: t.function(t.variableName), color: "var(--code-action)" },
  { tag: t.definition(t.function(t.variableName)), color: "var(--code-def)", fontWeight: "600" },
  { tag: t.propertyName, color: "var(--code-sensor)" },
  { tag: t.atom, color: "var(--code-const)" },
  { tag: t.invalid, color: "var(--bad)", textDecoration: "underline wavy" },
]);

export const jeroo = (): Extension => [jerooLanguage, syntaxHighlighting(style), indentUnit.of("    ")];

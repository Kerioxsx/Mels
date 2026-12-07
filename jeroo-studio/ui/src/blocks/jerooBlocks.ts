// Jeroo blocks for Blockly: definitions, blocks -> native .jsc code, and a
// syntax tree (from the Rust parser) -> blocks. Code is the source of truth;
// blocks are another way to edit it.
import * as BlocklyNS from "blockly/core";

// Node (the round-trip test) loads Blockly as CommonJS behind `default`.
const Blockly: typeof BlocklyNS = (Reflect.get(BlocklyNS, "default") as typeof BlocklyNS | undefined) ?? BlocklyNS;

// ---------- syntax tree types (jeroo_core::ast, as serde writes them) ----------
type Dir = "NORTH" | "EAST" | "SOUTH" | "WEST";
type Rel = "AHEAD" | "LEFT" | "RIGHT" | "HERE";
type Target = "self_ref" | { var: string };
type Sensor =
  | { sensor: "has_flower" }
  | { sensor: "is_facing"; arg: Dir }
  | { sensor: "is_flower" | "is_net" | "is_water" | "is_jeroo" | "is_clear"; arg: Rel };
type Cond =
  | { op: "not"; inner: Cond }
  | { op: "and" | "or"; left: Cond; right: Cond }
  | { op: "sense"; target: Target; sensor: Sensor };
type Action =
  | { action: "hop"; n: number | null }
  | { action: "turn"; dir: Rel }
  | { action: "pick" | "plant" | "toss" }
  | { action: "give"; dir: Rel }
  | { action: "call"; method: string };
type Stmt =
  | { stmt: "create"; var: string; ctor: { row: number; col: number; dir: Dir; flowers: number }; line: number }
  | { stmt: "do"; target: Target; action: Action; line: number }
  | { stmt: "if"; branches: { cond: Cond; body: Stmt[]; line: number }[]; else_body: Stmt[] | null }
  | { stmt: "while"; cond: Cond; body: Stmt[]; line: number };
export type Program = { methods: { name: string; body: Stmt[] }[]; main: Stmt[] };

// ---------- colors (Jeroo-ish, readable in light and dark) ----------
const HUE = { main: 230, method: 290, jeroo: 35, action: 160, sense: 200, logic: 260, control: 120 };

const COMPASS: [string, Dir][] = [["EAST", "EAST"], ["NORTH", "NORTH"], ["SOUTH", "SOUTH"], ["WEST", "WEST"]];
const TURN: [string, Rel][] = [["LEFT", "LEFT"], ["RIGHT", "RIGHT"]];
const AROUND: [string, Rel][] = [["AHEAD", "AHEAD"], ["LEFT", "LEFT"], ["RIGHT", "RIGHT"]];
const AROUND_HERE: [string, Rel][] = [["AHEAD", "AHEAD"], ["LEFT", "LEFT"], ["RIGHT", "RIGHT"], ["HERE", "HERE"]];
const SENSORS: [string, string][] = [
  ["is clear", "isClear"],
  ["is a flower", "isFlower"],
  ["is a net", "isNet"],
  ["is water", "isWater"],
  ["is a Jeroo", "isJeroo"],
];
const SENSOR_OF: Record<string, string> = { is_clear: "isClear", is_flower: "isFlower", is_net: "isNet", is_water: "isWater", is_jeroo: "isJeroo" };

// Names the dropdowns must accept while a program is being loaded.
const known = { jeroos: new Set<string>(), methods: new Set<string>() };

function jerooNames(ws: BlocklyNS.Workspace | null): string[] {
  const names = new Set(known.jeroos);
  for (const b of ws?.getBlocksByType("jeroo_create", false) ?? []) names.add(String(b.getFieldValue("NAME")));
  return [...names].filter(Boolean);
}
function methodNames(ws: BlocklyNS.Workspace | null): string[] {
  const names = new Set(known.methods);
  for (const b of ws?.getBlocksByType("jeroo_method", false) ?? []) names.add(String(b.getFieldValue("NAME")));
  return [...names].filter(Boolean);
}

function whoOptions(this: BlocklyNS.FieldDropdown): BlocklyNS.MenuOption[] {
  const ws = this.getSourceBlock()?.workspace ?? null;
  const opts: BlocklyNS.MenuOption[] = [["this Jeroo", "self"]];
  for (const n of jerooNames(ws)) opts.push([n, n]);
  const v = this.getValue();
  if (v && !opts.some((o) => o[1] === v)) opts.push([String(v), String(v)]);
  return opts;
}
function methodOptions(this: BlocklyNS.FieldDropdown): BlocklyNS.MenuOption[] {
  const ws = this.getSourceBlock()?.workspace ?? null;
  const names = methodNames(ws);
  const v = this.getValue();
  if (v && !names.includes(String(v))) names.push(String(v));
  return names.length ? names.map((n) => [n, n] as BlocklyNS.MenuOption) : [["(make a Jeroo method first)", ""]];
}

let defined = false;
export function defineJerooBlocks() {
  if (defined) return;
  defined = true;
  Blockly.common.defineBlocksWithJsonArray([
    {
      type: "jeroo_main",
      message0: "Main method %1 %2",
      args0: [{ type: "input_dummy" }, { type: "input_statement", name: "BODY" }],
      colour: HUE.main,
      tooltip: "Runs when you press Run. Create your Jeroos here and tell them what to do.",
      deletable: false,
    },
    {
      type: "jeroo_method",
      message0: "Jeroo method %1 %2 %3",
      args0: [{ type: "field_input", name: "NAME", text: "myMethod", spellcheck: false }, { type: "input_dummy" }, { type: "input_statement", name: "BODY" }],
      colour: HUE.method,
      tooltip: "A new move every Jeroo learns. Use it with the 'do method' block.",
    },
    {
      type: "jeroo_create",
      message0: "new Jeroo %1 at row %2 column %3 facing %4 with %5 flowers",
      args0: [
        { type: "field_input", name: "NAME", text: "jeroo", spellcheck: false },
        { type: "field_number", name: "ROW", value: 0, min: 0, precision: 1 },
        { type: "field_number", name: "COL", value: 0, min: 0, precision: 1 },
        { type: "field_dropdown", name: "DIR", options: COMPASS },
        { type: "field_number", name: "FLOWERS", value: 0, min: 0, precision: 1 },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: HUE.jeroo,
      tooltip: "Row first, then column. Row 0 is the top, column 0 is the left edge.",
    },
    ...[
      { type: "jeroo_hop", message0: "%1 hop %2 times", args: [{ type: "field_number", name: "N", value: 1, min: 1, precision: 1 }], tooltip: "Move forward." },
      { type: "jeroo_turn", message0: "%1 turn %2", args: [{ type: "field_dropdown", name: "DIR", options: TURN }], tooltip: "Turn left or right." },
      { type: "jeroo_pick", message0: "%1 pick a flower", args: [], tooltip: "Pick the flower here." },
      { type: "jeroo_plant", message0: "%1 plant a flower", args: [], tooltip: "Plant a flower here." },
      { type: "jeroo_toss", message0: "%1 toss a flower", args: [], tooltip: "Toss a flower ahead (it disables a net)." },
      { type: "jeroo_give", message0: "%1 give a flower %2", args: [{ type: "field_dropdown", name: "DIR", options: AROUND }], tooltip: "Give a flower to the Jeroo next to it." },
    ].map((b) => ({
      type: b.type,
      message0: b.message0,
      args0: [{ type: "input_dummy", name: "WHO_SLOT" }, ...b.args],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: HUE.action,
      tooltip: b.tooltip,
      extensions: ["jeroo_who"],
    })),
    {
      type: "jeroo_call",
      message0: "%1 do method %2",
      args0: [{ type: "input_dummy", name: "WHO_SLOT" }, { type: "input_dummy", name: "METHOD_SLOT" }],
      inputsInline: true,
      previousStatement: null,
      nextStatement: null,
      colour: HUE.method,
      tooltip: "Do one of your Jeroo methods.",
      extensions: ["jeroo_who", "jeroo_method_pick"],
    },
    {
      type: "jeroo_sense",
      message0: "%1 %2 %3 ?",
      args0: [{ type: "input_dummy", name: "WHO_SLOT" }, { type: "field_dropdown", name: "SENSOR", options: SENSORS }, { type: "field_dropdown", name: "REL", options: AROUND_HERE }],
      inputsInline: true,
      output: "Boolean",
      colour: HUE.sense,
      tooltip: "Look at a cell next to the Jeroo (or HERE, its own cell).",
      extensions: ["jeroo_who"],
    },
    {
      type: "jeroo_facing",
      message0: "%1 is facing %2 ?",
      args0: [{ type: "input_dummy", name: "WHO_SLOT" }, { type: "field_dropdown", name: "DIR", options: COMPASS }],
      inputsInline: true,
      output: "Boolean",
      colour: HUE.sense,
      extensions: ["jeroo_who"],
    },
    {
      type: "jeroo_has_flower",
      message0: "%1 has a flower ?",
      args0: [{ type: "input_dummy", name: "WHO_SLOT" }],
      inputsInline: true,
      output: "Boolean",
      colour: HUE.sense,
      tooltip: "Is the Jeroo holding at least one flower?",
      extensions: ["jeroo_who"],
    },
    { type: "jeroo_not", message0: "not %1", args0: [{ type: "input_value", name: "A", check: "Boolean" }], output: "Boolean", colour: HUE.logic },
    {
      type: "jeroo_and",
      message0: "%1 and %2",
      args0: [{ type: "input_value", name: "A", check: "Boolean" }, { type: "input_value", name: "B", check: "Boolean" }],
      inputsInline: true,
      output: "Boolean",
      colour: HUE.logic,
    },
    {
      type: "jeroo_or",
      message0: "%1 or %2",
      args0: [{ type: "input_value", name: "A", check: "Boolean" }, { type: "input_value", name: "B", check: "Boolean" }],
      inputsInline: true,
      output: "Boolean",
      colour: HUE.logic,
    },
    {
      type: "jeroo_if",
      message0: "if %1 %2",
      args0: [{ type: "input_value", name: "COND", check: "Boolean" }, { type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE.control,
    },
    {
      type: "jeroo_if_else",
      message0: "if %1 %2 else %3",
      args0: [{ type: "input_value", name: "COND", check: "Boolean" }, { type: "input_statement", name: "DO" }, { type: "input_statement", name: "ELSE" }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE.control,
      tooltip: "Put another 'if' alone in 'else' to make an elif.",
    },
    {
      type: "jeroo_while",
      message0: "while %1 %2",
      args0: [{ type: "input_value", name: "COND", check: "Boolean" }, { type: "input_statement", name: "DO" }],
      previousStatement: null,
      nextStatement: null,
      colour: HUE.control,
      tooltip: "Repeat while the condition is true.",
    },
  ]);
}

// Dynamic dropdowns (Jeroo names, method names) are added by extensions,
// since JSON block definitions cannot name a menu function.
let extensionsDone = false;
export function registerExtensions() {
  if (extensionsDone) return;
  extensionsDone = true;
  Blockly.Extensions.register("jeroo_who", function (this: BlocklyNS.Block) {
    this.getInput("WHO_SLOT")!.appendField(new Blockly.FieldDropdown(whoOptions), "WHO");
  });
  Blockly.Extensions.register("jeroo_method_pick", function (this: BlocklyNS.Block) {
    this.getInput("METHOD_SLOT")!.appendField(new Blockly.FieldDropdown(methodOptions), "METHOD");
  });
}

export function setup() {
  registerExtensions();
  defineJerooBlocks();
}

// ---------- toolbox ----------
const who = (type: string, extra: Record<string, unknown> = {}) => ({ kind: "block", type, fields: { WHO: "self", ...extra } });
export const TOOLBOX = {
  kind: "categoryToolbox",
  contents: [
    { kind: "category", name: "Jeroos", colour: String(HUE.jeroo), contents: [{ kind: "block", type: "jeroo_create" }] },
    {
      kind: "category",
      name: "Actions",
      colour: String(HUE.action),
      contents: ["jeroo_hop", "jeroo_turn", "jeroo_pick", "jeroo_plant", "jeroo_toss", "jeroo_give"].map((t) => who(t)),
    },
    {
      kind: "category",
      name: "Sensors",
      colour: String(HUE.sense),
      contents: [who("jeroo_sense"), who("jeroo_facing"), who("jeroo_has_flower"), { kind: "block", type: "jeroo_not" }, { kind: "block", type: "jeroo_and" }, { kind: "block", type: "jeroo_or" }],
    },
    {
      kind: "category",
      name: "If and while",
      colour: String(HUE.control),
      contents: [{ kind: "block", type: "jeroo_if" }, { kind: "block", type: "jeroo_if_else" }, { kind: "block", type: "jeroo_while" }],
    },
    { kind: "category", name: "Methods", colour: String(HUE.method), contents: [{ kind: "block", type: "jeroo_method" }, who("jeroo_call")] },
  ],
};

// ---------- blocks -> code ----------
const IND = "    ";
const ACTION_CALL: Record<string, (b: BlocklyNS.Block) => string> = {
  jeroo_hop: (b) => {
    const n = Number(b.getFieldValue("N")) || 1;
    return n === 1 ? "hop()" : `hop(${n})`;
  },
  jeroo_turn: (b) => `turn(${b.getFieldValue("DIR")})`,
  jeroo_pick: () => "pick()",
  jeroo_plant: () => "plant()",
  jeroo_toss: () => "toss()",
  jeroo_give: (b) => `give(${b.getFieldValue("DIR")})`,
  jeroo_call: (b) => `${b.getFieldValue("METHOD") || "myMethod"}()`,
};

type Ctx = { inMethod: boolean; fallback: string };

function target(b: BlocklyNS.Block, ctx: Ctx): string {
  if (ctx.inMethod) return "self";
  const w = String(b.getFieldValue("WHO") ?? "self");
  return w === "self" ? ctx.fallback : w;
}

const PREC = { or: 3, and: 2, not: 1, atom: 0 };
function cond(b: BlocklyNS.Block | null, ctx: Ctx): [string, number] {
  if (!b) return ["?", PREC.atom];
  // Brackets whenever an operand is a different and/or than its parent, as
  // people write it: a or (b and c).
  // On the right, and/or always keeps its brackets so the grouping read back
  // is the grouping built (and/or read left to right).
  const sub = (name: string, outer: number) => {
    const [code, p] = cond(b.getInputTargetBlock(name), ctx);
    return p > PREC.not && (p !== outer || name === "B") ? `(${code})` : code;
  };
  switch (b.type) {
    case "jeroo_sense":
      return [`${target(b, ctx)}.${b.getFieldValue("SENSOR")}(${b.getFieldValue("REL")})`, PREC.atom];
    case "jeroo_facing":
      return [`${target(b, ctx)}.isFacing(${b.getFieldValue("DIR")})`, PREC.atom];
    case "jeroo_has_flower":
      return [`${target(b, ctx)}.hasFlower()`, PREC.atom];
    case "jeroo_not": {
      const [code, p] = cond(b.getInputTargetBlock("A"), ctx);
      return [`not ${p > PREC.not ? `(${code})` : code}`, PREC.not];
    }
    case "jeroo_and":
      return [`${sub("A", PREC.and)} and ${sub("B", PREC.and)}`, PREC.and];
    case "jeroo_or":
      return [`${sub("A", PREC.or)} or ${sub("B", PREC.or)}`, PREC.or];
  }
  return ["?", PREC.atom];
}

type Line = { text: string; id: string | null };

// An empty body is left empty: the parser then says what is missing.
function stmts(first: BlocklyNS.Block | null, depth: number, ctx: Ctx, out: Line[]) {
  const pad = IND.repeat(depth);
  for (let b = first; b; b = b.getNextBlock()) {
    if (!b.isEnabled()) continue;
    const put = (text: string, id: string = b!.id) => out.push({ text: pad + text, id });
    switch (b.type) {
      case "jeroo_create": {
        const name = String(b.getFieldValue("NAME") || "jeroo");
        const n = (k: string) => Math.max(0, Math.round(Number(b!.getFieldValue(k)) || 0));
        // Row first, then column (the locked order). Flowers only when not 0.
        const f = n("FLOWERS");
        put(`${name} = Jeroo(${n("ROW")}, ${n("COL")}, ${b.getFieldValue("DIR")}${f ? `, ${f}` : ""})`);
        break;
      }
      case "jeroo_if":
        put(`if ${cond(b.getInputTargetBlock("COND"), ctx)[0]}:`);
        stmts(b.getInputTargetBlock("DO"), depth + 1, ctx, out);
        break;
      case "jeroo_if_else": {
        put(`if ${cond(b.getInputTargetBlock("COND"), ctx)[0]}:`);
        stmts(b.getInputTargetBlock("DO"), depth + 1, ctx, out);
        // An if alone in else becomes elif, so code -> blocks -> code keeps elif.
        let e = b.getInputTargetBlock("ELSE");
        while (e && !e.getNextBlock() && (e.type === "jeroo_if" || e.type === "jeroo_if_else")) {
          put(`elif ${cond(e.getInputTargetBlock("COND"), ctx)[0]}:`, e.id);
          stmts(e.getInputTargetBlock("DO"), depth + 1, ctx, out);
          e = e.type === "jeroo_if" ? null : e.getInputTargetBlock("ELSE");
        }
        if (e) {
          put("else:");
          stmts(e, depth + 1, ctx, out);
        }
        break;
      }
      case "jeroo_while":
        put(`while ${cond(b.getInputTargetBlock("COND"), ctx)[0]}:`);
        stmts(b.getInputTargetBlock("DO"), depth + 1, ctx, out);
        break;
      default:
        if (ACTION_CALL[b.type]) put(`${target(b, ctx)}.${ACTION_CALL[b.type](b)}`);
    }
  }
}

/** The program in the native layout, and which block each line came from. */
export function generate(ws: BlocklyNS.Workspace): { code: string; blockAt: (string | null)[] } {
  const tops = ws.getTopBlocks(true);
  const main = tops.find((b) => b.type === "jeroo_main");
  const firstJeroo = main ? (main.getDescendants(true).find((b) => b.type === "jeroo_create")?.getFieldValue("NAME") as string | undefined) : undefined;
  const lines: Line[] = [{ text: "@PYTHON", id: null }];
  tops
    .filter((b) => b.type === "jeroo_method" && b.isEnabled())
    .forEach((m, i) => {
      if (i > 0) lines.push({ text: "", id: null });
      lines.push({ text: `def ${String(m.getFieldValue("NAME") || "myMethod")}(self):`, id: m.id });
      stmts(m.getInputTargetBlock("BODY"), 1, { inMethod: true, fallback: "self" }, lines);
    });
  lines.push({ text: "@@", id: null });
  if (main) stmts(main.getInputTargetBlock("BODY"), 0, { inMethod: false, fallback: firstJeroo || "jeroo" }, lines);
  // blockAt[n] is the block for 1-based line n.
  return { code: lines.map((l) => l.text).join("\n") + "\n", blockAt: [null, ...lines.map((l) => l.id)] };
}

export const toCode = (ws: BlocklyNS.Workspace) => generate(ws).code;

// ---------- syntax tree -> blocks (Blockly JSON state) ----------
type BlockState = { type: string; id?: string; x?: number; y?: number; fields?: Record<string, unknown>; inputs?: Record<string, { block: BlockState }>; next?: { block: BlockState }; deletable?: boolean };

const whoOf = (t: Target) => (t === "self_ref" ? "self" : t.var);

function condState(c: Cond): BlockState {
  switch (c.op) {
    case "not":
      return { type: "jeroo_not", inputs: { A: { block: condState(c.inner) } } };
    case "and":
    case "or":
      return { type: `jeroo_${c.op}`, inputs: { A: { block: condState(c.left) }, B: { block: condState(c.right) } } };
    case "sense": {
      const s = c.sensor;
      if (s.sensor === "has_flower") return { type: "jeroo_has_flower", fields: { WHO: whoOf(c.target) } };
      if (s.sensor === "is_facing") return { type: "jeroo_facing", fields: { WHO: whoOf(c.target), DIR: s.arg } };
      return { type: "jeroo_sense", fields: { WHO: whoOf(c.target), SENSOR: SENSOR_OF[s.sensor], REL: s.arg } };
    }
  }
}

/** Blocks loaded from code get the id `L<line>`, so playback can find them. */
function stmtState(s: Stmt): BlockState {
  const b = stmtState0(s);
  const line = s.stmt === "if" ? s.branches[0].line : s.line;
  if (line) b.id = `L${line}`;
  return b;
}

function stmtState0(s: Stmt): BlockState {
  switch (s.stmt) {
    case "create":
      return { type: "jeroo_create", fields: { NAME: s.var, ROW: s.ctor.row, COL: s.ctor.col, DIR: s.ctor.dir, FLOWERS: s.ctor.flowers } };
    case "do": {
      const w = whoOf(s.target);
      const a = s.action;
      switch (a.action) {
        case "hop":
          return { type: "jeroo_hop", fields: { WHO: w, N: a.n ?? 1 } };
        case "turn":
          return { type: "jeroo_turn", fields: { WHO: w, DIR: a.dir } };
        case "give":
          return { type: "jeroo_give", fields: { WHO: w, DIR: a.dir } };
        case "call":
          return { type: "jeroo_call", fields: { WHO: w, METHOD: a.method } };
        default:
          return { type: `jeroo_${a.action}`, fields: { WHO: w } };
      }
    }
    case "while":
      return { type: "jeroo_while", inputs: withBody({ COND: { block: condState(s.cond) } }, "DO", s.body) };
    case "if": {
      // if / elif... / else -> nested if-else blocks.
      const build = (i: number): BlockState => {
        const br = s.branches[i];
        const last = i === s.branches.length - 1;
        const inputs = withBody({ COND: { block: condState(br.cond) } }, "DO", br.body);
        const id = i > 0 && br.line ? `L${br.line}` : undefined;
        if (last && !s.else_body) return { type: "jeroo_if", inputs, ...(id ? { id } : {}) };
        const rest = last ? chain(s.else_body ?? []) : build(i + 1);
        return { type: "jeroo_if_else", inputs: rest ? { ...inputs, ELSE: { block: rest } } : inputs, ...(id ? { id } : {}) };
      };
      return build(0);
    }
  }
}

function chain(list: Stmt[]): BlockState | undefined {
  let head: BlockState | undefined;
  for (let i = list.length - 1; i >= 0; i--) {
    const b = stmtState(list[i]);
    if (head) b.next = { block: head };
    head = b;
  }
  return head;
}

function withBody(inputs: Record<string, { block: BlockState }>, name: string, list: Stmt[]) {
  const c = chain(list);
  return c ? { ...inputs, [name]: { block: c } } : inputs;
}

export function fromAst(p: Program) {
  known.jeroos = new Set();
  known.methods = new Set(p.methods.map((m) => m.name));
  const walk = (list: Stmt[]) => {
    for (const s of list) {
      if (s.stmt === "create") known.jeroos.add(s.var);
      if (s.stmt === "while") walk(s.body);
      if (s.stmt === "if") {
        s.branches.forEach((b) => walk(b.body));
        walk(s.else_body ?? []);
      }
    }
  };
  walk(p.main);
  const main: BlockState = { type: "jeroo_main", x: 20, y: 20, deletable: false };
  const m = chain(p.main);
  if (m) main.inputs = { BODY: { block: m } };
  const blocks = [main];
  let y = 20;
  for (const meth of p.methods as { name: string; body: Stmt[]; line?: number }[]) {
    const b: BlockState = { type: "jeroo_method", x: 460, y, fields: { NAME: meth.name }, ...(meth.line ? { id: `L${meth.line}` } : {}) };
    const c = chain(meth.body);
    if (c) b.inputs = { BODY: { block: c } };
    blocks.push(b);
    y += 60 + 34 * countStmts(meth.body);
  }
  return { blocks: { languageVersion: 0, blocks } };
}

function countStmts(list: Stmt[]): number {
  let n = 0;
  for (const s of list) {
    n++;
    if (s.stmt === "while") n += countStmts(s.body) + 1;
    if (s.stmt === "if") n += s.branches.reduce((k, b) => k + countStmts(b.body) + 1, 0) + countStmts(s.else_body ?? []);
  }
  return n;
}

/** Forget names remembered from the last load (after the user edits). */
export function clearKnown() {
  known.jeroos.clear();
  known.methods.clear();
}

/** Who a block acts on follows where it sits: inside a Jeroo method it is
 * always "this Jeroo"; dropped into Main method as "this Jeroo", it takes the
 * Jeroo of the block above it (or the last one created before it). */
export function fixWho(ws: BlocklyNS.Workspace): boolean {
  let changed = false;
  for (const b of ws.getAllBlocks(false)) {
    if (!b.getField("WHO")) continue;
    const root = b.getRootBlock();
    const v = String(b.getFieldValue("WHO"));
    if (root.type === "jeroo_method" && v !== "self") {
      b.setFieldValue("self", "WHO");
      changed = true;
    } else if (root.type === "jeroo_main" && v === "self") {
      const name = jerooBefore(b);
      if (name) {
        b.setFieldValue(name, "WHO");
        changed = true;
      }
    }
  }
  return changed;
}

function jerooBefore(b: BlocklyNS.Block): string | null {
  // Walk back through earlier statements, and out of enclosing blocks.
  let cur: BlocklyNS.Block | null = b.getSurroundParent() && b.outputConnection ? b.getSurroundParent() : b;
  // A sensor inside an if/while: start from that statement.
  while (cur && cur.outputConnection) cur = cur.getParent();
  while (cur) {
    let prev = cur.getPreviousBlock();
    while (prev) {
      if (prev.type === "jeroo_create") return String(prev.getFieldValue("NAME"));
      const w = prev.getField("WHO") ? String(prev.getFieldValue("WHO")) : "self";
      if (w !== "self") return w;
      prev = prev.getPreviousBlock();
    }
    cur = cur.getSurroundParent();
    if (cur?.type === "jeroo_main") break;
  }
  return null;
}

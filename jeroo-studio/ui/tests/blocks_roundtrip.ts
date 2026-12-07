// code -> blocks -> code gives the same program, for every course and test
// program, and for random programs from tools/diff_sims.py:
//   node --experimental-strip-types tests/blocks_roundtrip.ts [--random N] <files>
import * as BlocklyNS from "blockly/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromAst, generate, setup } from "../src/blocks/jerooBlocks.ts";

const JEROO = new URL("../../target/release/jeroo", import.meta.url).pathname;
const parse = (source: string) => JSON.parse(execFileSync(JEROO, ["api", "parse_jsc"], { input: JSON.stringify({ source }) }).toString());

const Blockly: typeof BlocklyNS = (BlocklyNS as unknown as { default?: typeof BlocklyNS }).default ?? BlocklyNS;
setup();
const args = process.argv.slice(2);
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] !== "--random") {
    files.push(args[i]);
    continue;
  }
  const n = Number(args[++i]);
  const dir = mkdtempSync(join(tmpdir(), "jeroo-rt-"));
  const tools = new URL("../../tools", import.meta.url).pathname;
  const py = process.platform === "win32" ? "python" : "python3";
  const out = execFileSync(py, ["-c", `
import sys, random, json
sys.path.insert(0, sys.argv[1])
import diff_sims as D
progs = []
for i in range(int(sys.argv[2])):
    rng = random.Random(i)
    progs.append(D.gen_program(rng, D.gen_map(rng)))
print(json.dumps(progs))`, tools, String(n)], { maxBuffer: 64 << 20 }).toString();
  (JSON.parse(out) as string[]).forEach((p, k) => {
    const f = join(dir, `random${k}.jsc`);
    writeFileSync(f, p);
    files.push(f);
  });
}
let bad = 0;
let okCount = 0;
for (const f of files) {
  const src = readFileSync(f, "utf8");
  const p = parse(src);
  if (!p.ok) {
    console.log(`skip ${f}: ${p.error.message}`);
    continue;
  }
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(fromAst(p.ast), ws);
  const { code } = generate(ws);
  const again = parse(code);
  // Same program: equal syntax trees once line numbers and the constructor's
  // written form (Jeroo(1, 0) vs Jeroo(1, 0, EAST, 0)) are set aside.
  // `else:` holding only an `if` is the same as `elif` (blocks write elif).
  const merge = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(merge);
    if (!v || typeof v !== "object") return v;
    const o: Record<string, unknown> = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, merge(x)]));
    const e = o.else_body as Record<string, unknown>[] | null;
    if (o.stmt === "if" && e && e.length === 1 && e[0].stmt === "if") {
      o.branches = [...(o.branches as unknown[]), ...(e[0].branches as unknown[])];
      o.else_body = e[0].else_body;
    }
    return o;
  };
  // hop() and hop(1) are the same move.
  const shape = (ast: unknown) =>
    JSON.stringify(merge(ast), (k, v) => (["line", "else_line", "form", "comment_lines", "odd_indent_lines", "layout"].includes(k) ? undefined : k === "n" && (v === null || v === 1) ? 1 : v));
  const same = again.ok && shape(again.ast) === shape(p.ast);
  if (!same) {
    bad++;
    const a = shape(p.ast);
    const b2 = again.ok ? shape(again.ast) : String(again.error?.message);
    let i = 0;
    while (i < a.length && a[i] === b2[i]) i++;
    console.log(`FAIL ${f}: trees differ at ...${a.slice(Math.max(0, i - 80), i + 60)}\n  got ...${b2.slice(Math.max(0, i - 80), i + 60)}\n--- expected\n${p.native}--- got\n${code}`);
  } else {
    okCount++;
    if (!f.includes("jeroo-rt-")) console.log(`ok   ${f}${code === p.native ? " (same text)" : ""}`);
  }
  ws.dispose();
}
console.log(bad ? `${bad} failure(s)` : `all ${okCount} round trips ok`);
process.exit(bad ? 1 : 0);

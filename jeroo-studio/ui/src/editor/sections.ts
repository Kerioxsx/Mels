// Split a program into the two parts Jeroo's own editor shows on separate
// tabs, the Jeroo methods and the main method, and join them back into the
// native .jsc layout:
//
//   @PYTHON
//   <methods>
//   @@
//   <main>
//
// Splitting is text based so comments and blank lines stay where they were.

export type Sections = { methods: string; main: string };

const isBlank = (l: string) => l.trim() === "";
const indented = (l: string) => /^[ \t]/.test(l);
const DEF_MAIN = /^def\s+main\s*\(\s*\)\s*:\s*(#.*)?$/;
const DEF = /^def\s+\w+\s*\(/;
const CALL_MAIN = /^main\s*\(\s*\)\s*(#.*)?$/;

function trimBlankEdges(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && isBlank(lines[a])) a++;
  while (b > a && isBlank(lines[b - 1])) b--;
  return lines.slice(a, b);
}

function dedent(lines: string[]): string[] {
  const widths = lines.filter((l) => !isBlank(l)).map((l) => l.length - l.trimStart().length);
  const w = widths.length ? Math.min(...widths) : 0;
  return lines.map((l) => (isBlank(l) ? "" : l.slice(w)));
}

export function split(src: string): Sections {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const at = lines.findIndex((l) => l.trim() === "@@");
  if (at >= 0) {
    // Exact: join(split(x)) === x for the native layout, so typing in a tab
    // (a new line at the end included) is never undone.
    const start = lines[0]?.trim() === "@PYTHON" ? 1 : 0;
    return { methods: lines.slice(start, at).join("\n"), main: lines.slice(at + 1).join("\n") };
  }
  // Other layouts: `def name(self):` blocks are methods, a `def main():`
  // block (dedented) and any other top-level statements are main.
  const methods: string[] = [];
  const main: string[] = [];
  let i = lines[0]?.trim() === "@PYTHON" ? 1 : 0;
  let pending: string[] = []; // top-level comments and blanks, placed with what follows
  while (i < lines.length) {
    const l = lines[i];
    if (isBlank(l) || /^\s*#/.test(l) && !indented(l)) {
      pending.push(l);
      i++;
      continue;
    }
    if (DEF_MAIN.test(l) || DEF.test(l)) {
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && (isBlank(lines[j]) || indented(lines[j]))) body.push(lines[j++]);
      // Blank lines at the end of a block belong to whatever comes next.
      let tail = body.length;
      while (tail > 0 && isBlank(body[tail - 1])) tail--;
      if (DEF_MAIN.test(l)) {
        main.push(...pending.filter((p) => !isBlank(p)), ...dedent(body.slice(0, tail)));
      } else {
        methods.push(...pending, l, ...body.slice(0, tail));
      }
      pending = body.slice(tail);
      i = j;
      continue;
    }
    if (CALL_MAIN.test(l.trim()) && !indented(l)) {
      i++;
      continue;
    }
    main.push(...pending.filter((p) => !isBlank(p) || main.length > 0), l);
    pending = [];
    i++;
  }
  const m = trimBlankEdges(methods).join("\n");
  const b = trimBlankEdges(main).join("\n");
  return { methods: m, main: b === "" ? "" : b + "\n" };
}

export function join({ methods, main }: Sections): string {
  return `@PYTHON\n${methods === "" ? "" : methods + "\n"}@@\n${main}`;
}

/** Where each part starts in the joined source (1-based line numbers). */
export function offsets({ methods }: Sections): { methods: number; main: number } {
  const count = methods === "" ? 0 : methods.split("\n").length;
  return { methods: 2, main: 2 + count + 1 };
}

/** Which part a joined-source line falls in, and its line inside that part. */
export function locate(s: Sections, line: number): { part: keyof Sections; line: number } | null {
  const o = offsets(s);
  if (line >= o.main) return { part: "main", line: line - o.main + 1 };
  if (line >= o.methods && line < o.main - 1) return { part: "methods", line: line - o.methods + 1 };
  return null;
}

/** "Main method, line 2" for a line of the whole program. */
export function lineLabel(src: string, line: number, cap = false): string {
  const at = locate(split(src), line);
  const l = cap ? "Line" : "line";
  if (!at) return `${l} ${line}`;
  return `${at.part === "main" ? "Main method" : "Jeroo methods"}, line ${at.line}`;
}

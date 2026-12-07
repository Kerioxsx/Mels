// M7 UI flow against `vite preview`: a lab PDF with a start and an end
// picture gives the assignment a goal; Solve plans code for it, shows how it
// was made and that both simulators agree, puts it in the editor on request,
// and "Put my code back" restores the old text.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const PY = process.platform === "win32" ? "python" : "python3";
const SYNTH = path.join(__dirname, "../../engine/tests");

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

const lab = () => {
  const script = `
import sys, base64, json
sys.path.insert(0, sys.argv[1])
import vision_synth as S
rows = S.random_map(4)
pdf = S.lab_pdf([(S.render(rows, [(0, 0, "EAST")]), S.render(rows, [(1, 0, "SOUTH")]))])
print(json.dumps({"pdf": base64.b64encode(pdf).decode(), "jev": S.jev(rows)}))`;
  const v = JSON.parse(execFileSync(PY, ["-c", script, SYNTH]).toString());
  return [
    { name: "07.Picture_Lab_1.pdf", mimeType: "application/pdf", buffer: Buffer.from(v.pdf, "base64") },
    { name: "PictureLab.jev", mimeType: "text/plain", buffer: Buffer.from(v.jev) },
    { name: "PictureLab.jsc", mimeType: "text/plain", buffer: Buffer.from("@PYTHON\n@@\njeroo = Jeroo(0, 0, EAST)\njeroo.hop()\n") },
  ];
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  // Auto-solve is hidden until unlocked (5 taps on Settings; see ui_autosolve).
  await page.evaluate(() => window.__jeroo.getState().setSolverUnlocked(true));
  check((await page.getByRole("button", { name: /^Solve/ }).count()) === 0, "no Solve button in practice mode");

  await page.setInputFiles('input[aria-label="Open files"]', lab());
  await page.waitForSelector(".toast", { timeout: 30000 });
  const solveBtn = page.getByRole("button", { name: /^Solve/ });
  await solveBtn.waitFor({ timeout: 30000 });
  check(true, "Solve appears once the pictures give a goal");

  // The student's code misses the goal.
  await page.waitForFunction(() => /Goal not met/.test(document.querySelector(".checks")?.textContent ?? ""), null, { timeout: 30000 });
  check(true, "the gate says the current code misses the goal");

  // Keyboard: focus Solve and press Enter.
  await solveBtn.focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-testid="solve-panel"]', { timeout: 60000 });
  const panel = page.locator('[data-testid="solve-panel"]');
  const text = (await panel.textContent()).replace(/\s+/g, " ");
  check(/Meets the goal on every map/.test(text), `goal met: ${text.slice(0, 120)}`);
  check(/Checked by both simulators/.test(text), "checked by both simulators");
  check(/Made by:/.test(text), "says how it was made");
  const code = await panel.locator(".solve-code").textContent();
  check(code.startsWith("@PYTHON\n") && code.includes("\n@@\n") && !code.includes("#"), "native layout, no comments");
  check(/Jeroo\(0, 0, EAST/.test(code), "starts where the start picture shows");
  const live = await page.locator("#announcer").textContent();
  check(/Found code for Picture_Lab/.test(live), `result announced to screen readers: ${live}`);
  await page.screenshot({ path: path.join(OUT, "m7-1-solve.png") });

  // Use it: editor gets the code, the gate passes the goal.
  await panel.getByRole("button", { name: "Use this code" }).click();
  await page.waitForFunction((c) => window.__jeroo.getState().source.trim() === c.trim(), code, { timeout: 10000 });
  check(true, "planned code is in the editor");
  await page.waitForFunction(() => document.querySelector('.tabs [role="tab"][aria-selected="true"]')?.className.includes("tab-pass"), null, { timeout: 30000 });
  check(true, "assignment verifies with the planned code");
  check(await panel.getByRole("button", { name: "In the editor" }).isDisabled(), "button shows it is in the editor");

  // Undo.
  await panel.getByRole("button", { name: /Put my code back/ }).click();
  await page.waitForFunction(() => /jeroo\.hop\(\)\s*$/.test(window.__jeroo.getState().source), null, { timeout: 10000 });
  check(true, "Put my code back restores the old text");

  await panel.getByRole("button", { name: "Close planned code" }).click();
  check((await page.locator('[data-testid="solve-panel"]').count()) === 0, "panel closes");

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all UI solve checks passed");
  process.exit(failures ? 1 : 0);
})();

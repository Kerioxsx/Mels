// M11 accessibility pass: axe-core (WCAG 2.1 A and AA rules) on the main
// view and on every sheet, in light and dark colour schemes, with a lab
// open. Any violation fails the run and is printed with its nodes.
const { chromium } = require("playwright");
const { AxeBuilder } = require("@axe-core/playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const FX = path.join(__dirname, "../../crates/jeroo-core/tests/fixtures");
const PY = process.platform === "win32" ? "python" : "python3";

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const fx = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });
const LAB = ["Maze Four", "• Island file MazeFour.jev", "To get 90% credit", "• You can only use one while loop"];
const labPdf = () => {
  const script = `
import sys, json
try:
    import pymupdf
except ImportError:
    import fitz as pymupdf
doc = pymupdf.open(); page = doc.new_page(); y = 72
for line in json.loads(sys.argv[1]):
    page.insert_text((72, y), line); y += 22
sys.stdout.buffer.write(doc.tobytes())`;
  return { name: "05b.Maze_Four_2.pdf", mimeType: "application/pdf", buffer: execFileSync(PY, ["-c", script, JSON.stringify(LAB)]) };
};

async function audit(page, label) {
  // Let entrance animations finish so colours are final.
  await page.waitForTimeout(600);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  for (const v of r.violations) {
    console.log(`     ${v.id} (${v.impact}): ${v.help}`);
    for (const n of v.nodes.slice(0, 4)) console.log(`       ${n.target.join(" ")} :: ${n.failureSummary.split("\n").slice(1, 2).join("").trim()}`);
  }
  check(r.violations.length === 0, `${label}: ${r.violations.length} axe violation(s), ${r.passes.length} rules pass`);
}

(async () => {
  const browser = await chromium.launch();
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: scheme });
    const page = await ctx.newPage();
    await page.goto(URL);
    await page.waitForSelector(".cm-content");
    await audit(page, `${scheme}: empty app`);
    await page.setInputFiles('input[aria-label="Open files"]', [labPdf(), fx("MazeFour.jev"), fx("Maze_Four.jsc")]);
    await page.waitForSelector(".rule-chip", { timeout: 30000 });
    await page.getByRole("button", { name: /^Run/ }).click();
    await page.waitForTimeout(800);
    await audit(page, `${scheme}: lab open and run`);

    const sheets = [
      ["Settings", /^Settings$/],
      ["Export", /^Export$/],
      ["Analyze assignments", /^Analyze$/],
      ["Review", /^Review$/],
      ["Pictures", /^Pictures/],
    ];
    for (const [name, button] of sheets) {
      await page.getByRole("button", { name: button }).first().click();
      const d = page.getByRole("dialog").first();
      await d.waitFor({ timeout: 15000 });
      await audit(page, `${scheme}: ${name} sheet`);
      await page.keyboard.press("Escape");
      await d.waitFor({ state: "detached" }).catch(() => {});
    }
    // The block editor.
    await page.getByRole("button", { name: "Blocks" }).click();
    await page.waitForSelector(".blocklySvg", { timeout: 20000 });
    await page.waitForTimeout(800);
    await audit(page, `${scheme}: block editor`);
    await page.getByRole("button", { name: "Code" }).click();

    // Settings with the Auto-solve section unlocked.
    await page.evaluate(() => window.__jeroo.getState().setSolverUnlocked(true));
    await page.getByRole("button", { name: /^Settings$/ }).first().click();
    await page.locator("#set-autosolve").waitFor({ timeout: 5000 });
    await audit(page, `${scheme}: Settings with Auto-solve`);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").first().waitFor({ state: "detached" }).catch(() => {});
    // Classroom: both sides (teacher with the publish form).
    await page.locator(".titlebar button", { hasText: "Classroom" }).click();
    const cl = page.getByRole("dialog", { name: "Classroom" });
    await cl.waitFor();
    await audit(page, `${scheme}: Classroom (teacher)`);
    await cl.getByRole("tab", { name: "Student" }).click();
    await audit(page, `${scheme}: Classroom (student)`);
    await page.keyboard.press("Escape");
    await cl.waitFor({ state: "detached" }).catch(() => {});
    // Analyze after a full run: done, warn and fail states in the stepper.
    await page.getByRole("button", { name: /^Analyze$/ }).click();
    const an = page.getByRole("dialog", { name: "Analyze assignments" });
    await an.getByRole("button", { name: "Analyze all" }).click();
    await page.waitForFunction(() => !document.querySelector('[data-state="running"]') && document.querySelector('[data-stage="verify"][data-state]:not([data-state="waiting"])'), null, { timeout: 120000 });
    await audit(page, `${scheme}: Analyze after a run`);
    await page.keyboard.press("Escape");
    await an.waitFor({ state: "detached" });

    // The model assist sheet (needs the preview server's mock settings).
    const api = (cmd, body) => fetch(new globalThis.URL(`/__jeroo/api/${cmd}`, URL), { method: "POST", body: JSON.stringify(body) });
    if (process.env.A11Y_ASSIST !== "0") {
      await api("assist_settings", { enabled: true });
      await api("assist_set_key", { key: "sk-ant-a11y-test" });
      await page.reload();
      await page.waitForSelector(".cm-content");
      await page.setInputFiles('input[aria-label="Open files"]', [labPdf(), fx("MazeFour.jev"), fx("Maze_Four.jsc")]);
      await page.waitForSelector(".rule-chip", { timeout: 30000 });
      await page.getByRole("button", { name: /^Review$/ }).click();
      await page.getByRole("button", { name: "Ask the model", exact: true }).click();
      await page.locator(".assist-text").first().waitFor({ timeout: 30000 });
      await audit(page, `${scheme}: assist preview`);
      await page.getByRole("button", { name: "Send this" }).click();
      await page.getByTestId("assist-result").waitFor({ timeout: 30000 });
      await audit(page, `${scheme}: assist suggestions`);
      await api("assist_clear_key", {});
      await api("assist_settings", { enabled: false });
    }
    await ctx.close();
  }
  await browser.close();
  console.log(failures ? `${failures} check(s) failed` : "all accessibility checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

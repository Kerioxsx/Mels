// M13: auto-solve is hidden until the Settings button is tapped 5 times.
// Then Settings has an Auto-solve section: solve any open assignment, or add
// a PDF and .jev map and solve it. Against `vite preview` with the real engine.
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

// A lab PDF with a start and an end picture, its map, and a student's code.
const lab = () => {
  const script = `
import sys, base64, json
sys.path.insert(0, sys.argv[1])
import vision_synth as S
rows = S.random_map(4)
pdf = S.lab_pdf([(S.render(rows, [(0, 0, "EAST")]), S.render(rows, [(1, 0, "SOUTH")]))])
print(json.dumps({"pdf": base64.b64encode(pdf).decode(), "jev": S.jev(rows)}))`;
  const v = JSON.parse(execFileSync(PY, ["-c", script, SYNTH]).toString());
  return {
    pdf: { name: "07.Picture_Lab_1.pdf", mimeType: "application/pdf", buffer: Buffer.from(v.pdf, "base64") },
    jev: { name: "PictureLab.jev", mimeType: "text/plain", buffer: Buffer.from(v.jev) },
    jsc: { name: "PictureLab.jsc", mimeType: "text/plain", buffer: Buffer.from("@PYTHON\n@@\njeroo = Jeroo(0, 0, EAST)\njeroo.hop()\n") },
  };
};

const settingsBtn = (page) => page.locator(".titlebar button", { hasText: "Settings" }).or(page.getByRole("button", { name: /^Settings$/ }).first());

async function waitAnalyzed(page) {
  const dialog = page.getByRole("dialog", { name: "Analyze assignments" });
  await dialog.waitFor({ timeout: 10000 });
  await page.waitForFunction(() => {
    const t = document.querySelector('[data-testid="analyze-progress"]')?.textContent ?? "";
    const m = /^(\d+) of (\d+)/.exec(t);
    return m && m[1] === m[2] && !/working on/.test(t);
  }, null, { timeout: 120000 });
  return dialog;
}

(async () => {
  const L = lab();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");

  await page.setInputFiles('input[aria-label="Open files"]', [L.pdf, L.jev, L.jsc]);
  await page.waitForSelector(".toast", { timeout: 30000 });
  await page.waitForFunction(() => /Goal not met/.test(document.querySelector(".checks")?.textContent ?? ""), null, { timeout: 30000 });

  // Locked: no Solve button, Analyze has no "Plan code" step.
  check((await page.getByRole("button", { name: /^Solve/ }).count()) === 0, "locked: no Solve button even with a goal");
  await page.getByRole("button", { name: /^Analyze$/ }).click();
  let dialog = await page.getByRole("dialog", { name: "Analyze assignments" });
  await dialog.getByRole("button", { name: "Analyze all" }).click();
  dialog = await waitAnalyzed(page);
  const stages = await page.locator('[data-testid="stepper"] [data-stage]').evaluateAll((els) => els.map((e) => e.dataset.stage));
  check(!stages.includes("plan") && stages.includes("verify"), `locked: Analyze steps are ${stages.join(", ")}`);
  check((await dialog.getByRole("button", { name: "Use planned code" }).count()) === 0, "locked: no planned code offered");
  await dialog.getByRole("button", { name: "Close analysis" }).click();

  // Four taps are not enough.
  await settingsBtn(page).click();
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await sheet.waitFor();
  const gear = sheet.getByRole("button", { name: "Settings", exact: true });
  for (let i = 0; i < 3; i++) await gear.click();
  check((await sheet.locator("#set-autosolve").count()) === 0, "4 taps: Auto-solve stays hidden");
  // The fifth tap unlocks it.
  await gear.click();
  await sheet.locator("#set-autosolve").waitFor({ timeout: 3000 });
  check(true, "5th tap shows the Auto-solve section");
  check(/Auto-solve unlocked/.test(await page.locator(".toast").allTextContents().then((t) => t.join(" "))), "a toast says it is unlocked");
  await page.screenshot({ path: path.join(OUT, "m13-1-autosolve-settings.png") });

  // Solve the open assignment from Settings.
  const sel = sheet.getByRole("combobox", { name: "Assignment to solve" });
  check((await sel.inputValue()) === "Picture_Lab", "the open assignment is picked");
  await sheet.getByRole("button", { name: "Solve it" }).click();
  dialog = await waitAnalyzed(page);
  const st2 = await page.locator('[data-testid="stepper"] [data-stage]').evaluateAll((els) => els.map((e) => e.dataset.stage));
  check(st2.includes("plan"), "unlocked: Analyze plans code");
  await dialog.getByRole("button", { name: "Use planned code", exact: true }).waitFor({ timeout: 5000 });
  check(true, "planned code is offered");
  await page.screenshot({ path: path.join(OUT, "m13-2-solved.png") });
  await dialog.getByRole("button", { name: "Use planned code", exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.tabs [role="tab"][aria-selected="true"]')?.className.includes("tab-pass"), null, { timeout: 30000 });
  check(true, "the planned code passes the gate");
  await dialog.getByRole("button", { name: "Close analysis" }).click();
  check((await page.getByRole("button", { name: /^Solve/ }).count()) === 1, "unlocked: Solve button in the project bar");

  // Stays unlocked after a restart.
  await page.reload();
  await page.waitForSelector(".cm-content");
  check(await page.evaluate(() => window.__jeroo.getState().solverUnlocked), "still unlocked after reloading");

  // Add a PDF and map from Settings, and it is solved.
  await settingsBtn(page).click();
  await sheet.locator("#set-autosolve").waitFor();
  await sheet.locator('input[aria-label="PDF and map to solve"]').setInputFiles([L.jev]);
  await page.waitForSelector(".toast >> text=Pick the assignment's PDF and its .jev map together", { timeout: 5000 });
  check(true, "a map without its PDF is refused with a message");
  await sheet.locator('input[aria-label="PDF and map to solve"]').setInputFiles([L.pdf, L.jev]);
  dialog = await waitAnalyzed(page);
  await dialog.getByRole("button", { name: "Use planned code", exact: true }).waitFor({ timeout: 5000 });
  check(true, "a new PDF and map are read, planned and verified");
  await dialog.getByRole("button", { name: "Close analysis" }).click();

  // Hide it again.
  await settingsBtn(page).click();
  await sheet.getByRole("button", { name: "Hide auto-solve again" }).click();
  check((await sheet.locator("#set-autosolve").count()) === 0, "Hide auto-solve again removes the section");
  await sheet.getByRole("button", { name: "Close settings" }).click();
  check((await page.getByRole("button", { name: /^Solve/ }).count()) === 0, "and the Solve button");

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all auto-solve checks passed");
  process.exit(failures ? 1 : 0);
})();

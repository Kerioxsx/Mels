// M9 UI flow against `vite preview`: the whole wizard on the course zip
// (or, when the private corpus is absent, on a synthetic lab): Analyze all
// runs text and rules, pictures, goal, plan and verify for every assignment
// with each step lighting up; Review shows the lab sheet with its pictures
// outlined and rule sentences marked, next to the rules and an editable
// goal; the goal is drawn on the island and misses are outlined in red;
// planned code can be put in place from the queue.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const PY = process.platform === "win32" ? "python" : "python3";
const ZIP = path.join(__dirname, "../../corpus/Jeroo_Assignments.zip");

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

const synthetic = () => {
  const script = `
import sys, base64, json
sys.path.insert(0, sys.argv[1])
import vision_synth as S
rows = S.random_map(4)
pdf = S.lab_pdf([(S.render(rows, [(0, 0, "EAST")]), S.render(rows, [(1, 0, "SOUTH")]))])
print(json.dumps({"pdf": base64.b64encode(pdf).decode(), "jev": S.jev(rows)}))`;
  const v = JSON.parse(execFileSync(PY, ["-c", script, path.join(__dirname, "../../engine/tests")]).toString());
  return [
    { name: "07.Picture_Lab_1.pdf", mimeType: "application/pdf", buffer: Buffer.from(v.pdf, "base64") },
    { name: "PictureLab.jev", mimeType: "text/plain", buffer: Buffer.from(v.jev) },
  ];
};

(async () => {
  const corpus = fs.existsSync(ZIP);
  const files = corpus ? [{ name: "Jeroo_Assignments.zip", mimeType: "application/zip", buffer: fs.readFileSync(ZIP) }] : synthetic();
  const names = corpus ? ["Harvester", "Maze_Four", "Real_Maze", "Super_Maze"] : ["Picture_Lab"];
  console.log(corpus ? "course zip" : "corpus absent: synthetic lab");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  // Auto-solve is hidden until unlocked (5 taps on Settings; see ui_autosolve).
  await page.evaluate(() => window.__jeroo.getState().setSolverUnlocked(true));
  await page.setInputFiles('input[aria-label="Open files"]', files);
  await page.waitForSelector(".toast", { timeout: 60000 });

  // Analyze every assignment.
  await page.getByRole("button", { name: /^Analyze$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Analyze assignments" });
  await dialog.waitFor();
  const queue = dialog.getByRole("list", { name: "Assignments" }).getByRole("button");
  check((await queue.count()) === names.length, `queue lists ${names.length} assignment(s)`);
  await dialog.getByRole("button", { name: "Analyze all" }).click();
  // A step lights up while it runs.
  await page.waitForSelector('[data-testid="stepper"] [data-state="running"]', { timeout: 30000 });
  check(true, "a step shows as running");
  const steps = names.length * 5;
  await page.waitForFunction((n) => document.querySelector('[data-testid="analyze-progress"]')?.textContent.startsWith(`${n} of ${n}`), steps, { timeout: 240000 });
  check(true, `all ${steps} steps finished`);
  for (const n of names) {
    await dialog.getByRole("button", { name: new RegExp(`^${n}`) }).click();
    const states = await page.$$eval('[data-testid="stepper"] [data-stage]', (els) => els.map((e) => [e.dataset.stage, e.dataset.state, e.textContent]));
    const plan = states.find((s) => s[0] === "plan");
    const verify = states.find((s) => s[0] === "verify");
    check(["done", "warn"].includes(plan[1]) && /credit|every rule/.test(plan[2]), `${n}: planned (${plan[2].replace(/\s+/g, " ").slice(0, 90)})`);
    check(verify[1] === "done" && /both simulators agree/.test(verify[2]), `${n}: planned code verified`);
    check(states.filter((s) => s[1] === "fail").length === 0, `${n}: no failed step`);
  }
  const ring = await dialog.getByRole("img", { name: /% done/ }).getAttribute("aria-label");
  check(ring === "100% done", `progress ring says ${ring}`);
  await page.screenshot({ path: path.join(OUT, "m9-1-analyze.png") });

  // Review the first lab.
  const first = names[corpus ? 1 : 0];
  await dialog.getByRole("button", { name: new RegExp(`^${first}`) }).click();
  await dialog.getByRole("button", { name: `Review ${first}` }).click();
  const review = page.getByRole("dialog", { name: `Review ${first}` });
  await review.waitFor();
  await review.locator(".page-view img").waitFor({ timeout: 60000 });
  check(true, "lab sheet page drawn");
  const ruleCount = await review.locator(".facts-rules li").count();
  if (corpus) {
    check(ruleCount >= 5, `${ruleCount} rules listed`);
    const marks = await review.locator('[data-testid="rule-mark"]').count();
    check(marks >= 3, `${marks} rule sentences marked on page 1`);
    // Pictures are on a later page: walk to them.
    for (let i = 0; i < 4 && !(await review.locator('[data-testid="fig-mark"]').count()); i++) {
      if (await review.getByRole("button", { name: "Next page" }).isDisabled()) break;
      await review.getByRole("button", { name: "Next page" }).click();
      await page.waitForTimeout(300);
      await review.locator(".page-view img").waitFor({ timeout: 60000 });
    }
  }
  const figs = await review.locator('[data-testid="fig-mark"]').count();
  check(figs >= 2, `${figs} pictures outlined on the page`);
  check(/start/.test(await review.locator('[data-testid="fig-mark"]').first().textContent()), "outline names the start picture");
  await page.screenshot({ path: path.join(OUT, "m9-2-review.png") });

  // Edit the goal: it becomes yours and the gate notices.
  const goal = review.getByTestId("goal-panel");
  const row = goal.getByLabel("row").first();
  const before = await row.inputValue();
  await row.fill(String((Number(before) + 1) % 24));
  await goal.getByText("set by you").first().waitFor();
  check(true, "an edited goal is marked as set by you");
  await page.waitForFunction(() => /Goal not met/.test(document.querySelector(".checks")?.textContent ?? ""), null, { timeout: 30000 });
  check(true, "the gate checks against the edited goal");
  if (corpus) {
    await goal.getByRole("button", { name: /from the pictures again/ }).first().click();
    await goal.getByText(/from pictures/).first().waitFor({ timeout: 60000 });
    check((await row.inputValue()) === before, "goal rebuilt from the pictures");
  } else {
    await row.fill(before);
  }
  await review.getByRole("button", { name: "Close review" }).click();

  // Goal on the island: a correct run ends with no red cells.
  const planned = page.getByRole("button", { name: /^Solve/ });
  await planned.click();
  await page.getByRole("button", { name: "Use this code" }).click();
  const toEnd = async () => {
    const end = page.getByRole("button", { name: "Jump to end (End)" });
    await page.waitForFunction(() => !document.querySelector('[aria-label="Jump to end (End)"]')?.disabled, null, { timeout: 30000 });
    await end.click();
  };
  await page.getByRole("button", { name: /^Run/ }).click();
  await page.waitForTimeout(300);
  await toEnd();
  await page.waitForFunction(() => document.querySelector(".island-canvas")?.dataset.goalMisses === "0", null, { timeout: 30000 }).catch(() => {});
  const label = await page.locator(".island-canvas").getAttribute("aria-label");
  check(/Goal met\./.test(label), `island says the goal is met: ${label.slice(-120)}`);
  // Stop one step short: misses appear.
  await page.click("#code-tab-main");
  await page.click("#code-panel-main .cm-content");
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\njeroo.turn(LEFT)\n");
  await page.getByRole("button", { name: /^Run/ }).click();
  await page.waitForTimeout(400);
  await toEnd();
  const misses = await page
    .waitForFunction(() => Number(document.querySelector(".island-canvas")?.dataset.goalMisses) > 0, null, { timeout: 30000 })
    .then(() => page.locator(".island-canvas").getAttribute("data-goal-misses"), () => null);
  check(misses !== null, `a wrong ending is outlined (${misses} cell(s))`);
  await page.screenshot({ path: path.join(OUT, "m9-3-goal.png") });

  // Planned code from the queue.
  await page.getByRole("button", { name: /^Analyze$/ }).click();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: new RegExp(`^${first}`) }).click();
  await dialog.getByRole("button", { name: "Use planned code", exact: true }).click();
  await page.waitForSelector(".toast >> text=Planned code put in 1 assignment", { timeout: 10000 });
  check(true, "planned code put in place from the queue");
  await dialog.getByRole("button", { name: "Close analysis" }).click();

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all UI analyze checks passed");
  process.exit(failures ? 1 : 0);
})();

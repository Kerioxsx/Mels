// M15: Classroom against `vite preview` with the real engine. A teacher
// opens a lab, publishes the assignment file; a student (another browser
// profile) opens it, sees the banner and the map, submits; the teacher opens
// the submissions, which are run again, and saves the grades as CSV.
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
  ];
};
const GOOD = "@PYTHON\n@@\njeroo = Jeroo(0, 0, EAST)\njeroo.turn(RIGHT)\njeroo.hop()\n";
const SHORT = "@PYTHON\n@@\njeroo = Jeroo(0, 0, EAST)\njeroo.turn(RIGHT)\n";

async function fresh(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  return { ctx, page, errors };
}

async function download(page, click) {
  const [d] = await Promise.all([page.waitForEvent("download"), click()]);
  const to = path.join(OUT, d.suggestedFilename());
  await d.saveAs(to);
  return to;
}

const classroom = async (page) => {
  await page.locator(".titlebar button", { hasText: "Classroom" }).click();
  const d = page.getByRole("dialog", { name: "Classroom" });
  await d.waitFor();
  return d;
};

(async () => {
  const browser = await chromium.launch();

  // Teacher: open the lab, publish.
  const T = await fresh(browser);
  await T.page.setInputFiles('input[aria-label="Open files"]', lab());
  await T.page.waitForFunction(() => window.__jeroo.getState().project?.assignments.length === 1, null, { timeout: 30000 });
  let d = await classroom(T.page);
  check((await d.getByRole("tab", { name: "Teacher" }).getAttribute("aria-selected")) === "true", "a plain assignment opens on the teacher side");
  await d.getByLabel("Title").fill("Picture lab");
  await d.getByLabel("Your name").fill("Ms. Rivera");
  await d.getByLabel("Due date (optional)").fill("2026-12-18");
  await d.getByLabel("Instructions for students (optional)").fill("Turn, then hop once.");
  await T.page.screenshot({ path: path.join(OUT, "m15-1-publish.png") });
  const pack = await download(T.page, () => d.getByRole("button", { name: "Publish assignment file" }).click());
  check(path.basename(pack) === "Picture lab.jassign", `publish saves ${path.basename(pack)}`);
  const packJson = JSON.parse(fs.readFileSync(pack, "utf8"));
  check(packJson.format === "jeroo-assignment" && packJson.assignment.code === null, "the file carries the lab, not the teacher's code");
  await d.getByRole("button", { name: "Close classroom" }).click();

  // Student: open the file, see the banner and the map, submit.
  for (const [name, code, who] of [["Ana", GOOD, "Ana Lopez"], ["Ben", SHORT, "Ben Ortiz"]]) {
    const S = await fresh(browser);
    await S.page.setInputFiles('input[aria-label="Open files"]', pack);
    await S.page.waitForSelector(".class-banner", { timeout: 30000 });
    const banner = await S.page.locator(".class-banner").innerText();
    check(/Picture lab/.test(banner) && /Ms\. Rivera/.test(banner) && /2026-12-18/.test(banner), `${name}: banner shows title, teacher and due date`);
    check((await S.page.evaluate(() => window.__jeroo.getState().mapName)) === "PictureLab.jev", `${name}: the map is loaded`);
    await S.page.evaluate((c) => window.__jeroo.getState().setSource(c), code);
    await S.page.locator(".class-banner").getByRole("button", { name: "Submit" }).click();
    d = S.page.getByRole("dialog", { name: "Classroom" });
    await d.waitFor();
    check((await d.getByRole("tab", { name: "Student" }).getAttribute("aria-selected")) === "true", `${name}: opens on the student side`);
    check(/Turn, then hop once\./.test(await d.innerText()), `${name}: the teacher's instructions show`);
    await d.getByLabel("Your name").fill(who);
    if (name === "Ana") await S.page.screenshot({ path: path.join(OUT, "m15-2-student.png") });
    const sub = await download(S.page, () => d.getByRole("button", { name: "Submit", exact: true }).click());
    check(path.basename(sub) === `Picture lab - ${who}.jsubmit`, `${name}: submit saves ${path.basename(sub)}`);
    await S.page.waitForFunction(() => /submitted/.test(document.querySelector(".class-banner")?.textContent ?? ""));
    check(true, `${name}: the banner says submitted`);
    check(S.errors.length === 0, `${name}: no page errors ${S.errors.join(" | ")}`);
    await S.ctx.close();
  }

  // Teacher grades both.
  d = await classroom(T.page);
  check((await d.getByRole("tab", { name: "Teacher" }).getAttribute("aria-selected")) === "true", "the teacher's published copy opens on the teacher side");
  check((await T.page.locator(".class-banner").count()) === 0, "the teacher's copy shows no student banner");
  await T.page.setInputFiles('input[aria-label="Submission files to grade"]', [
    path.join(OUT, "Picture lab - Ana Lopez.jsubmit"),
    path.join(OUT, "Picture lab - Ben Ortiz.jsubmit"),
  ]);
  await d.locator(".class-table").waitFor({ timeout: 30000 });
  const rows = await d.locator(".class-table tbody tr").allInnerTexts();
  check(rows.length === 2, `two rows: ${rows.join(" / ")}`);
  check(/Ana Lopez[\s\S]*Pass/.test(rows[0]), `Ana passes: ${rows[0]}`);
  check(/Ben Ortiz[\s\S]*Fail/.test(rows[1]), `Ben fails: ${rows[1]}`);
  check(/1 of 2 submissions pass/.test(await d.getByRole("status").innerText()), "summary: 1 of 2 pass");
  await T.page.screenshot({ path: path.join(OUT, "m15-3-grades.png") });
  const csv = await download(T.page, () => d.getByRole("button", { name: "Save grades as CSV" }).click());
  const text = fs.readFileSync(csv, "utf8");
  check(text.startsWith("Student,Assignment,") && /"Ana Lopez","Picture lab",.*"pass"/.test(text), "CSV has a row per student");

  check(T.errors.length === 0, `teacher: no page errors ${T.errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all classroom checks passed");
  process.exit(failures ? 1 : 0);
})();

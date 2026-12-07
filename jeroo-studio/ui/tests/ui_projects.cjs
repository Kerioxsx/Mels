// M4 UI flows against `vite preview` (real Rust + Python through the bridge):
// open loose files, verification badges, export refused/forced, export ok,
// zip layout, project save and reopen. Uses committed fixtures plus
// stand-in PDFs, so it runs in CI.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const URL = process.env.UI_URL || "http://localhost:4173/";
const FX = path.join(__dirname, "../../crates/jeroo-core/tests/fixtures");
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const PY = process.platform === "win32" ? "python" : "python3";

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const fx = (name, as) => ({ name: as || name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });
const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.5 stand-in ${name}\n`) });
const zipEntries = (file) =>
  JSON.parse(execFileSync(PY, ["-c", "import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps([i.filename for i in z.infolist()]))", file]).toString());
const zipText = (file, entry) => execFileSync(PY, ["-c", "import sys,zipfile;sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]).decode())", file, entry]).toString();

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");

  // Open loose files with upload prefixes, as a student would download them.
  await page.setInputFiles('input[aria-label="Open files"]', [
    pdf("d9de8372-05a.Harvester_2_1.pdf"),
    fx("Harvester2a.jev", "963ee082-Harvester2a.jev"),
    fx("Harvester2b.jev", "f13640ca-Harvester2b.jev"),
    fx("Harvester.jsc", "Harvester_solution.jsc"),
    pdf("952feec3-05b.Maze_Four_2.pdf"),
    fx("MazeFour.jev", "7f530570-MazeFour.jev"),
    fx("Maze_Four.jsc", "MazeFour.jsc"),
    fx("Beautify.jev"),
    fx("Beautify_def_main.jsc", "Beautify.jsc"),
  ]);
  await page.waitForSelector('.tabs [role="tab"]');
  const tabs = await page.locator('.tabs [role="tab"]').allTextContents();
  check(JSON.stringify(tabs.map((t) => t.split(",")[0])) === JSON.stringify(["Beautify", "Harvester", "Maze_Four"]), `tabs: ${tabs.join(" | ")}`);
  const toast = await page.textContent(".toast");
  check(/3 assignments open/.test(toast), `import toast: "${toast.trim()}"`);

  // Harvester has two maps; its code verifies on both.
  await page.click('.tabs [role="tab"]:has-text("Harvester")');
  await page.waitForSelector('.tabs [role="tab"].tab-pass:has-text("Harvester")', { timeout: 20000 });
  check(true, "Harvester verifies (badge turns green)");
  const maps = await page.locator('select[aria-label="Map"] option').allTextContents();
  check(maps.join(",") === "Harvester2a.jev,Harvester2b.jev", `map picker: ${maps}`);
  await page.selectOption('select[aria-label="Map"]', "Harvester2b.jev");
  await page.keyboard.press("Control+Enter");
  await page.waitForSelector(".counter");
  await page.selectOption('select[aria-label^="Speed"]', { label: "16×" });
  await page.click(".inspector");
  await page.keyboard.press("End");
  await page.waitForSelector(".banner-ok");
  const kim = await page.locator(".jeroo-card").first().textContent();
  check(/\(23, 0\).*WEST/.test(kim), `Harvester on map 2b ends at (23, 0) WEST: ${kim}`);
  await page.screenshot({ path: path.join(OUT, "m4-1-harvester.png") });

  // Beautify (row/column swapped in the upload) crashes: export is refused.
  await page.click('.tabs [role="tab"]:has-text("Beautify")');
  await page.waitForSelector('.tabs [role="tab"].tab-fail:has-text("Beautify")', { timeout: 20000 });
  check(true, "Beautify is marked as needing work");
  const mini = await page.textContent(".checks");
  check(/off the island/.test(mini), "side panel says why Beautify fails");
  await page.keyboard.press("Control+e");
  await page.waitForSelector('[role="dialog"] .banner');
  await page.waitForSelector('[role="dialog"] .banner-bad, [role="dialog"] .banner-ok', { timeout: 30000 });
  const banner = await page.textContent('[role="dialog"] .banner');
  check(/1 item did not pass/.test(banner), `export sheet: "${banner.trim()}"`);
  check(await page.locator('button:has-text("Export zip")').isDisabled(), "Export zip is disabled until everything passes");
  check(await page.locator('button:has-text("Export anyway")').isDisabled(), "Export anyway needs the confirmation box");
  const tree = await page.locator(".zip-tree").textContent();
  check(tree.includes("Beautify.jsccleaned") && tree.includes("05a.Harvester_2_1.pdf"), "zip preview shows cleaned names and the rewritten code");
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, "m4-2-export-refused.png") });

  // Export anyway writes the zip (and still strips comments / def main).
  await page.check('text=I understand these files did not pass');
  const [dl1] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("Export anyway")')]);
  const forcedZip = path.join(os.tmpdir(), "jeroo-forced.zip");
  await dl1.saveAs(forcedZip);
  const beaut = zipText(forcedZip, "Beautify/Beautify.jsc");
  check(beaut.startsWith("@PYTHON\n") && !beaut.includes("#") && !beaut.includes("def main"), "forced export still writes native code without comments");
  await page.keyboard.press("Escape");

  // Remove Beautify by fixing nothing: export just the passing ones from a fresh project.
  await page.reload();
  await page.waitForSelector(".cm-content");
  await page.setInputFiles('input[aria-label="Open files"]', [
    pdf("d9de8372-05a.Harvester_2_1.pdf"),
    fx("Harvester2a.jev"),
    fx("Harvester2b.jev"),
    fx("Harvester.jsc"),
    pdf("05d.Real_Maze_1.pdf"),
    fx("RealMaze.jev"),
    fx("RealMaze2.jev"),
    fx("Real_Maze.jsc"),
  ]);
  await page.waitForSelector('.tabs [role="tab"]:has-text("Real_Maze")');
  await page.keyboard.press("Control+e");
  await page.waitForSelector('[role="dialog"] .banner-ok', { timeout: 30000 });
  check(true, "export sheet: everything passed");
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, "m4-3-export-ready.png") });
  const [dl2] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("Export zip")')]);
  const okZip = path.join(os.tmpdir(), "jeroo-ok.zip");
  await dl2.saveAs(okZip);
  const entries = zipEntries(okZip);
  const want = [
    "Harvester/05a.Harvester_2_1.pdf",
    "Harvester/Harvester2a.jev",
    "Harvester/Harvester2b.jev",
    "Harvester/Harvester.jsc",
    "Real_Maze/05d.Real_Maze_1.pdf",
    "Real_Maze/RealMaze.jev",
    "Real_Maze/RealMaze2.jev",
    "Real_Maze/Real_Maze.jsc",
  ];
  check(JSON.stringify(entries) === JSON.stringify(want), `zip layout: ${entries.join(", ")}`);
  await page.keyboard.press("Escape");

  // Save the project, reload, reopen it.
  const [dl3] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const proj = path.join(os.tmpdir(), "jeroo.jstudio");
  await dl3.saveAs(proj);
  await page.reload();
  await page.waitForSelector(".cm-content");
  await page.setInputFiles('input[aria-label="Open files"]', proj);
  await page.waitForSelector('.tabs [role="tab"]:has-text("Real_Maze")');
  const tabs2 = await page.locator('.tabs [role="tab"]').allTextContents();
  check(tabs2.length === 2, `project reopens with its assignments: ${tabs2.join(" | ")}`);
  // Reopening the exported zip round-trips too.
  await page.setInputFiles('input[aria-label="Open files"]', okZip);
  await page.waitForTimeout(800);
  check((await page.locator('.tabs [role="tab"]').count()) === 2, "importing the exported zip over the project keeps 2 assignments");

  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all project UI checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

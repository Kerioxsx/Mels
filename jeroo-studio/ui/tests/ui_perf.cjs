// M11 performance pass: start-up time, frame rate while a long run plays
// at the top speed and while scrubbing, and how long Run and Verify take
// through the real backend. Prints a table; fails only on gross problems
// (headless CI machines render in software and vary a lot).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const FX = path.join(__dirname, "../../crates/jeroo-core/tests/fixtures");
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
let failures = 0;
const rows = [];
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const fx = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });

/** Frame intervals for `ms` milliseconds: fps and 95th percentile frame time. */
const frames = (page, ms) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        const d = [];
        let last = performance.now();
        const t0 = last;
        const f = (now) => {
          d.push(now - last);
          last = now;
          if (now - t0 < ms) requestAnimationFrame(f);
          else {
            d.sort((a, b) => a - b);
            res({ fps: (d.length * 1000) / (now - t0), p95: d[Math.floor(d.length * 0.95)] });
          }
        };
        requestAnimationFrame(f);
      }),
    ms,
  );

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  const startup = Date.now() - t0;
  rows.push(["start-up to editor ready", `${startup} ms`]);
  check(startup < 5000, `app ready in ${startup} ms`);

  const idle = await frames(page, 1500);
  rows.push(["idle", `${idle.fps.toFixed(0)} fps`]);

  // A long run: Harvester's course solution on its map.
  const t1 = Date.now();
  await page.setInputFiles('input[aria-label="Open files"]', [fx("Harvester2a.jev"), fx("Harvester.jsc")]);
  await page.waitForSelector(".toast", { timeout: 30000 });
  rows.push(["import 2 files (verify included)", `${Date.now() - t1} ms`]);

  const t2 = Date.now();
  await page.getByRole("button", { name: /^Run/ }).click();
  await page.waitForFunction(() => /\/\s*[1-9]/.test(document.querySelector(".playback, [aria-label*=Playback]")?.textContent ?? document.body.textContent), null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(100);
  rows.push(["Run (Rust simulator, trace)", `${Date.now() - t2} ms`]);

  // Fastest speed, then play.
  await page.getByLabel(/^Speed/).selectOption({ index: 6 });
  const pos = () => page.getByLabel("Timeline").inputValue().then(Number);
  const before = await pos();
  await page.getByRole("button", { name: "Play (Space)" }).click();
  const play = await frames(page, 2500);
  const after = await pos();
  check(after > before + 20, `playback moved the timeline (${before} -> ${after})`);
  rows.push(["playing at 16x", `${play.fps.toFixed(0)} fps, p95 frame ${play.p95.toFixed(1)} ms`]);
  check(play.fps > 30, `playback at ${play.fps.toFixed(0)} fps`);
  await page.getByRole("button", { name: /^(Pause|Play) \(Space\)$/ }).click();

  // Scrubbing: drag the timeline end to end.
  const bar = page.getByLabel("Timeline");
  const box = await bar.boundingBox();
  const scrub = frames(page, 1500);
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 0; i <= 60; i++) {
    await page.mouse.move(box.x + 2 + ((box.width - 4) * i) / 60, box.y + box.height / 2);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  const sc = await scrub;
  rows.push(["scrubbing", `${sc.fps.toFixed(0)} fps, p95 frame ${sc.p95.toFixed(1)} ms`]);
  check(sc.fps > 30, `scrubbing at ${sc.fps.toFixed(0)} fps`);

  const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  if (heap != null) rows.push(["JS heap after the run", `${heap} MB`]);

  console.log("\n| measure | result |\n|---|---|");
  for (const [a, b] of rows) console.log(`| ${a} | ${b} |`);
  fs.writeFileSync(path.join(OUT, "perf.json"), JSON.stringify(Object.fromEntries(rows), null, 1));
  await browser.close();
  console.log(failures ? `${failures} check(s) failed` : "all perf checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

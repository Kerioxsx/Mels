// End-to-end UI check against `vite preview` (which bridges to the real Rust
// simulator). Run: npm run build && npx vite preview & node tests/ui_smoke.cjs
// Writes screenshots to $SHOTS (default: tests/out).
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const URL = process.env.UI_URL || "http://localhost:4173/";
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

async function setSource(page, text) {
  // The whole program goes in through the store; the tabs show its parts.
  await page.evaluate((t) => window.__jeroo.getState().setSource(t), text);
  await page.waitForTimeout(50);
}

async function fps(page, ms) {
  return page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const gaps = [];
        let last = performance.now();
        const t0 = last;
        const f = (now) => {
          n++;
          gaps.push(now - last);
          last = now;
          if (now - t0 < ms) requestAnimationFrame(f);
          else {
            gaps.sort((a, b) => a - b);
            res({ fps: (n * 1000) / (now - t0), p95: gaps[Math.floor(gaps.length * 0.95)] });
          }
        };
        requestAnimationFrame(f);
      }),
    ms,
  );
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "1-loaded.png") });

  // Run the demo and watch it animate.
  await page.keyboard.press("Control+Enter");
  await page.waitForFunction(() => document.querySelector(".counter")?.textContent?.match(/^\d+\/(\d+)$/)?.[1] > 0);
  const total = Number((await page.textContent(".counter")).split("/")[1]);
  check(total === 25, `demo run has 25 action steps (got ${total})`);
  await page.selectOption('select[aria-label^="Speed"]', { label: "2×" });
  await page.evaluate(() => Object.assign(window.__jerooStats, { frames: 0, drawMs: 0, worst: 0 }));
  const f = await fps(page, 3000);
  const st = await page.evaluate(() => window.__jerooStats);
  check(f.fps >= 55, `playback runs at ${f.fps.toFixed(1)} fps (p95 frame gap ${f.p95.toFixed(1)} ms)`);
  check(st.frames > 100 && st.drawMs / st.frames < 4, `renderer drew ${st.frames} frames, ${(st.drawMs / st.frames).toFixed(2)} ms avg, ${st.worst.toFixed(1)} ms worst`);
  await page.screenshot({ path: path.join(OUT, "2-playing.png") });
  const playLine = await page.locator(".cm-play-line").count();
  check(playLine === 1, "editor highlights the line being played");

  await page.waitForFunction(() => document.querySelector(".banner-ok"), null, { timeout: 15000 });
  check(true, "demo finishes with the success banner");
  const cards = await page.locator(".jeroo-card").allTextContents();
  check(cards[0].includes("(8, 7)") && cards[0].includes("SOUTH") && cards[0].trim().endsWith("3"), `kim ends at (8, 7) SOUTH with 3 flowers: ${cards[0]}`);
  await page.screenshot({ path: path.join(OUT, "3-finished.png") });

  // Keyboard: Home, Right, Space outside the editor.
  await page.click(".inspector");
  await page.keyboard.press("Home");
  check((await page.textContent(".counter")) === `0/${total}`, "Home seeks to the start");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  check((await page.textContent(".counter")) === `2/${total}`, "Right arrow steps forward");
  const live = await page.textContent("#announcer");
  check(/Step 2: kim hops to row 2, column 3/.test(live), `live region announces steps: "${live}"`);
  await page.keyboard.press("ArrowLeft");
  check((await page.textContent(".counter")) === `1/${total}`, "Left arrow steps back");
  await page.keyboard.press("Space");
  await page.waitForTimeout(600);
  const playing = await page.getAttribute(".play-btn", "aria-label");
  check(playing.startsWith("Pause"), "Space starts playback");
  await page.keyboard.press("Space");

  // Typing a space in the editor must not toggle playback.
  await page.click("#code-tab-main");
  await page.click(".code-panel:not([hidden]) .cm-content");
  await page.keyboard.press("End");
  await page.keyboard.type(" ");
  check((await page.getAttribute(".play-btn", "aria-label")).startsWith("Play"), "Space in the editor types instead of playing");

  // Compile error shows as a lint diagnostic.
  await setSource(page, "@PYTHON\ndef a(self):\n    while self.isClear(AHEAD)\n        self.hop()\n@@\nj = Jeroo()\nj.a()\n");
  await page.waitForSelector("#code-tab-methods .code-tab-dot", { timeout: 3000 });
  check(true, "the Jeroo methods tab shows it has a problem");
  await page.click("#code-tab-methods");
  await page.waitForSelector(".code-panel:not([hidden]) .cm-lintRange-error", { timeout: 3000 });
  check(true, "missing colon is underlined as an error");
  await page.keyboard.press("Control+Enter");
  await page.waitForSelector(".banner-bad");
  const ban = await page.textContent(".banner-bad");
  check(ban.includes("Jeroo methods, line 2: missing colon"), `run reports the compile error: "${ban.trim()}"`);
  await page.screenshot({ path: path.join(OUT, "4-compile-error.png") });

  // A crash: the banner names the line, and jump-to-crash works.
  await setSource(page, "@PYTHON\n@@\nj = Jeroo(0, 0, NORTH)\nj.turn(RIGHT)\nj.hop(3)\nj.turn(LEFT)\nj.hop()\n");
  await page.keyboard.press("Control+Enter");
  await page.waitForSelector('button[aria-label="Jump to crash"]');
  await page.click('button[aria-label="Jump to crash"]');
  const crash = await page.textContent(".banner-bad");
  check(/Main method, line 5: j hopped off the island into the sea at row -1, column 3/.test(crash), `crash banner: "${crash.trim()}"`);
  await page.screenshot({ path: path.join(OUT, "5-crash.png") });

  // Reduced motion follows the OS setting.
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const p2 = await ctx2.newPage();
  await p2.goto(URL);
  await p2.waitForSelector(".cm-content");
  check((await p2.getAttribute(".app", "data-motion")) === "reduced", "prefers-reduced-motion selects reduced motion");
  const dur = await p2.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--dur-base").trim());
  check(dur === "0ms" || dur === "0s", `CSS durations are zero under reduced motion (${dur})`);
  await p2.keyboard.press("Control+Enter");
  await p2.waitForFunction(() => document.querySelector(".banner-ok"), null, { timeout: 15000 });
  check(true, "reduced-motion run still plays to the end");
  await p2.selectOption('select[aria-label="Motion"]', "off");
  check((await p2.getAttribute(".app", "data-motion")) === "off", "motion can be turned off");
  await p2.selectOption('select[aria-label="Motion"]', "full");
  const d2 = await p2.evaluate(() => getComputedStyle(document.querySelector(".app")).getPropertyValue("--dur-base").trim());
  check(d2 !== "0ms" && d2 !== "0s", `choosing full motion overrides the OS setting (${d2})`);

  // Narrow window: no horizontal scroll.
  const p3 = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p3.goto(URL);
  await p3.waitForSelector(".cm-content");
  const sw = await p3.evaluate(() => document.documentElement.scrollWidth);
  check(sw <= 390, `phone width has no horizontal scroll (scrollWidth ${sw})`);
  await p3.screenshot({ path: path.join(OUT, "6-narrow.png"), fullPage: true });

  check(errors.length === 0, `no console errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all UI checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

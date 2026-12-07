// M12: the Main method / Jeroo methods tabs and the swapped-coordinates fix,
// against `vite preview` (real Rust simulator through the bridge).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const FX = path.join(__dirname, "../../crates/jeroo-core/tests/fixtures");
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const fx = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });
const source = (page) => page.evaluate(() => window.__jeroo.getState().source);
const visibleText = (page) => page.locator(".code-panel:not([hidden]) .cm-content").innerText();

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");

  // The uploaded Beautify program: def main() layout, column-first Jeroos.
  await page.setInputFiles('input[aria-label="Open files"]', [fx("Beautify.jev"), fx("Beautify_def_main.jsc")]);
  await page.waitForFunction(() => /left = Jeroo\(0, 10/.test(window.__jeroo.getState().source), null, { timeout: 30000 });

  // Two tabs; the program is kept in the native layout with comments.
  const tabs = await page.locator(".code-tabs [role=tab]").allTextContents();
  check(tabs.join("|") === "Main method|Jeroo methods", `two tabs: ${tabs.join(", ")}`);
  const src = await source(page);
  check(src.startsWith("@PYTHON\n") && src.includes("\n@@\n") && !src.includes("def main"), "def main() layout turned into the native layout");
  check(src.includes("# 6 flowers"), "comments kept");
  await page.click("#code-tab-main");
  let main = await visibleText(page);
  check(/left = Jeroo\(0, 10, EAST, 13\)/.test(main) && !/def /.test(main), "Main method tab: the Jeroos and their calls, no defs");
  await page.click("#code-tab-methods");
  const methods = await visibleText(page);
  check(/def hopPlant\(self\):/.test(methods) && !/= Jeroo\(/.test(methods), "Jeroo methods tab: the defs only");
  // Arrow keys move between tabs.
  await page.focus("#code-tab-methods");
  await page.keyboard.press("ArrowLeft");
  check((await page.getAttribute("#code-tab-main", "aria-selected")) === "true", "ArrowLeft selects Main method");

  // Run: it crashes; the app offers to swap row and column.
  await page.getByRole("button", { name: /^Run/ }).click();
  await page.waitForFunction(() => !document.querySelector('[aria-label="Jump to end (End)"]')?.disabled, null, { timeout: 30000 });
  await page.getByRole("button", { name: "Jump to end (End)" }).click();
  const card = page.locator(".swap-card");
  await card.waitFor({ timeout: 10000 });
  const items = await card.locator("li").allTextContents();
  check(items.length === 4 && items[0].startsWith("Main method, line ") && items[0].includes("Jeroo(0, 10, EAST, 13) → Jeroo(10, 0, EAST, 13)"), `lists the 4 swaps: ${items[0]}`);
  await page.screenshot({ path: path.join(OUT, "m12-1-swap.png") });
  await card.getByRole("button", { name: "Swap them and run again" }).click();
  await page.waitForFunction(() => /left = Jeroo\(10, 0, EAST, 13\)/.test(window.__jeroo.getState().source), null, { timeout: 10000 });
  check((await source(page)).includes("# 6 flowers"), "the fix keeps comments");
  await page.waitForFunction(() => !document.querySelector('[aria-label="Jump to end (End)"]')?.disabled, null, { timeout: 30000 });
  await page.getByRole("button", { name: "Jump to end (End)" }).click();
  await page.waitForSelector(".banner-ok", { timeout: 10000 });
  check((await page.locator(".swap-card").count()) === 0, "runs without crashing; the card is gone");

  // Typing in a tab: a new line at the end stays, and the run uses it.
  await page.click("#code-tab-main");
  await page.click("#code-panel-main .cm-content");
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("left.turn(LEFT)");
  await page.waitForTimeout(300);
  main = await visibleText(page);
  check(/bottom\.solve\(\)\s*\n\s*left\.turn\(LEFT\)/.test(main), "typed line stays at the end of Main method");
  check(/\n@@\n[\s\S]*left\.turn\(LEFT\)\n?$/.test(await source(page)), "and is part of the program");
  await page.screenshot({ path: path.join(OUT, "m12-2-main-tab.png") });
  await page.click("#code-tab-methods");
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, "m12-3-methods-tab.png") });

  // An error in the other tab is marked on its tab.
  await page.click("#code-tab-main");
  await page.evaluate(() => {
    const s = window.__jeroo.getState();
    s.setSource(s.source.replace("def hopPlant(self):", "def hopPlant(self)"));
  });
  await page.waitForSelector("#code-tab-methods .code-tab-dot", { timeout: 5000 });
  check(true, "a problem in Jeroo methods puts a dot on that tab");

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all tab checks passed");
  process.exit(failures ? 1 : 0);
})();

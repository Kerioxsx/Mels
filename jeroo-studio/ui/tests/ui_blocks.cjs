// M14: the block editor against `vite preview`: code shows as blocks, a block
// dragged from the toolbox snaps in and writes code, the run plays with the
// block highlighted, code typed later shows as blocks, errors are explained.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const source = (page) => page.evaluate(() => window.__jeroo.getState().source);
const count = (page, type) => page.evaluate((t) => window.__blocks.ws.getBlocksByType(t, false).length, type);
const rect = (page, fn) =>
  page.evaluate((f) => {
    const b = new Function("ws", `return (${f})(ws)`)(window.__blocks.ws);
    const r = b.getSvgRoot().getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, fn.toString());

(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  const before = await source(page);

  // Switch to blocks: the demo program (2 Jeroos, 2 methods) is there.
  await page.getByRole("button", { name: "Blocks" }).click();
  await page.waitForSelector(".blocklySvg", { timeout: 20000 });
  await page.waitForFunction(() => window.__blocks?.ws.getBlocksByType("jeroo_main", false).length === 1, null, { timeout: 10000 });
  check((await count(page, "jeroo_method")) === 2 && (await count(page, "jeroo_create")) === 2, "demo shows as Main method, 2 Jeroo methods, 2 new-Jeroo blocks");
  check((await source(page)) === before, "opening blocks leaves the code alone");
  await page.screenshot({ path: path.join(OUT, "m14-1-blocks.png") });

  // Drag "hop" from the Actions flyout under the last block of Main method.
  await page.locator(".blocklyToolboxCategory", { hasText: "Actions" }).click();
  await page.waitForFunction(() => window.__blocks.ws.getFlyout()?.isVisible());
  const from = await rect(page, (ws) => ws.getFlyout().getWorkspace().getTopBlocks(true).find((b) => b.type === "jeroo_hop"));
  const last = await rect(page, (ws) => {
    let b = ws.getBlocksByType("jeroo_main", false)[0].getInputTargetBlock("BODY");
    while (b.getNextBlock()) b = b.getNextBlock();
    return b;
  });
  // At a human pace: Blockly starts a drag only after the pointer has moved.
  const sx = from.x + 30, sy = from.y + 15;
  const tx = last.x + 30, ty = last.y + last.h + 15;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await page.mouse.move(sx + ((tx - sx) * i) / 25, sy + ((ty - sy) * i) / 25);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForFunction(() => /ana\.hop\(\)\n$/.test(window.__jeroo.getState().source), null, { timeout: 5000 }).catch(() => {});
  const after = await source(page);
  check(/ana\.plant\(\)\nana\.hop\(\)\n$/.test(after), `dropped hop snaps under ana's last block and writes ana.hop(): ...${after.slice(-40).replace(/\n/g, "⏎")}`);
  await page.screenshot({ path: path.join(OUT, "m14-2-dragged.png") });

  // A block dropped into a Jeroo method acts on "this Jeroo" (self).
  await page.evaluate(() => {
    const { ws } = window.__blocks;
    const m = ws.getBlocksByType("jeroo_method", false)[0];
    const b = ws.newBlock("jeroo_turn");
    b.setFieldValue("ana", "WHO");
    b.initSvg();
    b.render();
    let tail = m.getInputTargetBlock("BODY");
    while (tail.getNextBlock()) tail = tail.getNextBlock();
    tail.nextConnection.connect(b.previousConnection);
  });
  await page.waitForFunction(() => /def pickRow\(self\):[\s\S]*?\n    self\.turn\(LEFT\)\n/.test(window.__jeroo.getState().source), null, { timeout: 5000 }).catch(() => {});
  check(/def pickRow\(self\):[\s\S]*?\n    self\.turn\(LEFT\)\n/.test(await source(page)), "inside a Jeroo method the block becomes self.turn(LEFT)");

  // Run from blocks: it plays, and the running block is highlighted.
  await page.getByRole("button", { name: /^Run/ }).click();
  await page.waitForFunction(() => document.querySelector(".play-btn")?.getAttribute("aria-label")?.startsWith("Pause"), null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const lit = await page.evaluate(() => document.querySelectorAll(".blocklyHighlighted").length);
  check(lit > 0, `a block is highlighted while the program plays (${lit})`);
  await page.screenshot({ path: path.join(OUT, "m14-3-playing.png") });
  await page.getByRole("button", { name: /Pause/ }).first().click().catch(() => {});

  // Back to code: the dragged line is there, in the Main method tab.
  await page.getByRole("button", { name: "Code" }).click();
  await page.click("#code-tab-main");
  const mainText = await page.locator("#code-panel-main .cm-content").innerText();
  check(/ana\.hop\(\)\s*$/.test(mainText), "Code view shows the line the block wrote");

  // Code changed elsewhere shows as blocks.
  await page.evaluate(() => window.__jeroo.getState().setSource("@PYTHON\n@@\nj = Jeroo(3, 4, SOUTH, 2)\nwhile j.isClear(AHEAD):\n    j.hop()\nif j.hasFlower():\n    j.plant()\nelif j.isNet(AHEAD):\n    j.toss()\nelse:\n    j.turn(LEFT)\n"));
  await page.getByRole("button", { name: "Blocks" }).click();
  await page.waitForFunction(() => window.__blocks?.ws.getBlocksByType("jeroo_while", false).length === 1, null, { timeout: 10000 });
  const fields = await page.evaluate(() => {
    const c = window.__blocks.ws.getBlocksByType("jeroo_create", false)[0];
    return [c.getFieldValue("NAME"), c.getFieldValue("ROW"), c.getFieldValue("COL"), c.getFieldValue("DIR"), c.getFieldValue("FLOWERS")];
  });
  check(JSON.stringify(fields) === JSON.stringify(["j", 3, 4, "SOUTH", 2]), `new-Jeroo block keeps row 3, column 4: ${fields}`);
  check((await count(page, "jeroo_if_else")) === 2, "if / elif / else shows as two if-else blocks");

  // A compile error: blocks explain and wait.
  await page.evaluate(() => window.__jeroo.getState().setSource("@PYTHON\n@@\nj = Jeroo(\n"));
  await page.waitForSelector(".block-note-bad", { timeout: 10000 });
  check(/Fix this in the code first/.test(await page.locator(".block-note-bad").innerText()), "a compile error says to fix the code first");

  // The choice is remembered.
  await page.reload();
  await page.waitForSelector(".blocklySvg", { timeout: 20000 });
  check(true, "Blocks stays selected after reloading");
  await page.getByRole("button", { name: "Code" }).click();

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all block checks passed");
  process.exit(failures ? 1 : 0);
})();

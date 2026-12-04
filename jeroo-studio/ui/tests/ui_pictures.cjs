// M6 UI flow against `vite preview`: a lab PDF with a starting and an ending
// island picture (drawn at test time by engine/tests/vision_synth.py) is
// read on import. The Pictures sheet shows each picture with the grid the
// engine found and what it read; cells can be corrected by mouse or
// keyboard, and a correction is taught and read back.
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
J = [(0, 0, "EAST")]
end = S.render(rows, [(1, 0, "SOUTH")])
pdf = S.lab_pdf([(S.render(rows, J), end)])
print(json.dumps({"pdf": base64.b64encode(pdf).decode(), "jev": S.jev(rows)}))`;
  const v = JSON.parse(execFileSync(PY, ["-c", script, SYNTH]).toString());
  return {
    rows: v.jev.trim().split("\n"),
    files: [
      { name: "07.Picture_Lab_1.pdf", mimeType: "application/pdf", buffer: Buffer.from(v.pdf, "base64") },
      { name: "PictureLab.jev", mimeType: "text/plain", buffer: Buffer.from(v.jev) },
    ],
  };
};

(async () => {
  const { rows, files } = lab();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");

  await page.setInputFiles('input[aria-label="Open files"]', files);
  await page.waitForSelector(".toast", { timeout: 30000 });
  const toast = await page.textContent(".toast");
  check(/1 starting and 1 ending/.test(toast), `import reads the pictures: ${toast.replace(/\s+/g, " ").slice(0, 160)}`);

  // Open the sheet from the project bar.
  await page.getByRole("button", { name: /^Pictures/ }).click();
  await page.waitForSelector(".pic-card img", { timeout: 30000 });
  const cards = page.locator(".pic-card");
  check((await cards.count()) === 2, "two pictures shown, side by side");
  check((await cards.nth(0).getAttribute("data-role")) === "start" && (await cards.nth(1).getAttribute("data-role")) === "end", "left is the start, right the end");
  check(/PictureLab\.jev/.test(await cards.nth(0).textContent()), "matched to its map");
  check(/learned from map/.test(await cards.nth(0).textContent()), "tile looks learned from the map");
  check((await page.locator(".pic-card").first().locator(".pic-lattice line").count()) === 50, "grid overlay drawn (25 + 25 lines)");

  // The read-back island matches the map.
  const readRows = await page.evaluate(() => {
    const svg = document.querySelector(".pic-card .pic-readback");
    const out = Array.from({ length: 24 }, () => Array(24).fill("?"));
    const ch = { "rb-clear": ".", "rb-net": "N", "rb-water": "W", "rb-flower": "F" };
    for (const r of svg.querySelectorAll("rect[class^='rb-']")) out[+r.getAttribute("y")][+r.getAttribute("x")] = ch[r.getAttribute("class")] ?? "?";
    return out.map((x) => x.join(""));
  });
  check(readRows.join("\n") === rows.join("\n"), "start picture reads exactly as the map");
  const jeroo = await page.locator(".pic-card").first().locator(".rb-jeroo").textContent();
  check(jeroo === "→", "Jeroo read facing east");
  check((await page.locator(".pic-card").nth(1).locator(".rb-jeroo").textContent()) === "↓", "ending Jeroo read facing south");
  await page.screenshot({ path: path.join(OUT, "m6-1-pictures.png") });

  // Keyboard: focus the start picture, move to row 3 column 3, correct it.
  const grid = page.locator(".pic-card").first().locator(".pic-grid");
  await grid.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 24; i++) await page.keyboard.press("ArrowUp");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  const said = await page.textContent('[data-testid="pic-readout"]');
  const want = { ".": "grass", N: "net", W: "water", F: "flower" }[rows[3][3]];
  check(said.startsWith(`Row 3, column 3: ${want}`), `readout names the cell: "${said}"`);
  check((await page.locator(".pic-card").first().locator(".pic-cursor").count()) === 2, "cursor shown on picture and read-back");

  await page.keyboard.press("Enter");
  await page.waitForSelector('.pic-menu[role="menu"]');
  const inMenu = await page
    .waitForFunction(() => document.activeElement?.getAttribute("role") === "menuitem", null, { timeout: 3000 })
    .then(() => true, () => false);
  check(inMenu, "Enter opens the correction menu with focus inside");
  await page.screenshot({ path: path.join(OUT, "m6-2-correct-a-cell.png") });
  await page.keyboard.press("Escape");
  check((await page.locator(".pic-menu").count()) === 0 && (await page.locator(".pictures-sheet").count()) === 1, "Escape closes the menu, not the sheet");

  // Teach the cell as the opposite of what it is: the read-back follows.
  const flip = rows[3][3] === "N" ? "clear" : "net";
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: flip === "net" ? /Net/ : /Grass/ }).click();
  await page.waitForFunction(
    (f) => {
      const r = document.querySelector('.pic-card .pic-readback rect[x="3"][y="3"]');
      return r && r.getAttribute("class") === (f === "net" ? "rb-net" : "rb-clear");
    },
    flip,
    { timeout: 30000 },
  );
  check(true, `taught cell reads as taught (${flip})`);
  check((await page.locator(".pic-card").first().locator(".pic-taught").count()) >= 1, "taught cell marked");
  check(/Forget 1 taught cell/.test(await page.textContent(".pictures-sheet header")), "taught cells can be forgotten");
  check(/Taught row 3, column 3/.test(await page.textContent('[data-testid="pic-readout"]')), "correction announced");

  // Teach mode: paint with a brush by clicking.
  await page.getByRole("button", { name: "Teach" }).click();
  check((await page.getByRole("button", { name: "Teach" }).getAttribute("aria-pressed")) === "true", "Teach mode toggles");
  await page.getByRole("radio", { name: /Water/ }).click();
  const rb = page.locator(".pic-card").first().locator(".pic-readback");
  const box = await rb.boundingBox();
  await page.mouse.click(box.x + (5.5 / 24) * box.width, box.y + (10.5 / 24) * box.height);
  await page.waitForFunction(() => document.querySelector('.pic-card .pic-readback rect[x="5"][y="10"]')?.getAttribute("class") === "rb-water", null, { timeout: 30000 });
  check(true, "click in Teach mode paints the chosen tile");

  // Forget: back to what was read.
  await page.getByRole("button", { name: /Forget 2 taught cells/ }).click();
  await page.waitForFunction((t) => document.querySelector('.pic-card .pic-readback rect[x="5"][y="10"]')?.getAttribute("class") === t, { ".": "rb-clear", N: "rb-net", W: "rb-water", F: "rb-flower" }[rows[10][5]], { timeout: 30000 });
  check(true, "forgetting restores the reading");

  // Reduced motion: amber cells do not pulse.
  const anim = await page.evaluate(() => {
    document.querySelector(".app").setAttribute("data-motion", "reduced");
    const svg = document.querySelector(".pic-view svg");
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    r.setAttribute("class", "pic-unsure");
    svg.appendChild(r);
    const name = getComputedStyle(r).animationName;
    r.remove();
    return name;
  });
  check(anim === "none", "no pulse with reduced motion");

  await page.keyboard.press("Escape");
  await page.waitForSelector(".pictures-sheet", { state: "detached" });
  check(true, "Escape closes the sheet");

  check(errors.length === 0, `no page errors ${errors.join(" | ")}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all UI picture checks passed");
  process.exit(failures ? 1 : 0);
})();

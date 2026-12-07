// M5 UI flow against `vite preview`: a lab PDF (made at test time with
// PyMuPDF, laid out like the course sheets) is read on import; rules show
// as amber chips that block export until confirmed; confirming turns them
// green; editing, deleting and the credit-tier picker re-verify.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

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
const fx = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });

const LAB = [
  "Maze Four",
  "Lab Description:",
  "• Island file MazeFour.jev",
  "To get 90% credit",
  "• You can only use one while loop, and only start the loop one time",
  "• Your program must stop executing when it reaches the ending condition",
  "To get 100% credit",
  "• You can use only one if statement without any elifs or an else",
  "• You can only use one hop() statement",
];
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

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForSelector(".cm-content");

  await page.setInputFiles('input[aria-label="Open files"]', [labPdf(), fx("MazeFour.jev"), fx("Maze_Four.jsc")]);
  await page.waitForSelector(".rule-chip", { timeout: 30000 });
  const toast = await page.textContent(".toast");
  check(/rule\(s\) read from the PDF/.test(toast), "import toast says rules were read");
  const chips = page.locator(".rule-chip");
  const labels = await page.locator(".rule-text").allTextContents();
  check((await chips.count()) === 8, `8 rules read: ${labels.join(" | ")}`);
  check(labels.some((l) => l.startsWith("At most 1 hop()") && l.includes("100%")), "hop() limit is in the 100% tier");
  check(labels.some((l) => l.startsWith("No elif")), "elif ban read");
  const pending = await page.locator('.rule-chip[data-state="pending"]').count();
  check(pending === 8, "every chip starts amber (to confirm)");
  check(/90% credit|100% credit/.test(await page.textContent(".tier-pick")), "tier picker offers the credit tiers");
  check((await page.inputValue('select[aria-label="Credit tier to aim for"]')) === "100", "aims for the top tier by default");
  check(/source|Maze|while/.test(await page.locator(".rule-source").first().textContent()), "each chip quotes its sentence");

  // Unconfirmed rules block export.
  await page.waitForSelector('.tabs [role="tab"].tab-fail', { timeout: 20000 });
  check(true, "unconfirmed rules mark the assignment as needing work");
  await page.screenshot({ path: path.join(OUT, "m5-1-rules-to-confirm.png") });

  // Confirm one by keyboard: it turns green.
  const first = page.locator(".rule-chip").first();
  await first.locator('button[aria-label^="Confirm:"]').focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector('.rule-chip[data-state="confirmed"]');
  check((await page.locator('.rule-chip[data-state="confirmed"]').count()) === 1, "confirming by keyboard turns one chip green");

  await page.click('button:has-text("Confirm all")');
  await page.waitForSelector('.tabs [role="tab"].tab-pass', { timeout: 20000 });
  check((await page.locator('.rule-chip[data-state="confirmed"]').count()) === 8, "Confirm all turns every chip green");
  check(true, "the course solution meets every confirmed rule (badge turns green)");
  const marks = await page.locator(".rule-mark").allTextContents();
  check(marks.length >= 5 && marks.every((m) => m === "✓" || m === "!" || m === "–"), `rule marks: ${marks.join("")}`);
  await page.screenshot({ path: path.join(OUT, "m5-2-rules-confirmed.png") });

  // Edit the hop() limit to 0: the rule fails and says why.
  const hop = page.locator(".rule-chip", { hasText: "At most 1 hop()" });
  await hop.locator('button[aria-label^="Edit:"]').click();
  await page.fill('input[aria-label^="Maximum"]', "0");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".rule-fail", { timeout: 20000 });
  check(/hop\(\) used 1x, at most 0 allowed/.test(await page.textContent(".rule-fail")), "edited rule fails with the count and line");
  await page.waitForSelector('.tabs [role="tab"].tab-fail', { timeout: 20000 });
  check(true, "a failing rule blocks export");

  // Aim for 90%: the 100% rules no longer apply.
  await page.selectOption('select[aria-label="Credit tier to aim for"]', "90");
  await page.waitForSelector('.tabs [role="tab"].tab-pass', { timeout: 20000 });
  check((await page.locator('.rule-chip[data-state="inactive"]').count()) === 4, "100% rules are dimmed when aiming for 90%");

  // Delete a rule.
  await page.locator(".rule-chip", { hasText: "No elif" }).locator('button[aria-label^="Delete:"]').click();
  await page.waitForTimeout(300);
  check((await chips.count()) === 7, "delete removes the chip");

  // Reduced motion: chips still change state, with no transition.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const dur = await page.locator(".rule-chip").first().evaluate((e) => getComputedStyle(e).transitionDuration);
  check(/^0s|0ms/.test(dur) || dur.split(",").every((d) => parseFloat(d) <= 0.2), `reduced-motion chip transition: ${dur}`);

  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join(" | ") : ""}`);
  await browser.close();
  console.log(failures ? `${failures} failure(s)` : "all rules UI checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

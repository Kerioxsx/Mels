// M10 UI flow against `vite preview` started with
//   JEROO_CONFIG_DIR, JEROO_TEST_KEYSTORE (test key store) and
//   JEROO_LLM_MOCK=tests/assist_mock.json (canned model answers, no network).
// The model assist is off by default and its buttons are hidden; Settings
// stores the key (never shown again, never in a reply); every ask shows
// what will be sent first; suggestions are picked by the user, arrive
// unconfirmed with a "model" badge, and the verifier checks them.
const { chromium } = require("playwright");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const URL = process.env.UI_URL || "http://localhost:4173/";
const FX = path.join(__dirname, "../../crates/jeroo-core/tests/fixtures");
const OUT = process.env.SHOTS || path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const PY = process.platform === "win32" ? "python" : "python3";
const KEY = "sk-ant-ui-test-7f3a9c";

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
const fx = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.from(fs.readFileSync(path.join(FX, name), "utf8").replace(/\r\n/g, "\n")) });
const LAB = ["Maze Four", "Lab Description:", "• Island file MazeFour.jev", "• Repetition must be written out by hand in this lab."];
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
  const replies = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("response", async (r) => {
    if (r.url().includes("/__jeroo/api/")) replies.push(await r.text().catch(() => ""));
  });
  // Start from the default (an earlier run may have stopped half way).
  for (const [cmd, body] of [["assist_clear_key", {}], ["assist_settings", { enabled: false, model: "" }]]) {
    await fetch(new globalThis.URL(`/__jeroo/api/${cmd}`, URL), { method: "POST", body: JSON.stringify(body) });
  }
  await page.goto(URL);
  await page.waitForSelector(".cm-content");
  await page.setInputFiles('input[aria-label="Open files"]', [labPdf(), fx("MazeFour.jev"), fx("Maze_Four.jsc")]);
  await page.waitForSelector(".toast", { timeout: 30000 });

  // Off by default: no model buttons anywhere.
  await page.getByRole("button", { name: /^Review$/ }).click();
  const review = page.getByRole("dialog", { name: /Review/ });
  await review.waitFor();
  check((await review.getByRole("button", { name: /Ask the model/ }).count()) === 0, "assist is off by default: no model buttons in Review");
  await page.keyboard.press("Escape");
  await review.waitFor({ state: "detached" });

  // Settings: save a key, turn the assist on.
  await page.getByRole("button", { name: /^Settings$/ }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.waitFor();
  const toggle = settings.getByRole("checkbox", { name: "Use the model assist" });
  await page.waitForFunction(() => !document.querySelector('input[type=checkbox][disabled]'));
  check(!(await toggle.isChecked()), "the assist checkbox starts unchecked");
  check(/No key saved/.test(await settings.getByTestId("key-state").textContent()), "no key at first");
  const keyBox = settings.getByLabel("API key");
  check((await keyBox.getAttribute("type")) === "password", "the key field hides what is typed");
  await keyBox.fill(KEY);
  await settings.getByRole("button", { name: "Save key" }).click();
  await settings.getByText(/A key is saved/).waitFor();
  check((await keyBox.inputValue()) === "", "the field is cleared after saving: the key is not shown again");
  await toggle.check();
  await page.waitForFunction(() => document.querySelector('input[type=checkbox]:checked') !== null);
  await page.waitForTimeout(700); // let the sheet finish appearing
  await page.screenshot({ path: path.join(OUT, "m10-1-settings.png") });
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });

  // Ask for the rules: the preview comes first.
  await page.getByRole("button", { name: /^Review$/ }).click();
  await review.waitFor();
  await review.getByRole("button", { name: "Ask the model", exact: true }).click();
  const assist = page.getByRole("dialog", { name: /Ask the model to read the rules/ });
  await assist.waitFor();
  const preview = assist.getByTestId("assist-preview");
  await preview.locator(".assist-text").first().waitFor({ timeout: 30000 });
  const sent = await preview.textContent();
  check(/api\.anthropic\.com/.test(sent) && /claude-opus-5-5/.test(sent), "preview names the destination and the model");
  check(/--- page 1 ---/.test(sent) && /written out by hand/.test(sent), "preview shows the page text that will be sent");
  check(!sent.includes(KEY), "the key is not in the preview");
  await page.waitForTimeout(700); // let the sheet finish appearing
  await page.screenshot({ path: path.join(OUT, "m10-2-preview.png") });

  await assist.getByRole("button", { name: "Send this" }).click();
  const result = assist.getByTestId("assist-result");
  await result.waitFor({ timeout: 30000 });
  const items = result.getByRole("checkbox");
  check((await items.count()) === 1, "one suggestion fits; the off-island one is left out");
  check(/No while/.test(await result.textContent()) && /model/.test(await result.textContent()), "the suggestion is shown with a model badge");
  check(/Left out/.test(await result.textContent()), "what did not fit is listed, not hidden");
  await page.waitForTimeout(700); // let the sheet finish appearing
  await page.screenshot({ path: path.join(OUT, "m10-3-suggestions.png") });
  await assist.getByRole("button", { name: "Add selected" }).click();
  await assist.waitFor({ state: "detached" });
  check(await review.isVisible(), "closing the assist leaves Review open");
  const chip = review.locator(".rule-chip", { hasText: "No while" });
  await chip.waitFor();
  check((await chip.getAttribute("data-state")) === "open", "the added rule is unconfirmed");
  check((await chip.locator(".rule-badge-llm").count()) === 1, "and marked as the model's");
  await page.keyboard.press("Escape");
  await review.waitFor({ state: "detached" });

  // Confirmed, the verifier checks it like any rule: the course code uses while.
  const panelChip = page.locator(".rule-chip", { hasText: "No while" });
  await panelChip.locator('button[aria-label^="Confirm:"]').click();
  await page.waitForSelector(".rule-fail", { timeout: 20000 });
  check(/while is used/.test(await page.textContent(".rule-fail")), "the confirmed suggestion is verified: the code fails it");

  // Remove the key and turn the assist off again.
  await page.getByRole("button", { name: /^Settings$/ }).click();
  await settings.waitFor();
  await settings.getByRole("button", { name: "Remove key" }).click();
  await settings.getByText(/No key saved/).waitFor();
  await settings.getByRole("checkbox", { name: "Use the model assist" }).uncheck();
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");

  check(!replies.some((t) => t.includes(KEY)), `no reply from the app ever carries the key (${replies.length} replies)`);
  const stored = await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
  check(!stored.includes(KEY), "the key is not in browser storage");
  check(errors.length === 0, `no page errors ${errors.join("; ")}`);
  await browser.close();
  console.log(failures ? `${failures} check(s) failed` : "all checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

"use strict";
// Issue #20: open standalone headerless instance Turtle, export it and reopen it, using only user actions.
// Run through tests/test_e2e.py. Env: BASE_URL; optional OUT_DIR (exports) and SHOT_DIR (PNG evidence).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "abox-roundtrip.ttl");
const INVALID = path.join(ROOT, "tests", "fixtures", "abox-invalid.ttl");
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "abox-e2e-"));
const SHOTS = process.env.SHOT_DIR || "";
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

async function openInstanceData(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
}

async function exportInstanceTtl(page, dest) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Instance data · ABox/ }).click();
  await (await download).saveAs(dest);
  return fs.readFileSync(dest, "utf8");
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };

    const dialog = page.getByRole("dialog", { name: "Could not open instance data" });

    // 1. Open a dataset alone: no ontology, shapes or header were loaded, and nothing is reported as wrong.
    await openInstanceData(page, FIXTURE);
    await page.getByText("room-101").first().waitFor();
    assert.ok(await page.getByText("room-102").first().isVisible());
    assert.equal(await dialog.count(), 0, "headerless data opens without a diagnostic");
    await shot("01-loaded-standalone.png");

    // 2. Export. Graph semantics (lexical forms, blank nodes) are checked by tests/test_e2e.py on the files.
    const first = await exportInstanceTtl(page, path.join(OUT, "export-1.ttl"));
    assert.ok(first.trim().length > 0);

    // 3. Reopen the export from a fresh page state and export again.
    await page.reload();
    await openInstanceData(page, path.join(OUT, "export-1.ttl"));
    await page.getByText("room-101").first().waitFor();
    await exportInstanceTtl(page, path.join(OUT, "export-2.ttl"));
    await shot("02-reopened-after-export.png");

    // 4. Invalid Turtle: a persistent dialog explains the error and the current dataset stays.
    await openInstanceData(page, INVALID);
    await dialog.waitFor();
    const message = await dialog.innerText();
    assert.match(message, /line\s*\d+|parse|syntax|turtle/i, "diagnostic explains the parse error: " + message);
    assert.ok(await page.getByText("room-101").first().isVisible(), "prior dataset still shown");
    await shot("03-invalid-turtle-error.png");
    await dialog.getByRole("button", { name: /close|dismiss|ok/i }).first().click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.getByText("room-999").locator("visible=true").count(), 0, "no triple of the invalid file was imported");
    await exportInstanceTtl(page, path.join(OUT, "export-3.ttl"));

    assert.deepEqual(errors, []);
    console.log("abox-roundtrip: ok");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

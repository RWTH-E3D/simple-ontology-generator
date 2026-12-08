// Issue #33 (layer 1): the change log of a dataset and its provenance as PROV-O.
// tests/test_e2e.py checks the written files with rdflib.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "abox-roundtrip.ttl");
const OUT = process.env.OUT_DIR;
const EX = "https://example.org/building#";
fs.mkdirSync(OUT, { recursive: true });

const subject = (page, local) => page.locator(`.instance-subject[aria-label="${EX}${local}"]`);
const inspector = (page) => page.locator("#instance-inspector");
const applyBtn = (page) => inspector(page).locator(".editor-actions .btn.primary");

async function openInstanceData(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
  await subject(page, "room-101").waitFor();
}
async function exportItem(page, item, dest) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await (await download).saveAs(dest);
  return fs.readFileSync(dest, "utf8");
}
async function setArea(page, value) {
  await subject(page, "room-101").click();
  await inspector(page).getByLabel("Value of ex:area", { exact: true }).fill(value);
  await applyBtn(page).click();
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    await openInstanceData(page, FIXTURE);

    // 1. Nothing exported yet: no provenance file, a message says why.
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Provenance · PROV-O/ }).click();
    await page.locator(".toast", { hasText: "export the instance data first" }).waitFor();

    // 2. Edit, undo, redo, then export: version 1.
    await setArea(page, "24");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    await exportItem(page, /^Instance data · ABox/, path.join(OUT, "v1.ttl"));
    // 3. Exporting again unchanged gives the same bytes: no new version.
    await exportItem(page, /^Instance data · ABox/, path.join(OUT, "v1-again.ttl"));

    // 4. One more edit and export: version 2, derived from version 1.
    await setArea(page, "25");
    await exportItem(page, /^Instance data · ABox/, path.join(OUT, "v2.ttl"));

    // 5. The log survives a reload; an edit after the last export is reported, not described.
    await page.waitForTimeout(700);
    await page.reload();
    await subject(page, "room-101").waitFor();
    await setArea(page, "26");
    await exportItem(page, /^Provenance · PROV-O/, path.join(OUT, "abox-roundtrip.prov.ttl"));
    await page.locator(".toast", { hasText: "1 action since the last export is not described" }).waitFor();

    assert.deepEqual(errors, []);
    console.log("PASS provenance: log of edits and exports, PROV-O versions, kept across a reload");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

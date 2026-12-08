"use strict";
// A Turtle file dropped onto the ABox view binds as instance data (it has no
// owl:Ontology); dropped onto the TBox canvas, an ontology opens as a project.
// Run through tests/test_e2e.py. Env: BASE_URL.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const ABOX = path.join(ROOT, "tests", "fixtures", "abox-roundtrip.ttl");
const TBOX = path.join(ROOT, "tests", "fixtures", "tbox.ttl");
const EX = "https://example.org/building#";

/** Drop a file on the page as the browser does: a drop event with its DataTransfer. */
async function drop(page, file) {
  await page.evaluate(([name, text]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], name, { type: "text/turtle" }));
    document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [path.basename(file), fs.readFileSync(file, "utf8")]);
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);

    // 1. ABox view: the headerless instance file binds as a dataset.
    await page.getByRole("button", { name: "ABox", exact: true }).click();
    await drop(page, ABOX);
    await page.locator(`.instance-subject[aria-label="${EX}room-101"]`).waitFor();
    await page.locator('[data-dataset="abox-roundtrip.ttl"]').waitFor();
    assert.equal(await page.locator(".import-dialog, dialog[open]").count(), 0, "no ontology import error");

    // 2. TBox view: an ontology file still opens as a project in a new tab.
    const before = (await page.evaluate(() => window.__ontologyCanvas.docs())).length;
    await page.getByRole("button", { name: "TBox", exact: true }).click();
    await drop(page, TBOX);
    await page.waitForFunction((n) => window.__ontologyCanvas.docs().length > n, before);
    const docs = await page.evaluate(() => window.__ontologyCanvas.docs());
    assert.equal(docs.find((d) => d.active).ontoIRI, "https://example.org/onto/bldg/", JSON.stringify(docs));

    assert.deepEqual(errors, []);
    console.log("PASS drop: Turtle in the ABox view binds as instance data; in the TBox view opens a project");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

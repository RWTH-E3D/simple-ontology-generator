"use strict";
// Issue #26: what an ontology change means for bound datasets. Changed rules make a
// report out of date, by name; an annotation does not. A term the data uses that is
// no longer defined is named. Undo and redo of ontology edits say the same; nothing
// is blocked. Env: BASE_URL, OUT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const OUT = process.env.OUT_DIR;
fs.mkdirSync(OUT, { recursive: true });
const DATA = path.join(OUT, "building.ttl");
fs.writeFileSync(DATA, `@prefix ex: <https://example.org/building#> .
ex:Room101 a ex:Room .
ex:window1 a ex:Window .
`);
const PROJECT = {
  metadata: { ontoIRI: "https://example.org/building", defaultPrefix: "ex", prefixes: ["ex=https://example.org/building#"] },
  classes: [{ id: "ex:Room", label_en: "Room" }, { id: "ex:Window", label_en: "Window" }],
  data_properties: [{ id: "ex:location", domain: ["ex:Room"] }],
  node_shapes: [{ id: "ex:RoomShape", targetClass: ["ex:Room"] }],
  property_shapes: [{ shape: "ex:RoomShape", path: "ex:location", minCount: "1" }],
};

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "building.json"), PROJECT);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
    await (await chooser).setFiles(DATA);
    await page.locator(".instance-subject").first().waitFor();

    const badges = page.locator(".instance-subject .count-badge");
    const toast = page.locator("#toast");
    const toastWith = (text) => page.locator("#toast", { hasText: text }).waitFor();
    const view = (v) => page.evaluate((x) => window.__ontologyCanvas.setView(x), v);

    // A report: Room101 has no location.
    await page.locator("#instance-validate").click();
    await toastWith("1 violation");
    assert.equal(await badges.count(), 1);

    // 1. A label is an annotation: the report stays current and nothing is said.
    await view("canvas");
    await page.locator("#term-lists .term", { hasText: /^ex:Room$/ }).click();
    await page.fill('[data-f="label_en"]', "Room (renamed)");
    await page.press('[data-f="label_en"]', "Tab");
    assert.doesNotMatch(await toast.innerText(), /Rules changed|No longer defined/);
    await view("instances");
    assert.equal(await badges.count(), 1, "the report is still current");

    // 2. A rule changes: the report is out of date, and the toast and the report name the rule.
    await view("shapes");
    await page.locator(".shape-card .shape-table tbody tr").first().click();
    await page.fill('[data-f="ps-min"]', "2");
    await page.press('[data-f="ps-min"]', "Enter");
    await toastWith("Rules changed (ex:RoomShape › ex:location): the report of building.ttl is out of date. Validate again.");
    await view("instances");
    assert.equal(await badges.count(), 0, "an out-of-date report marks nothing");
    if (await page.locator("#instance-report-btn").isVisible()) await page.locator("#instance-report-btn").click();
    assert.match(await page.locator("#instance-report .report-stale").innerText(), /The rules changed after this run: ex:RoomShape › ex:location\./);

    // 3. Undoing the rule change brings the report back to current; it is not blocked.
    await page.keyboard.press("Escape");
    await page.locator("#undo-btn").click();
    await page.waitForFunction(() => window.__ontologyCanvas.project.property_shapes[0].minCount === "1");
    assert.equal(await badges.count(), 1, "the rules are as they were at the run");

    // 4. Deleting a class the data uses: named, with its uses; then undo and redo.
    await view("canvas");
    await page.click('[data-node="ex:Window"]');
    await page.keyboard.press("Delete");
    await toastWith("No longer defined in the TBox, but used by instance data: ex:Window (1 use). See Problems.");
    assert.equal((await page.evaluate(() => window.__ontologyCanvas.project.classes)).length, 1, "the edit is not blocked");
    await page.evaluate(() => { document.getElementById("toast").hidden = true; });
    await page.locator("#undo-btn").click();
    await page.waitForFunction(() => window.__ontologyCanvas.project.classes.length === 2);
    assert.ok(await toast.isHidden(), "the undo restores the term: nothing to say");
    await page.locator("#redo-btn").click();
    await toastWith("No longer defined in the TBox, but used by instance data: ex:Window (1 use)");

    assert.deepEqual(errors, []);
    console.log("PASS tbox impact: annotation silent, rule change named, undo current again, undefined term named");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

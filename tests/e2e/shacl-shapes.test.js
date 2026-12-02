"use strict";
// SHACL shapes view: editing node and property shapes, live checks and validation, run through tests/test_e2e.py.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const API = { "X-Ontology-Canvas": "1" };
const DATA = `@prefix ex: <https://example.org/building#> .
ex:room-12 a ex:Room .
ex:room-14 a ex:Room ; ex:identifier "rm-14" ; ex:area -3.0 .
ex:room-20 a ex:Room ; ex:identifier "RM-20" ; ex:hasWindow ex:door-3 .
`;

(async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "shacl-e2e-"));
  const dataFile = path.join(out, "rooms.ttl");
  fs.writeFileSync(dataFile, DATA);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(process.env.BASE_URL);
    await page.evaluate(() => { try { localStorage.clear(); } catch { /* ignore */ } });
    await page.reload();
    const project = () => page.evaluate(() => window.__ontologyCanvas.project);
    const lintErrors = async () => (await page.evaluate(() => window.__ontologyCanvas.lint())).filter((m) => m.sev === "error");
    const example = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "example.json"), "utf8"));
    await page.evaluate((p) => window.__ontologyCanvas.load(p), example);

    // The shape sheets survive a load and save unchanged.
    let p = await project();
    assert.deepEqual(p.node_shapes, example.node_shapes);
    assert.deepEqual(p.property_shapes, example.property_shapes);
    assert.ok(p.metadata.prefixes.includes("sh=http://www.w3.org/ns/shacl#"));
    assert.deepEqual(await lintErrors(), []);

    // The Shapes view lists the node shape with its three constraints.
    assert.equal(await page.locator("#shapes-count").innerText(), "4");
    await page.click("#view-shapes");
    assert.equal(await page.evaluate(() => window.__ontologyCanvas.view()), "shapes");
    assert.equal(await page.locator(".shape-card").count(), 1);
    assert.equal(await page.locator(".shape-card .shape-table tbody tr").count(), 3);
    assert.match(await page.locator(".shape-card").innerText(), /ex:hasWindow[\s\S]*WARNING/i);

    // A node shape for a class, from the class inspector.
    await page.locator("#term-lists .term", { hasText: /^ex:Window$/ }).click();
    await page.locator(".inspector .section", { hasText: "SHACL shapes" }).getByRole("button", { name: "+ Node shape" }).click();
    p = await project();
    assert.equal(p.node_shapes.length, 2);
    assert.deepEqual(p.node_shapes[1].targetClass, ["ex:Window"]);
    assert.equal(p.node_shapes[1].id, "ex:WindowShape");
    assert.equal(await page.locator(".shape-card").count(), 2);

    // A property constraint: path, counts and a live check that mirrors the generator.
    await page.locator(".shape-card").nth(1).getByRole("button", { name: "+ Property constraint" }).click();
    await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.f === "path");
    await page.keyboard.type("ex:identifier");
    await page.keyboard.press("Enter");
    await page.fill('[data-f="ps-min"]', "1");
    await page.press('[data-f="ps-min"]', "Enter");
    await page.fill('[data-f="ps-max"]', "x");
    await page.press('[data-f="ps-max"]', "Enter");
    assert.ok((await lintErrors()).some((m) => /maxCount needs a non-negative integer/.test(m.msg)));
    await page.fill('[data-f="ps-max"]', "1");
    await page.press('[data-f="ps-max"]', "Enter");
    assert.deepEqual(await lintErrors(), []);
    p = await project();
    assert.deepEqual([p.property_shapes[3].shape, p.property_shapes[3].path, p.property_shapes[3].minCount, p.property_shapes[3].maxCount],
      ["ex:WindowShape", "ex:identifier", "1", "1"]);

    // Make it shareable, then reuse it in the room shape.
    await page.getByRole("button", { name: "Make shareable…" }).click();
    assert.equal(await page.inputValue("#share-id"), "ex:IdentifierShape2");
    await page.fill("#share-id", "ex:WindowIdShape");
    await page.getByRole("button", { name: "Make shareable", exact: true }).click();
    p = await project();
    assert.deepEqual([p.property_shapes[3].id, p.property_shapes[3].shape], ["ex:WindowIdShape", ""]);
    assert.deepEqual(p.node_shapes[1].property, ["ex:WindowIdShape"]);
    await page.locator(".shape-card").first().getByRole("button", { name: "Reuse a shared shape…" }).click();
    await page.selectOption("#reuse-id", "ex:WindowIdShape");
    await page.getByRole("button", { name: "Reuse", exact: true }).click();
    p = await project();
    assert.deepEqual(p.node_shapes[0].property, ["ex:IdentifierShape", "ex:WindowIdShape"]);
    const check = await page.evaluate(async ([pr, hdr]) =>
      (await fetch("api/validate", { method: "POST", headers: hdr, body: JSON.stringify(pr) })).json(), [p, API]);
    assert.ok(check.ok, JSON.stringify(check));

    // Undo the reuse; validate rooms.ttl through the dialog.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    assert.deepEqual((await project()).node_shapes[0].property, ["ex:IdentifierShape"]);
    await page.getByRole("button", { name: "Validate data…" }).click();
    await page.setInputFiles("#validate-file", dataFile);
    await page.locator(".file-row", { hasText: "rooms.ttl" }).waitFor();
    assert.equal(await page.isChecked("#validate-include"), true);
    await page.locator("#validate-dialog").getByRole("button", { name: "Validate", exact: true }).click();
    await page.locator(".report").waitFor();
    const report = await page.evaluate(() => window.__ontologyCanvas.report());
    assert.equal(report.conforms, false);
    assert.deepEqual(report.counts, { Violation: 3, Warning: 1, Info: 0 });
    assert.match(await page.locator(".report-head").innerText(), /Does not conform[\s\S]*3 violations · 1 warning · 0 info/);
    assert.equal(await page.locator(".report tbody tr").count(), 4);
    assert.equal(await page.locator("#shapes-count").getAttribute("class"), "view-count bad");

    // A result row selects the constraint it came from; the inspector shows the result.
    await page.locator(".report tbody tr", { hasText: "ex:area" }).click();
    const selected = await page.evaluate(() => window.__ontologyCanvas.project.property_shapes
      .findIndex((ps) => ps.path === "ex:area"));
    assert.equal(await page.locator(".inspector .insp-title").innerText(), "ex:area");
    assert.match(await page.locator(".inspector .callout.bad").innerText(), /1 violation in the last run/);
    assert.ok(selected >= 0);
    await page.locator(".report-filters").getByRole("button", { name: "Warnings 1" }).click();
    assert.equal(await page.locator(".report tbody tr").count(), 1);

    // An edit makes the report stale.
    await page.fill('[data-f="minExclusive"]', "-5");
    await page.press('[data-f="minExclusive"]', "Enter");
    await page.locator(".report-stale").waitFor();

    // Validate again with the edited shapes and the data file alone: -3 > -5 now conforms, so one violation fewer.
    await page.getByRole("button", { name: "Other file…" }).click();
    await page.locator("#validate-dialog .file-row", { hasText: "rooms.ttl" }).waitFor();
    await page.uncheck("#validate-include");
    await page.locator("#validate-dialog").getByRole("button", { name: "Validate", exact: true }).click();
    await page.waitForFunction(() => window.__ontologyCanvas.report().includeOntology === false);
    assert.deepEqual((await page.evaluate(() => window.__ontologyCanvas.report())).counts, { Violation: 2, Warning: 1, Info: 0 });

    // Deleting a node shape takes its inline constraints along; shared ones stay.
    await page.locator(".shape-card").first().locator(".shape-card-head").click();
    await page.getByRole("button", { name: "Delete node shape" }).click();
    p = await project();
    assert.deepEqual(p.node_shapes.map((n) => n.id), ["ex:WindowShape"]);
    assert.deepEqual(p.property_shapes.map((ps) => ps.id), ["ex:IdentifierShape", "ex:WindowIdShape"]);
    await page.keyboard.press("Control+z");
    assert.equal((await project()).property_shapes.length, 4);

    // Back on the canvas, canvas shortcuts work again; in the shapes view they do not.
    await page.keyboard.press("a");
    assert.equal((await project()).classes.length, 5);
    await page.click("#view-canvas");
    await page.locator("#canvas").focus();
    await page.keyboard.press("a");
    assert.equal((await project()).classes.length, 6);

    assert.deepEqual(errors, []);
    console.log("PASS  SHACL shapes view");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

"use strict";
// Issue #24: import a Turtle file that mixes ontology, shapes and instance data; preview its parts;
// export them separately and as one combined file. Run through tests/test_e2e.py.
// Env: BASE_URL, OUT_DIR (exports); optional SHOT_DIR (PNG evidence).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "mixed-building.ttl");
const OUT = process.env.OUT_DIR;
const SHOTS = process.env.SHOT_DIR || "";
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };
    const project = () => page.evaluate(() => window.__ontologyCanvas.project);

    async function exportItem(name, file) {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export", exact: true }).click();
      await page.getByRole("menuitem", { name }).click();
      const dl = await download;
      assert.equal(dl.suggestedFilename(), file);
      await dl.saveAs(path.join(OUT, file));
    }

    // 1. The preview lists every part before anything opens.
    await page.setInputFiles("#file-input", FIXTURE);
    const preview = page.getByRole("dialog", { name: "Import mixed-building.ttl" });
    await preview.waitFor();
    const rows = await preview.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.innerText.trim())));
    assert.deepEqual(rows.map((r) => r.slice(0, 2)), [
      ["Ontology · TBox", "13"], ["Shapes · SHACL", "6"], ["Instance data · ABox", "16"], ["Unassigned", "9"]]);
    assert.match(await preview.getByRole("note").innerText(), /9 statements of this file will not be in any export/);
    await preview.getByText(/^Unassigned statements \(9\)/).click();
    assert.match(await preview.locator("pre").first().innerText(), /ex:Room owl:hasKey _:b\d+/);
    assert.ok(await preview.getByRole("checkbox", { name: "Instance data · ABox" }).isChecked());
    await shot("01-preview.png");

    // Cancel opens nothing.
    await preview.getByRole("button", { name: "Cancel" }).click();
    assert.equal((await project()).classes.length, 0, "cancel leaves the blank project");

    // 2. Import: the project gets the ontology and shapes, a bound dataset gets the instances.
    await page.setInputFiles("#file-input", FIXTURE);
    await preview.getByRole("button", { name: "Import" }).click();
    await page.getByText("room-101").first().waitFor();
    const p = await project();
    assert.deepEqual(p.classes.map((c) => c.id), ["ex:Room", "ex:Sensor"]);
    assert.equal(p.node_shapes.length, 1);
    assert.equal(p.shapes_export, "separate", "an imported project exports separately");
    assert.match(await page.locator("#save-status").innerText(), /mixed-building\.json/);
    await shot("02-imported-instances.png");

    // 2b. Shapes ▸ Validate data checks the bound dataset by default; a file is the other choice.
    await page.click("#view-shapes");
    await page.click("#shapes-validate");
    const validate = page.locator("#validate-dialog");
    assert.ok(await validate.getByRole("radio", { name: /mixed-building\.instances\.ttl/ }).isChecked());
    assert.ok(await validate.getByRole("radio", { name: /A data file/ }).isVisible());
    assert.equal(await validate.locator(".drop-zone").isVisible(), false, "no file needed for a bound dataset");
    await shot("04-validate-dataset.png");
    await validate.getByRole("button", { name: "Validate", exact: true }).click();
    await page.locator(".report").getByText(/Dataset mixed-building\.instances\.ttl/).waitFor();
    assert.match(await page.locator(".report .verdict").innerText(), /Conforms/);

    // 3. Separate exports are the default; the combined file is an explicit choice.
    await page.getByRole("button", { name: "Export", exact: true }).click();
    assert.ok(await page.getByRole("menuitemcheckbox", { name: "Shapes in a file of their own" }).getAttribute("aria-checked") === "true");
    await shot("03-export-menu.png");
    await page.keyboard.press("Escape");
    await exportItem(/^Ontology · TBox/, "mixed-building.ttl");
    await exportItem(/^Shapes · SHACL/, "mixed-building.shapes.ttl");
    await exportItem(/^Instance data · ABox/, "mixed-building.instances.ttl");
    await exportItem(/^Combined · one file/, "mixed-building.combined.ttl");

    // 4. With the option off, the ontology file holds the shapes again and Shapes · SHACL is gone.
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: "Shapes in a file of their own" }).click();
    assert.equal(await page.getByRole("menuitem", { name: /^Shapes · SHACL/ }).count(), 0);
    assert.equal((await project()).shapes_export, "ontology");
    await page.keyboard.press("Escape");
    await exportItem(/^Ontology · TBox \+ shapes/, "mixed-building.ttl");
    fs.renameSync(path.join(OUT, "mixed-building.ttl"), path.join(OUT, "with-shapes.ttl"));
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitemcheckbox", { name: "Shapes in a file of their own" }).click();
    await page.keyboard.press("Escape");
    await exportItem(/^Ontology · TBox/, "mixed-building.ttl");

    // 5. The combined file imports back with nothing unassigned and nothing lost.
    await page.setInputFiles("#file-input", path.join(OUT, "mixed-building.combined.ttl"));
    const again = page.getByRole("dialog", { name: "Import mixed-building.combined.ttl" });
    await again.waitFor();
    const counts = await again.locator("tbody tr td.num").allInnerTexts();
    assert.deepEqual(counts, ["13", "7", "16", "0"], "the generator types the property shape");
    assert.equal(await again.getByRole("note").count(), 0, "no export loss");
    await again.getByRole("button", { name: "Import" }).click();
    await page.getByText("room-101").first().waitFor();

    assert.deepEqual(errors, []);
    console.log("mixed-import: ok");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

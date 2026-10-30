"use strict";
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const fixture = {
      metadata: { defaultPrefix: "ex", prefixes: ["ex=https://example.org/", "alias=https://example.org/"], ontoIRI: "https://example.org/ontology" },
      classes: [{ id: "ex:A" }, { id: "ex:B" }],
      data_properties: [{ id: "ex:name", domain: ["ex:A"], range_datatype: "xsd:string", definition_en: "Original definition", characteristics: ["owl:FunctionalProperty"] }],
    };
    const load = () => page.evaluate(p => window.__ontologyCanvas.load(p), fixture);
    const project = () => page.evaluate(() => window.__ontologyCanvas.project);
    const open = async () => {
      await page.click('[data-node="ex:B"] .node-add');
      await page.getByRole("dialog", { name: "Add data property" }).waitFor({ timeout: 3000 });
    };
    const submit = () => page.getByRole("button", { name: "Add property", exact: true }).click();
    await load();
    const before = await project();
    await open();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.deepEqual(await project(), before, "cancel must not create a draft property");

    // Create mode also reuses an existing property under any equivalent IRI spelling.
    for (const id of ["ex:name", "alias:name", "https://example.org/name", "<https://example.org/name>"]) {
      await load();
      await open();
      await page.getByLabel("Property ID", { exact: true }).fill(id);
      await submit();
      const p = await project();
      assert.equal(p.data_properties.length, 1);
      assert.deepEqual(p.data_properties[0].domain, ["ex:A", "ex:B"]);
      assert.equal(p.data_properties[0].domain_mode, "union");
      assert.equal(p.data_properties[0].definition_en, "Original definition");
      assert.equal(p.data_properties[0].range_datatype, "xsd:string");
      assert.deepEqual(p.data_properties[0].characteristics, ["owl:FunctionalProperty"]);
      await page.click('#undo-btn');
      assert.deepEqual((await project()).data_properties[0].domain, ["ex:A"]);
      await page.click('#redo-btn');
      assert.deepEqual((await project()).data_properties[0].domain, ["ex:A", "ex:B"]);
    }

    // Explicit reuse, including repeat attachment, has no duplicate domains.
    await open();
    await page.getByLabel("Action", { exact: true }).selectOption("reuse");
    await page.getByLabel("Property ID", { exact: true }).fill("ex:name");
    await submit();
    assert.deepEqual((await project()).data_properties[0].domain, ["ex:A", "ex:B"]);

    await open();
    await page.getByLabel("Action", { exact: true }).selectOption("reuse");
    await page.getByLabel("Property ID", { exact: true }).fill("ex:missing");
    await submit();
    assert.match(await page.getByRole("dialog").innerText(), /Choose an existing data property/);
    await page.getByLabel("Action", { exact: true }).selectOption("create");
    await page.getByLabel("Property ID", { exact: true }).fill("alias:A");
    await submit();
    assert.match(await page.getByRole("dialog").innerText(), /already used/);
    await page.getByLabel("Property ID", { exact: true }).fill("ex:height");
    await submit();
    assert.deepEqual((await project()).data_properties[1].domain, ["ex:B"]);
    assert.equal((await project()).data_properties[1].id, "ex:height");

    // Inspector entry point uses the same flow.
    await page.getByRole('button', { name: 'ex:B', exact: true }).click();
    await page.locator('.section').filter({ has: page.locator('.section-title', { hasText: /^Data properties$/ }) }).getByRole('button', { name: '+ Add', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    assert.equal((await project()).data_properties.length, 2);

    // Explicit reuse can select intersection; later reuse preserves that choice.
    await load();
    await open();
    await page.getByLabel('Action', { exact: true }).selectOption('reuse');
    await page.getByLabel('Property ID', { exact: true }).fill('ex:name');
    await page.getByLabel('Domain combination', { exact: true }).selectOption('intersection');
    await submit();
    assert.equal((await project()).data_properties[0].domain_mode, 'intersection');
    const multi = await project();
    multi.classes.push({ id: 'ex:C' });
    await page.evaluate(p => window.__ontologyCanvas.load(p), multi);
    await page.click('[data-node="ex:C"] .node-add');
    await page.getByLabel('Property ID', { exact: true }).fill('ex:name');
    assert.equal(await page.getByLabel('Domain combination', { exact: true }).inputValue(), 'intersection');
    await submit();
    const shared = (await project()).data_properties[0];
    assert.deepEqual(shared.domain, ['ex:A', 'ex:B', 'ex:C']);
    assert.equal(shared.domain_mode, 'intersection');

    // The project-wide sidebar entry selects an existing property without changing its domains.
    await page.getByRole('button', { name: 'Add data property', exact: true }).click();
    await page.getByLabel('Property ID', { exact: true }).fill('alias:name');
    await submit();
    assert.deepEqual((await project()).data_properties[0], shared);

    // A class defined elsewhere (here only a range) gets data and object properties from its node and inspector.
    await page.evaluate(p => window.__ontologyCanvas.load(p), {
      ...fixture, object_properties: [{ id: "ex:uses", domain: ["ex:A"], range: ["ext:Tool"] }],
      metadata: { ...fixture.metadata, prefixes: [...fixture.metadata.prefixes, "ext=https://other.org/"] },
    });
    await page.click('[data-node="ext:Tool"] .node-add');
    await page.getByLabel('Property ID', { exact: true }).fill('ex:weight');
    await submit();
    let ext = await project();
    assert.deepEqual(ext.data_properties.find(p => p.id === 'ex:weight').domain, ['ext:Tool']);
    await page.locator('[data-node="ext:Tool"] .node-head').click();
    await page.locator('.section', { hasText: 'Object properties' }).getByRole('button', { name: '+ Add' }).click();
    ext = await project();
    assert.deepEqual(ext.object_properties[ext.object_properties.length - 1].domain, ['ext:Tool']);
    // Another spelling of the same IRI still lists the property on the node.
    ext.data_properties.find(p => p.id === 'ex:weight').domain = ['<https://other.org/Tool>'];
    await page.evaluate(p => window.__ontologyCanvas.load(p), ext);
    assert.equal(await page.locator('[data-node="ext:Tool"] .node-row').count(), 1);
    assert.equal(await page.locator('[data-node="<https://other.org/Tool>"]').count(), 0, "one node per external IRI");
    assert.deepEqual(errors, []);
    console.log("PASS data property creation, URI reuse, cancellation, collision checks, and undo/redo");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

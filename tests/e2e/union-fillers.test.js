"use strict";
// Union fillers in restrictions and data property range unions (#11), run through tests/test_e2e.py.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const fixture = {
      metadata: { defaultPrefix: "ex", prefixes: ["ex=https://example.org/", "schema=https://schema.org/"], ontoIRI: "https://example.org/ontology" },
      classes: [{ id: "ex:Publication" }, { id: "ex:Person" }, { id: "ex:Organization" }],
      object_properties: [{ id: "ex:hasAuthor" }],
      data_properties: [{ id: "ex:identifier", range_datatype: ["xsd:string", "xsd:anyURI"], range_mode: "union" },
                        { id: "ex:title", domain: ["ex:Publication"], range_datatype: "xsd:string" }],
      restrictions: [
        { class_id: "ex:Publication", property: "schema:author", constraint: "owl:allValuesFrom", value: ["ex:Person", "ex:Organization"] },
        { class_id: "ex:Publication", property: "ex:hasAuthor", constraint: "owl:minCardinality", value: "1", onClass: ["ex:Person", "ex:Organization"] },
        { class_id: "ex:Publication", property: "ex:title", constraint: "owl:hasValue", value: '"a; b"' },
      ],
    };
    const project = () => page.evaluate(() => window.__ontologyCanvas.project);
    const lint = () => page.evaluate(() => window.__ontologyCanvas.lint());
    await page.evaluate((p) => window.__ontologyCanvas.load(p), fixture);

    // Unions load as "A; B", save as JSON lists; single values and literals stay strings.
    let p = await project();
    assert.deepEqual(p.restrictions.map((r) => r.value), [["ex:Person", "ex:Organization"], "1", '"a; b"']);
    assert.deepEqual(p.restrictions.map((r) => r.onClass), ["", ["ex:Person", "ex:Organization"], ""]);
    assert.deepEqual(p.data_properties.map((d) => [d.range_datatype, d.range_mode]), [[["xsd:string", "xsd:anyURI"], "union"], ["xsd:string", ""]]);
    assert.deepEqual((await lint()).filter((m) => m.sev === "error"), []);
    const validation = await page.evaluate(async (pr) =>
      (await fetch("api/validate", { method: "POST", headers: { "X-Ontology-Canvas": "1" }, body: JSON.stringify(pr) })).json(), p);
    assert.ok(validation.ok, JSON.stringify(validation));

    // A union restriction is a row in its class, not a line to one of the members.
    const rows = await page.locator('[data-node="ex:Publication"] .node-row.rs').allInnerTexts();
    assert.ok(rows.some((t) => t.includes("Person ∪ Organization")), JSON.stringify(rows));

    // The range field offers the union toggle once it holds two datatypes.
    await page.click('[data-node="ex:Publication"] [data-select="dp:1"]');
    await page.fill('[data-f="range_datatype"]', "xsd:string; xsd:token");
    await page.press('[data-f="range_datatype"]', "Enter");
    await page.getByRole("button", { name: "Any of (∪)" }).click();
    p = await project();
    assert.deepEqual([p.data_properties[1].range_datatype, p.data_properties[1].range_mode], [["xsd:string", "xsd:token"], "union"]);

    // Renaming or deleting a member edits the union in place.
    await page.click('[data-node="ex:Person"]');
    await page.fill('[data-f="id"]', "ex:Human");
    await page.press('[data-f="id"]', "Enter");
    await page.waitForSelector('.insp-title:text-is("ex:Human")');
    p = await project();
    assert.deepEqual(p.restrictions[0].value, ["ex:Human", "ex:Organization"]);
    assert.deepEqual(p.restrictions[1].onClass, ["ex:Human", "ex:Organization"]);
    await page.click('[data-node="ex:Organization"]');
    await page.keyboard.press("Delete");
    p = await project();
    assert.deepEqual(p.restrictions.map((r) => [r.value, r.onClass]), [["ex:Human", ""], ["1", "ex:Human"], ['"a; b"', ""]]);

    // Mixing classes and datatypes in a union on an external property is reported.
    const mixed = structuredClone(fixture);
    mixed.restrictions = [{ class_id: "ex:Publication", property: "schema:identifier", constraint: "owl:allValuesFrom", value: ["xsd:string", "ex:Person"] }];
    await page.evaluate((m) => window.__ontologyCanvas.load(m), mixed);
    assert.ok((await lint()).some((m) => m.sev === "error" && /mixes classes and datatypes/.test(m.msg)));
    assert.deepEqual(errors, []);
    console.log("PASS union fillers and data property range unions in the editor");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

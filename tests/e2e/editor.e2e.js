// End-to-end test of the ontology editor (gui/) against a running gui-server.
//
// Run through pytest (tests/test_e2e.py starts the server), or by hand:
//   uv run python scripts/gui-server.py --import-map core=tests/fixtures/core.ttl &
//   BASE_URL=http://127.0.0.1:8765/ TBOX_JSON=/tmp/tbox.json node tests/e2e/editor.e2e.js
//
// Environment:
//   BASE_URL     editor URL served by scripts/gui-server.py (default http://127.0.0.1:8765/)
//   TBOX_JSON    tests/fixtures/tbox.xlsx converted to a JSON project (required)
//   TBOX_TTL     tests/fixtures/tbox.ttl (default: repo copy)  TBOX_TRIPLES  its triple count (default 141)
//   OUT_DIR      where screenshots and downloads go (default: a temp dir)
//   IMPORTS      "1" when the server was started with --import-map core=tests/fixtures/core.ttl
// Prints one "PASS"/"FAIL" line per check; exits non-zero when a check fails.
"use strict";
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8765/";
const TBOX_JSON = process.env.TBOX_JSON;
const TBOX_TTL = process.env.TBOX_TTL || path.join(ROOT, "tests", "fixtures", "tbox.ttl");
const TBOX_TRIPLES = +(process.env.TBOX_TRIPLES || 141);
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "ontology-canvas-e2e-"));
const API = { "X-Ontology-Canvas": "1" };
if (!TBOX_JSON) { console.error("TBOX_JSON is required"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const TBOX_CLASSES = JSON.parse(fs.readFileSync(TBOX_JSON, "utf8")).classes.length;

const check = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const acceptDialog = () => page.once("dialog", (d) => d.accept().catch(() => {}));
  await page.goto(BASE_URL);
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* ignore */ } });
  await page.reload();
  await page.waitForSelector("#canvas");
  const proj = () => page.evaluate(() => window.__ontologyCanvas.project);
  const idFocused = () => page.waitForFunction(() => document.activeElement && document.activeElement.dataset.f === "id");
  const validate = (project) => page.evaluate(async ([pr, hdr]) =>
    (await fetch("api/validate", { method: "POST", headers: hdr, body: JSON.stringify(pr) })).json(), [project, API]);
  let p;

  // ---- 1-2. Open a converted workbook; the server rebuilds the same graph.
  await page.setInputFiles("#file-input", TBOX_JSON);
  await page.waitForFunction(() => window.__ontologyCanvas.project.classes.length > 10);
  const p1 = await proj();
  check(p1.classes.length === TBOX_CLASSES, `opened tbox.json: ${p1.classes.length} classes`);
  check(Object.keys(p1.layout.nodes).length >= TBOX_CLASSES, `auto layout placed ${Object.keys(p1.layout.nodes).length} nodes`);
  const lint1 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint1.filter((x) => x.sev === "error").length === 0, `tbox lint errors: ${JSON.stringify(lint1.filter((x) => x.sev === "error").slice(0, 3))}`);
  const v = await validate(p1);
  check(v.triples === TBOX_TRIPLES, `server validate of GUI project: ${JSON.stringify(v)} (expected ${TBOX_TRIPLES})`);
  await page.screenshot({ path: path.join(OUT, "tbox.png") });

  // The empty template opens as an empty project, without placeholder terms;
  // the only problem is the ontology IRI it asks for.
  await page.evaluate((raw) => window.__ontologyCanvas.load(raw),
    JSON.parse(fs.readFileSync(path.join(ROOT, "data", "template.json"), "utf8")));
  const empty = await proj();
  const emptyLint = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(empty.classes.length === 0 && empty.object_properties.length === 0 && empty.data_properties.length === 0 &&
    emptyLint.length === 1 && /Ontology IRI/.test(emptyLint[0].msg),
    `empty template opens without terms: ${JSON.stringify(emptyLint)}`);

  // Ontology identity, term namespace, and imports can use different IRIs.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { ontoIRI: "urn:demo:ontology/project", defaultPrefix: "demo",
      prefixes: ["demo=urn:demo:term/"], importsOnto: ["urn:demo:ontology/person"] },
    classes: [{ id: "demo:ProjectStatus" }],
  }));
  const moduleProject = await proj();
  check(moduleProject.metadata.defaultPrefix === "demo" &&
    moduleProject.metadata.prefixes[0] === "demo=urn:demo:term/" &&
    moduleProject.metadata.importsOnto[0] === "urn:demo:ontology/person" &&
    !("prefix" in moduleProject.metadata), "GUI keeps ontology IRI separate from term prefixes");
  const moduleLint = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(!moduleLint.some((problem) => problem.sev === "error"), `module prefix lint: ${JSON.stringify(moduleLint)}`);
  const moduleValidation = await validate(moduleProject);
  check(moduleValidation.ok && moduleValidation.triples > 0,
    `server builds module with separate ontology and term IRIs: ${JSON.stringify(moduleValidation)}`);
  const exportedModule = await proj();
  check(exportedModule.metadata.prefixes.includes("demo=urn:demo:term/") &&
    exportedModule.metadata.prefixes.includes("rdf=http://www.w3.org/1999/02/22-rdf-syntax-ns#") &&
    exportedModule.metadata.prefixes.includes("rdfs=http://www.w3.org/2000/01/rdf-schema#") &&
    exportedModule.metadata.prefixes.includes("owl=http://www.w3.org/2002/07/owl#") &&
    exportedModule.metadata.prefixes.includes("xsd=http://www.w3.org/2001/XMLSchema#") &&
    exportedModule.metadata.prefixes.includes("skos=http://www.w3.org/2004/02/skos/core#") &&
    exportedModule.metadata.prefixes.includes("dcterms=http://purl.org/dc/terms/") &&
    exportedModule.metadata.prefixes.filter((e) => e.startsWith("demo=")).length === 1,
    `serialize adds the standard built-in prefixes: ${JSON.stringify(exportedModule.metadata.prefixes)}`);

  // Default term prefix derives its namespace when no explicit binding exists.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { ontoIRI: "https://e.org/onto", defaultPrefix: "demo", prefixes: [] },
    classes: [{ id: "demo:Method" }],
  }));
  check(!(await proj()).metadata.prefixes.some((entry) => entry.startsWith("demo=")), "default prefix needs no duplicate Prefixes entry");
  check(!(await page.evaluate(() => window.__ontologyCanvas.lint())).some((problem) => problem.sev === "error"), "implicit default prefix passes Canvas lint");
  check((await validate(await proj())).ok, "server generates terms with the implicit default prefix");
  await page.click("#tool-add");
  check((await proj()).classes.some((row) => row.id.startsWith("demo:NewClass")), "new classes use the implicit default prefix");

  // Imported datatype declarations remain editable and survive GUI serialization.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://example.org/onto", externalPrefixes: ["geo=http://www.opengis.net/ont/geosparql#"] },
    datatypes: [
      { id: "geo:wktLiteral", editorialNote_en: ["Stub: referenced by the axioms of reused terms; not directly used by SPO."],
        annotations: ["rdfs:isDefinedBy=http://www.opengis.net/ont/geosparql"] },
      { id: "xsd:date" },
    ],
    data_properties: [{ id: "ex:geometry", range_datatype: "geo:wktLiteral" }],
  }));
  await page.getByRole("button", { name: "geo:wktLiteral", exact: true }).click();
  check((await page.locator(".insp-kind").innerText()).toLowerCase().includes("datatype"), "datatype opens in inspector");
  await page.fill('[data-f="label_en"]', "WKT literal");
  await page.press('[data-f="label_en"]', "Tab");
  const datatypeProject = await proj();
  check(datatypeProject.datatypes.length === 2 && datatypeProject.datatypes[0].label_en === "WKT literal" &&
    datatypeProject.datatypes[0].editorialNote_en.length === 1 &&
    datatypeProject.datatypes[0].annotations[0].startsWith("rdfs:isDefinedBy="), "GUI retains datatype declarations and annotations");
  const datatypeLint = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(!datatypeLint.some((problem) => problem.sev === "error"), `datatype project lint: ${JSON.stringify(datatypeLint)}`);
  const datatypeValidation = await validate(datatypeProject);
  check(datatypeValidation.triples === 8, `server builds datatype declarations: ${JSON.stringify(datatypeValidation)}`);

  // Domain/range on external properties is one info entry, not a warning per property.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://example.org/onto", externalPrefixes: ["schema=https://schema.org/"] },
    classes: [{ id: "ex:Person" }],
    object_properties: [{ id: "schema:knows", domain: ["ex:Person"], range: ["ex:Person"] }],
    data_properties: [{ id: "schema:name", domain: ["ex:Person"] }],
  }));
  const scopeLint = await page.evaluate(() => window.__ontologyCanvas.lint());
  const scopeInfo = scopeLint.filter((x) => /global axioms/.test(x.msg));
  check(scopeInfo.length === 1 && scopeInfo[0].sev === "info" && /^2 properties .*schema:knows, schema:name$/.test(scopeInfo[0].msg),
    `external domain/range summarized as one info: ${JSON.stringify(scopeLint)}`);
  check(/1 info/.test(await page.locator("#problems-text").innerText()), "status bar counts the info entry");

  // ---- 3. Build a small ontology by interaction.
  acceptDialog();
  await page.click("#tab-add");
  await page.getByRole("button", { name: "New ontology" }).click();
  await page.waitForFunction(() => window.__ontologyCanvas.project.classes.length === 0);
  const box = await page.locator("#canvas").boundingBox();
  await page.mouse.dblclick(box.x + 250, box.y + 200);
  await idFocused();
  check(await page.evaluate(() => document.activeElement.dataset.f) === "id", "new class focuses ID field");
  await page.keyboard.type("ex:Space");
  await page.keyboard.press("Enter");
  await page.mouse.dblclick(box.x + 250, box.y + 450);
  await idFocused();
  await page.keyboard.type("ex:Room");
  await page.keyboard.press("Enter");
  p = await proj();
  check(p.classes.map((c) => c.id).join(",") === "ex:Space,ex:Room", `classes created: ${p.classes.map((c) => c.id)}`);
  await page.fill('[data-f="label_en"]', "Room");
  check(await page.locator('[data-node="ex:Room"] .node-title').innerText() === "Room", "label updates node title live");
  await page.keyboard.press("Tab");

  const handleDrag = async (from, to, key) => {
    await page.locator(`[data-node="${from}"]`).hover();
    const hb = await page.locator(`[data-handle="${from}"]`).boundingBox();
    const tb = await page.locator(`[data-node="${to}"]`).boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForSelector("#connect-menu:not([hidden])");
    await page.keyboard.press(key);
  };

  // ---- 4. Sub-class by dragging the handle.
  await handleDrag("ex:Room", "ex:Space", "s");
  p = await proj();
  check(JSON.stringify(p.classes[1].parent) === '["ex:Space"]', `sub-class via drag: ${JSON.stringify(p.classes[1].parent)}`);

  // ---- 5. Self-loop object property, transitive.
  await handleDrag("ex:Space", "ex:Space", "p");
  await idFocused();
  await page.keyboard.type("ex:contains");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(50);
  await page.click('label.char:has-text("Transitive")');
  p = await proj();
  const op = p.object_properties[0];
  check(op && op.id === "ex:contains" && op.domain[0] === "ex:Space" && op.range[0] === "ex:Space", `object property: ${JSON.stringify(op && [op.id, op.domain, op.range])}`);
  check(op && op.characteristics.includes("owl:TransitiveProperty"), `transitive set: ${op && op.characteristics}`);
  check(await page.locator('label.char:has-text("Functional") input').first().isDisabled(), "Functional disabled while Transitive");
  check(await page.locator(".edge-label.op .badge").innerText() === "T", "edge label shows T badge");

  // ---- 6. Restriction by dragging, made a qualified max cardinality.
  await handleDrag("ex:Room", "ex:Space", "r");
  await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.f === "rs-p-0");
  check(JSON.stringify((await proj()).restrictions[0]) === JSON.stringify({ class_id: "ex:Room", property: "", constraint: "owl:someValuesFrom", value: "ex:Space", onClass: "", onDataRange: "" }), "drag R creates restriction row with value prefilled");
  await page.fill('[data-f="rs-p-0"]', "ex:contains");
  await page.press('[data-f="rs-p-0"]', "Tab");
  await page.selectOption('[data-f="rs-c-0"]', "owl:maxCardinality");
  await page.fill('[data-f="rs-v-0"]', "1");
  await page.press('[data-f="rs-v-0"]', "Tab");
  await page.fill('[data-f="rs-q-0"]', "ex:Space");
  await page.press('[data-f="rs-q-0"]', "Tab");
  p = await proj();
  check(JSON.stringify(p.restrictions[0]) === JSON.stringify({ class_id: "ex:Room", property: "ex:contains", constraint: "owl:maxCardinality", value: "1", onClass: "ex:Space", onDataRange: "" }), `qualified restriction: ${JSON.stringify(p.restrictions[0])}`);
  check(await page.locator(".edge-label.rs").innerText() === "≤1 contains", "qualified cardinality drawn as edge '≤1 contains'");
  const lint2 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint2.some((x) => x.sev === "warning" && /transitive/.test(x.msg)), "warns: cardinality on transitive property");

  // ---- 7. Data property from the node.
  await page.click('[data-node="ex:Room"] .node-add');
  await page.getByLabel("Property ID", { exact: true }).fill("ex:area");
  await page.getByRole("button", { name: "Add property", exact: true }).click();
  await page.fill('[data-f="range_datatype"]', "xsd:decimal");
  await page.press('[data-f="range_datatype"]', "Tab");
  await page.click('label.char:has-text("Functional")');
  p = await proj();
  check(p.data_properties[0].id === "ex:area" && p.data_properties[0].range_datatype === "xsd:decimal" && p.data_properties[0].characteristics[0] === "owl:FunctionalProperty", `data property: ${JSON.stringify(p.data_properties[0])}`);

  // ---- 8. Rename updates references; duplicates are rejected.
  await page.click('[data-node="ex:Space"]');
  await page.fill('[data-f="id"]', "ex:Zone");
  await page.press('[data-f="id"]', "Enter");
  p = await proj();
  check(p.classes[1].parent[0] === "ex:Zone" && p.object_properties[0].domain[0] === "ex:Zone" && p.layout.nodes["ex:Zone"], "rename propagates to parent/domain/layout");
  // A committed id re-renders the inspector right after (setTimeout); type into the new field.
  await page.waitForSelector('.insp-title:text-is("ex:Zone")');
  await page.fill('[data-f="id"]', "ex:Room");
  await page.press('[data-f="id"]', "Enter");
  check(await page.locator(".field .err:not([hidden])").innerText() === "ex:Room is already used.", "duplicate id rejected");
  await page.keyboard.press("Escape");

  // ---- 9. Undo / redo.
  await page.click("#canvas", { position: { x: 700, y: 700 } });
  const before = (await proj()).classes[0].id;
  await page.keyboard.press("Control+z");
  const undone = (await proj()).classes[0].id;
  await page.keyboard.press("Control+Shift+z");
  const redone = (await proj()).classes[0].id;
  check(before === "ex:Zone" && undone === "ex:Space" && redone === "ex:Zone", `undo/redo: ${before} -> ${undone} -> ${redone}`);

  // ---- 10-11. Edge label selects the property; Export TTL.
  await page.click(".edge-label.op");
  check((await page.locator(".insp-kind").innerText()).toLowerCase().includes("object property"), "click edge label opens property inspector");
  await page.screenshot({ path: path.join(OUT, "built.png") });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export-menu-btn").then(() => page.click("#ttl-btn"))]);
  const ttl = fs.readFileSync(await dl.path(), "utf8");
  check(/owl:TransitiveProperty/.test(ttl) && /owl:FunctionalProperty/.test(ttl) && /owl:maxQualifiedCardinality/.test(ttl) && /owl:onClass/.test(ttl), "exported TTL has characteristics & qualified restriction");

  // ---- 12. JSON round trip.
  const saved = JSON.stringify(await proj());
  const savedPath = path.join(OUT, "built.json");
  fs.writeFileSync(savedPath, saved);
  acceptDialog();
  await page.setInputFiles("#file-input", savedPath);
  await page.waitForTimeout(200);
  const reloaded = await proj();
  check(JSON.stringify(reloaded.layout.nodes) === JSON.stringify(JSON.parse(saved).layout.nodes) && reloaded.classes.length === 2, "JSON round trip keeps terms and layout");

  // ---- 13. Draft restore after reload.
  await page.click('[data-node="ex:Zone"]');
  await page.fill('[data-f="label_en"]', "Zone draft");
  await page.press('[data-f="label_en"]', "Tab");
  await page.waitForTimeout(600);
  acceptDialog();
  await page.reload();
  await page.waitForTimeout(300);
  check((await proj()).classes[0].label_en === "Zone draft", "unsaved draft restored after reload");

  // ---- 14. Delete class drops references.
  await page.click('[data-node="ex:Zone"]');
  await page.keyboard.press("Delete");
  p = await proj();
  check(p.classes.length === 1 && p.classes[0].parent.length === 0 && p.object_properties[0].domain.length === 0 && p.restrictions.length === 0, "delete class drops references and restrictions");

  // ---- 15. Legacy columns, property hubs, union, DL lint, usage.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://example.org/o/" },
    classes: [
      { id: "ex:A", OWL_restriction_Property: "ex:p", OWL_restriction_constraint: "owl:someValuesFrom", OWL_restriction_Class: "ex:C" },
      { id: "ex:B" }, { id: "ex:C" }],
    object_properties: [{ id: "ex:p", domain: ["ex:A", "ex:B"], range: "ex:C" }],
    data_properties: [{ id: "ex:d", domain: "ex:A", range_datatype: "xsd:decimal" }],
    restrictions: [{ class_id: "ex:A", property: "ex:d", constraint: "owl:someValuesFrom", value: "ex:B" }],
  }));
  await page.waitForTimeout(100);
  p = await proj();
  check(p.restrictions.length === 2 && p.restrictions[0].property === "ex:p" && !("OWL_restriction_Property" in p.classes[0]), "legacy columns migrated into restrictions (legacy first)");
  check(await page.locator('[data-node="prop:ex:p"]').count() === 1, "multi-domain property drawn as a hub node");
  check(await page.locator(".edge.op-in").count() === 2 && await page.locator(".edge.op").count() === 1, "hub: 2 domain lines in, 1 range line out (no cartesian product)");
  const lint3 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint3.some((x) => x.sev === "error" && /needs a datatype/.test(x.msg)), "DL error: data property restriction with a class value");
  await page.click('[data-node="prop:ex:p"]');
  await page.click('.mode button:has-text("Any of")');
  p = await proj();
  check(p.object_properties[0].domain_mode === "union", "domain mode switched to union");
  check((await page.locator('[data-node="prop:ex:p"]').innerText()).includes("∪"), "hub shows ∪");
  await page.click('[data-node="ex:C"]');
  const used = await page.locator(".usage-item").allInnerTexts();
  check(used.some((t) => /ex:p/.test(t) && /range/.test(t)) && used.some((t) => /ex:A/.test(t) && /restriction value/.test(t)), `usage panel for ex:C: ${JSON.stringify(used)}`);
  await page.locator(".node-row.rs").first().click();
  await page.fill('[data-f="rs-v-1"]', "xsd:decimal");
  await page.press('[data-f="rs-v-1"]', "Tab");
  const lint4 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(!lint4.some((x) => x.sev === "error"), `no lint errors after fix ${JSON.stringify(lint4)}`);
  const [dl2] = await Promise.all([page.waitForEvent("download"), page.click("#export-menu-btn").then(() => page.click("#ttl-btn"))]);
  check(/owl:unionOf/.test(fs.readFileSync(await dl2.path(), "utf8")), "exported TTL contains owl:unionOf");

  // ---- 16. Equivalence, legend filters, collapse, focus.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://example.org/o/", externalPrefixes: "ext=https://other.org/" },
    classes: [
      { id: "ex:A" }, { id: "ex:B", parent: "ex:A", equivalentTo: "ext:X" }, { id: "ex:C", parent: "ex:A" },
      { id: "ex:D", parent: "ex:B" }, { id: "ex:E", parent: "ex:C" }, { id: "ex:Self", equivalentTo: "ex:Self" }],
    object_properties: [{ id: "ex:p", domain: ["ex:D", "ex:E"], range: "ex:C" }],
  }));
  await page.waitForTimeout(100);
  check(await page.locator(".edge.eq").count() === 1 && await page.locator('[data-node="ext:X"]').count() === 1, "equivalentTo drawn as ≡ line to external class");
  const lint5 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint5.some((x) => x.sev === "error" && /equivalent to itself/.test(x.msg)), "lint: self-equivalence is an error");
  await page.click('[data-node="ex:Self"]');
  await page.keyboard.press("Delete");
  await handleDrag("ex:D", "ex:E", "e");
  p = await proj();
  check(JSON.stringify(p.classes.find((c) => c.id === "ex:D").equivalentTo) === '["ex:E"]', "drag + E creates equivalentTo");
  check((await page.locator(".insp-kind").innerText()).toLowerCase().includes("equivalent"), "equivalence selected after creation");
  await page.click('button.danger:has-text("Remove equivalence")');
  check((await proj()).classes.find((c) => c.id === "ex:D").equivalentTo.length === 0, "remove equivalence");
  await page.click('.legend-item:has-text("subClassOf")');
  check(await page.locator(".edge.sub").count() === 0, "legend hides subClassOf lines");
  check((await proj()).layout.view.hiddenEdges.includes("sub"), "hidden line types saved in layout.view");
  await page.click('.legend-item:has-text("subClassOf")');
  check(await page.locator(".edge.sub").count() === 4, "legend shows them again");
  await page.click('.legend-item:has-text("external")');
  check(await page.locator('[data-node="ext:X"]').count() === 0, "legend hides external terms");
  await page.click('.legend-item:has-text("external")');
  await page.click('[data-collapse="ex:A"]');
  const shownAfterCollapse = await page.locator(".node:not(.hub)").count();
  check(shownAfterCollapse === 2 && (await page.locator('[data-collapse="ex:A"]').innerText()) === "+4", `collapse hides the 4 sub-classes (shown: ${shownAfterCollapse})`);
  check(!(await page.locator("#viewbar").isHidden()), "view bar appears while filtered");
  await page.click('#viewbar button:has-text("Show all")');
  check(await page.locator('[data-node="ex:D"]').count() === 1 && (await proj()).layout.view.collapsed.length === 0, "Show all clears the filters");
  await page.click('[data-node="ex:D"]');
  await page.keyboard.press(".");
  const vis1 = await page.$$eval(".node:not(.hub)", (els) => els.map((e) => e.dataset.node).sort());
  check(JSON.stringify(vis1) === JSON.stringify(["ex:B", "ex:C", "ex:D", "ex:E"]), `focus 1 hop around D (E shares property p): ${vis1}`);
  await page.click('#viewbar button:has-text("2 hops")');
  const vis2 = await page.$$eval(".node:not(.hub)", (els) => els.map((e) => e.dataset.node).sort());
  check(vis2.includes("ex:A") && vis2.includes("ex:E") && vis2.includes("ext:X"), `focus 2 hops: ${vis2}`);
  await page.click('#viewbar button:has-text("Exit focus")');
  check(await page.locator("#viewbar").isHidden(), "exit focus hides the bar");

  // ---- 18. Annotations, property axioms, annotation properties, hierarchy trees.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://example.org/o/" },
    classes: [
      { id: "ex:A", label_fr: "A-fr", comment_en: "a comment", altLabel_en: "alpha; first", seeAlso: "https://example.org/doc",
        annotations: 'ex:source="ISO; 123"@en', deprecated: true },
      { id: "ex:B", parent: "ex:A" }, { id: "ex:C", parent: "ex:A" }],
    object_properties: [{ id: "ex:p", domain: "ex:A", range: "ex:B" }, { id: "ex:q", parent: "ex:p" }],
    data_properties: [{ id: "ex:d" }],
    annotation_properties: [{ id: "ex:source", label_en: "source", parent: "dcterms:source" }],
  }));
  await page.waitForTimeout(100);
  p = await proj();
  check(JSON.stringify(p.classes[0].annotations) === JSON.stringify(['ex:source="ISO; 123"@en']), `';' inside a quoted annotation value is kept: ${JSON.stringify(p.classes[0].annotations)}`);
  check(JSON.stringify(p.classes[0].altLabel_en) === '["alpha","first"]', "altLabel is multi-valued");
  check(await page.locator('[data-node="ex:A"] .node-title').innerText() === "A-fr" && await page.locator('[data-node="ex:A"] .node-title.deprecated').count() === 1, "node shows the French label and the deprecated style");
  await page.click('[data-node="ex:A"]');
  check(await page.locator(".ann").count() === 6, `more annotations lists 6 entries: ${await page.locator(".ann").count()}`);
  await page.click('.section-head:has-text("More annotations") .link-btn');
  await page.fill('[data-f="ann-l-6"]', "fr");
  await page.press('[data-f="ann-l-6"]', "Tab");
  check(!("comment_fr" in (await proj()).classes[0]), "a row without a value stays out of the project");
  await page.fill('[data-f="ann-v-6"]', "Un commentaire");
  await page.press('[data-f="ann-v-6"]', "Tab");
  p = await proj();
  check(p.classes[0].comment_fr === "Un commentaire", `annotation editor writes comment_fr: ${p.classes[0].comment_fr}`);
  // The saved row moves into the comment group; find it by its value.
  const frRow = await page.$$eval(".ann-value", (els) => els.find((e) => e.value === "Un commentaire").dataset.f.replace("ann-v-", ""));
  await page.fill(`[data-f="ann-l-${frRow}"]`, "f r");
  await page.press(`[data-f="ann-l-${frRow}"]`, "Tab");
  let lint7 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint7.some((x) => x.sev === "error" && /not a language tag/.test(x.msg)), "lint: invalid language tag");
  await page.keyboard.press("Control+z");

  await page.locator('.term:has-text("ex:p")').first().click();
  await page.fill('.field:has(.flabel:text-is("Equivalent to")) input', "ex:q");
  await page.keyboard.press("Enter");
  await page.click('.section-head:has-text("Property chains") .link-btn');
  await page.waitForFunction(() => document.activeElement && document.activeElement.dataset.f === "chain-0");
  await page.keyboard.type("ex:q o ex:p");
  await page.keyboard.press("Tab");
  p = await proj();
  check(JSON.stringify(p.object_properties[0].equivalentTo) === '["ex:q"]' && JSON.stringify(p.object_properties[0].chains) === '["ex:q o ex:p"]', `equivalentTo + chain saved: ${JSON.stringify([p.object_properties[0].equivalentTo, p.object_properties[0].chains])}`);
  check((await page.locator(".chain-help").innerText()).includes("q ∘ p ⊑ p"), "chain preview q ∘ p ⊑ p");
  await page.evaluate(() => { const pr = window.__ontologyCanvas.project; pr.restrictions = [{ class_id: "ex:A", property: "ex:p", constraint: "owl:maxCardinality", value: "1" }]; pr.data_properties[0].equivalentTo = ["ex:p"]; window.__ontologyCanvas.load(pr); });
  lint7 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(lint7.some((x) => x.sev === "warning" && /non-simple/.test(x.msg)), "lint: chain makes the property non-simple (cardinality warning)");
  check(lint7.some((x) => x.sev === "error" && /ex:d: equivalentTo ex:p is a object property/.test(x.msg)), "lint: data property equivalent to an object property");
  await page.locator('.term:has-text("ex:source")').first().click();
  await page.fill('[data-f="id"]', "ex:origin");
  await page.press('[data-f="id"]', "Enter");
  p = await proj();
  check(p.classes[0].annotations[0].startsWith("ex:origin="), `renaming an annotation property updates usages: ${p.classes[0].annotations[0]}`);
  check((await page.locator(".usage-item").allInnerTexts()).some((t) => /ex:A/.test(t) && /annotated with/.test(t)), "usage panel lists the annotated class");
  const pad = async (id) => page.locator(`.term:has-text("${id}")`).first().evaluate((e) => e.style.paddingLeft);
  check(await pad("ex:q") === "22px", "ex:q is indented under ex:p in the property tree");
  await page.dragAndDrop('.term:has-text("ex:C")', '.term:has-text("ex:B")');
  check(JSON.stringify((await proj()).classes[2].parent) === '["ex:B"]', "drag C onto B replaces its parent");
  await page.dragAndDrop('.term:has-text("ex:A")', '.term:has-text("ex:C")');
  check(JSON.stringify((await proj()).classes[0].parent) === "[]", "dragging A under its own descendant is refused");
  await page.dragAndDrop('.term:has-text("ex:q")', '[data-drop-root="object_properties"]');
  check((await proj()).object_properties[1].parent.length === 0, "dropping on the section header makes it top-level");

  // ---- 19. Ontology metrics card.
  const mt = await page.evaluate(() => window.__ontologyCanvas.metrics());
  check(mt.counts.Classes === 3 && mt.counts["Annotation properties"] === 1 && mt.classAxioms["SubClassOf (named)"] === 2
    && mt.propertyAxioms["Property chains"] === 1 && mt.hierarchy["Max depth"] === 2, `metrics: ${JSON.stringify([mt.counts, mt.classAxioms, mt.hierarchy])}`);
  check((await page.locator(".metrics-sum").innerText()).startsWith("3 classes"), "collapsed metrics shows a summary");
  await page.click(".metrics-head");
  check(await page.locator(".metrics-row").count() > 15, "metrics card expands");
  await page.click(".metrics-head");

  // ---- 20. Review fixes: list values, escaped quotes, IRI spellings, lint parity.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { prefix: "ex", ontoIRI: "https://e.org/o/" },
    classes: [
      { id: "ex:A", altLabel_en: ["North; South"], annotations: 'ex:note="a\\";b"; ex:note="c"' },
      { id: "ex:B", parent: ["https://e.org/o/A"] },
      { id: "ex:C", parent: ["<https://e.org/o/A>"] }],
  }));
  await page.waitForTimeout(100);
  p = await proj();
  check(JSON.stringify(p.classes[0].altLabel_en) === '["North; South"]', "JSON list items are not split again");
  check(p.classes[0].annotations.length === 2 && p.classes[0].annotations[0] === 'ex:note="a\\";b"', `escaped quote keeps the ';' inside the value: ${JSON.stringify(p.classes[0].annotations)}`);
  check(await page.locator('[data-node="https://e.org/o/A"]').count() === 0 && await page.locator(".edge.sub").count() === 2, "a full-IRI parent connects to the ex:A node");
  await page.click('[data-node="ex:A"]');
  await page.fill('[data-f="id"]', "ex:Z");
  await page.press('[data-f="id"]', "Enter");
  p = await proj();
  check(p.classes[1].parent[0] === "ex:Z" && p.classes[2].parent[0] === "ex:Z", "rename updates references in every spelling");
  await page.evaluate(() => { const pr = window.__ontologyCanvas.project; pr.classes[1].parent = ["https://e.org/o/Z"]; window.__ontologyCanvas.load(pr); });
  await page.click('[data-node="ex:Z"]');
  await page.keyboard.press("Delete");
  check((await proj()).classes.every((c) => c.parent.length === 0), "delete removes references in every spelling");
  const lintOf = (pr) => page.evaluate((x) => { window.__ontologyCanvas.load(x); return window.__ontologyCanvas.lint(); }, pr);
  const meta = { prefix: "ex", ontoIRI: "https://e.org/o/" };
  const errs = (l) => l.filter((x) => x.sev === "error").map((x) => x.msg);
  let l = await lintOf({ metadata: meta, classes: [{ id: "ex:C", parent: ["ex:a"] }], annotation_properties: [{ id: "ex:a" }] });
  check(errs(l).some((m) => /annotation property, not a class/.test(m)), "lint: annotation property used as a class");
  l = await lintOf({ metadata: meta, classes: [{ id: "ex:C", annotations: ['rdf:type="x"'] }] });
  check(errs(l).some((m) => /reserved/.test(m)), "lint: rdf:type is not an annotation property");
  l = await lintOf({ metadata: { ...meta, externalPrefixes: ["ex=https://other.org/"] } });
  check(errs(l).some((m) => /already bound/.test(m)), "lint: prefix rebinding");
  l = await lintOf({ metadata: meta, classes: [{ id: "ex:A" }, { id: "https://e.org/o/A" }] });
  check(errs(l).some((m) => /duplicate id/.test(m)), "lint: same IRI in two spellings is a duplicate");
  l = await lintOf({ metadata: meta, object_properties: [{ id: "ex:p", equivalentTo: ["ex:p"], disjointWith: ["ex:q"] }, { id: "ex:q" }] });
  check(errs(l).length === 0, `lint: a property equivalent to itself is allowed ${JSON.stringify(errs(l))}`);
  l = await lintOf({ metadata: meta, classes: [{ id: "ex:A", disjointWith: ["ex:A"] }], object_properties: [{ id: "ex:p", disjointWith: ["ex:p"] }] });
  check(errs(l).filter((m) => /disjoint with itself/.test(m)).length === 2, "lint: class and property disjoint with itself");
  l = await lintOf({ metadata: { ...meta, versionIRI: "v1", annotations: ['rdf:type="x"'], seeAlso: ["nope:x"] } });
  check(errs(l).some((m) => /Version IRI must be an absolute IRI/.test(m)), "lint: ontology version IRI must be absolute");
  check(errs(l).some((m) => /^Ontology: rdf:type is reserved/.test(m)), "lint: ontology annotations are checked like term annotations");
  check(errs(l).some((m) => /^Ontology: .*nope:x/.test(m)), "lint: ontology seeAlso is checked");
  l = await lintOf({ metadata: { ...meta, versionIRI: "https://e.org/o 1.0" } });
  check(errs(l).some((m) => /Version IRI must be an absolute IRI/.test(m)), "lint: version IRI with a space is rejected like the generator does");

  // ---- 16b. Ontology annotations in the Ontology panel.
  await page.evaluate((m) => window.__ontologyCanvas.load({ metadata: { ...m, versionInfo: "1.0", versionIRI: "https://e.org/o-1.0",
    seeAlso: ["ex:A"], annotations: ['dcterms:title="Titel"@de', "dcterms:source=ex:A"] }, classes: [{ id: "ex:A" }] }), meta);
  await page.click("#ontology-btn");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/o-1.0", "Ontology panel shows the version IRI");
  check(await page.locator(".inspector .ann").count() === 3, "Ontology panel lists see-also and custom annotations");
  check(await page.inputValue('[data-f="ann-l-1"]') === "de", "custom annotation exposes its language separately");
  await page.fill('[data-f="ann-l-1"]', "en");
  await page.press('[data-f="ann-l-1"]', "Tab");
  check((await proj()).metadata.annotations.includes('dcterms:title="Titel"@en'), "editing a custom annotation language updates its literal");
  await page.click(".inspector .link-btn:has-text('+ Add')");
  // focusField() focuses on a timer, so wait for it.
  await page.waitForFunction(() => document.activeElement.dataset.f === "ann-p-3", null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => document.activeElement.dataset.f) === "ann-p-3", "a new ontology annotation starts with its property");
  await page.fill('[data-f="ann-p-3"]', "dcterms:issued");
  await page.press('[data-f="ann-p-3"]', "Tab");
  await page.fill('[data-f="ann-v-3"]', '"2018-06-21"^^xsd:date');
  await page.press('[data-f="ann-v-3"]', "Tab");
  p = await proj();
  check(p.metadata.annotations.includes('dcterms:issued="2018-06-21"^^xsd:date'), `ontology annotation added: ${JSON.stringify(p.metadata.annotations)}`);
  await page.click('[data-node="ex:A"]');
  await page.keyboard.press("Delete");
  p = await proj();
  check(p.metadata.seeAlso.length === 0 && !p.metadata.annotations.some((e) => e.includes("ex:A")),
    `delete removes ontology references: ${JSON.stringify([p.metadata.seeAlso, p.metadata.annotations])}`);

  // ---- 16c. Version IRI displays the derived value until the user overrides it.
  await page.evaluate(() => window.__ontologyCanvas.load({
    metadata: { ontoIRI: "https://e.org/onto#", versionInfo: "0.2", versionIRI: "" },
  }));
  await page.click("#ontology-btn");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/onto/0.2", "Version IRI shows the derived value");
  await page.fill('[data-f="m-version"]', "0.3");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/onto/0.3", "derived Version IRI updates while Version is edited");
  await page.fill('[data-f="m-iri"]', "https://e.org/new");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/new/0.3", "derived Version IRI updates while Ontology IRI is edited");
  check((await proj()).metadata.versionIRI === "", "automatic Version IRI is not stored as an override");
  await page.click('[data-f="m-version-iri"]');
  await page.press('[data-f="m-version-iri"]', "Tab");
  check((await proj()).metadata.versionIRI === "", "focus alone does not turn the derived Version IRI into an override");
  await page.fill('[data-f="m-version-iri"]', "https://e.org/releases/three");
  await page.press('[data-f="m-version-iri"]', "Tab");
  check((await proj()).metadata.versionIRI === "https://e.org/releases/three", "editing Version IRI stores an explicit override");
  await page.fill('[data-f="m-version"]', "0.4");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/releases/three", "explicit Version IRI stays fixed when Version changes");
  await page.fill('[data-f="m-version-iri"]', "");
  await page.press('[data-f="m-version-iri"]', "Tab");
  check((await proj()).metadata.versionIRI === "", "clearing Version IRI removes the override");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/new/0.4", "clearing Version IRI restores the derived value");

  // ---- 17. Import TTL through the server.
  acceptDialog();
  await page.setInputFiles("#file-input", TBOX_TTL);
  await page.waitForFunction(() => window.__ontologyCanvas.project.classes.length > 10, null, { timeout: 15000 });
  p = await proj();
  check(p.classes.length === TBOX_CLASSES, `imported ${path.basename(TBOX_TTL)}: ${p.classes.length} classes`);
  check((await page.locator("#save-status").innerText()).includes("tbox.json"), "imported file becomes a new .json (source TTL not overwritten)");
  const v2 = await validate(p);
  check(v2.triples === TBOX_TRIPLES, `re-built graph from imported project: ${v2.triples} triples (source: ${TBOX_TRIPLES})`);
  const lint6 = await page.evaluate(() => window.__ontologyCanvas.lint());
  check(!lint6.some((x) => x.sev === "error"), "imported project has no lint errors");

  // ---- 17b. Import keeps an own version IRI, IRI creators and padded literals exactly.
  const fidelityTtl = path.join(OUT, "fidelity.ttl");
  fs.writeFileSync(fidelityTtl, `@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix fi: <https://e.org/fi#> .
<https://e.org/fi#> a owl:Ontology ; owl:versionInfo "0.3" ; owl:versionIRI <https://e.org/fi-0.3> ;
  dcterms:title "Fidelity"@en ; dcterms:creator <https://orcid.org/0000-0000-0000-0001> ;
  rdfs:seeAlso <https://e.org/paper> ; owl:priorVersion <https://e.org/fi-0.2> .
fi:A a owl:Class ; rdfs:label "A"@en , "Rozhranie\\n"@sk ; rdfs:comment " padded "@en .
`);
  acceptDialog();
  await page.setInputFiles("#file-input", fidelityTtl);
  await page.waitForFunction(() => window.__ontologyCanvas.project.metadata.ontoIRI === "https://e.org/fi#", null, { timeout: 15000 });
  p = await proj();
  check(p.metadata.versionIRI === "https://e.org/fi-0.3", `import keeps the version IRI: ${p.metadata.versionIRI}`);
  check(p.metadata.title === "Fidelity" && p.metadata.titleLang === "en", "imported language-tagged title appears in main metadata fields");
  check(p.metadata.createdBy[0] === "https://orcid.org/0000-0000-0000-0001", `import keeps an IRI creator: ${p.metadata.createdBy}`);
  check(p.metadata.seeAlso.includes("https://e.org/paper"), `import keeps ontology seeAlso: ${p.metadata.seeAlso}`);
  check(!(await page.evaluate(() => window.__ontologyCanvas.lint())).some((x) => x.sev === "error"), "imported fidelity project has no lint errors");
  const fidelityTriples = (await (await fetch(`${BASE_URL}api/import?format=ttl`, { method: "POST", headers: API, body: fs.readFileSync(fidelityTtl, "utf8") })).json()).warnings;
  check(fidelityTriples.length === 0, `fidelity TTL imports without notes: ${JSON.stringify(fidelityTriples)}`);
  check((await validate(p)).triples === 11, "re-built fidelity graph has all 11 source triples");

  // A common OWL convention uses an ontology IRI without # and a term namespace with #.
  const hashTtl = path.join(OUT, "hash-namespace.ttl");
  fs.writeFileSync(hashTtl, `@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix demo: <https://e.org/demo#> .
<https://e.org/demo> a owl:Ontology ; dcterms:title "Demo"@en ;
  dcterms:description "Core ontology"@en ; owl:versionInfo "0.1" ;
  owl:versionIRI <https://e.org/demo/0.1> .
demo:Method a owl:Class .
`);
  acceptDialog();
  await page.setInputFiles("#file-input", hashTtl);
  await page.waitForFunction(() => window.__ontologyCanvas.project.metadata.ontoIRI === "https://e.org/demo", null, { timeout: 15000 });
  p = await proj();
  check(p.metadata.defaultPrefix === "demo", "hash term namespace is selected as default prefix");
  check(p.metadata.title === "Demo" && p.metadata.titleLang === "en", "hash ontology title and language imported");
  check(p.metadata.description === "Core ontology" && p.metadata.descriptionLang === "en", "hash ontology description and language imported");
  check(p.metadata.versionIRI === "https://e.org/demo/0.1", "derived-looking explicit version IRI remains visible");
  await page.click("#ontology-btn");
  check(await page.inputValue('[data-f="m-title-lang"]') === "en", "Ontology panel shows title language");
  check(await page.inputValue('[data-f="m-description-lang"]') === "en", "Ontology panel shows description language");
  check(await page.inputValue('[data-f="m-default-prefix"]') === "demo", "Ontology panel shows inferred default prefix");
  check(await page.inputValue('[data-f="m-version-iri"]') === "https://e.org/demo/0.1", "Ontology panel shows explicit version IRI");
  check((await validate(p)).triples === 6, "re-built hash ontology keeps all source triples");

  // ---- 21. Imported ontologies (server started with --import-map core=tests/fixtures/core.ttl).
  if (process.env.IMPORTS === "1") {
    acceptDialog();
    await page.evaluate(() => window.__ontologyCanvas.load({
      metadata: { prefix: "ex", ontoIRI: "https://example.org/o/", importsOnto: ["core=https://example.org/onto/core/"] },
      classes: [{ id: "ex:Room", parent: ["core:TemporalReference"] }, { id: "ex:Typo", parent: ["core:Spcae"] }],
      object_properties: [{ id: "ex:p", parent: ["core:TemporalReference"] }],
    }));
    await page.waitForFunction(() => /terms/.test((document.querySelector(".import-row.loaded") || {}).textContent || ""), null, { timeout: 15000 });
    check((await page.locator(".import-row.loaded").innerText()).includes("core.ttl"), "Ontology panel: core loaded from tests/fixtures/core.ttl");
    check(await page.locator('#dl-classes option[value="core:TemporalReference"]').count() === 1, "autocomplete offers imported classes");
    check(await page.locator('#dl-ops option[value="core:hasUnit"]').count() === 1, "autocomplete offers imported object properties");
    check((await page.locator('[data-node="core:TemporalReference"] .node-id').innerText()).includes("imported from core"), "external node shows it is imported from core");
    const lint8 = await page.evaluate(() => window.__ontologyCanvas.lint());
    check(lint8.some((x) => x.sev === "warning" && /core:Spcae is not defined in the imported ontology core/.test(x.msg)), "typo in an imported term is flagged");
    check(lint8.some((x) => x.sev === "error" && /ex:p: parent core:TemporalReference is a class/.test(x.msg)), "imported class used as a property is an error");
    await page.click('[data-node="core:TemporalReference"]');
    check((await page.locator(".insp-kind").innerText()).toLowerCase().includes("imported term"), "inspector shows the imported term");
    // Changing the imports drops the old terms at once instead of using them until the server answers.
    acceptDialog();
    const pending = await page.evaluate(() => {
      const c = window.__ontologyCanvas, project = c.project;
      project.metadata.importsOnto = ["core=https://example.org/onto/core/", "https://unmapped.example.org/"];
      c.load(project);
      return c.lint().map((x) => x.msg);
    });
    check(!pending.some((m) => /core:TemporalReference is a class/.test(m)), "imported terms are dropped while the new imports load");
    await page.waitForFunction(() => window.__ontologyCanvas.lint().some((x) => /core:TemporalReference is a class/.test(x.msg)), null, { timeout: 15000 });
    check(true, "imported terms come back once the server answers");
    // Removing every import while a request runs: its late answer must not bring the terms back.
    let inFlight;
    const started = new Promise((resolve) => { inFlight = resolve; });
    await page.route("**/api/imports", async (route) => { inFlight(); await new Promise((r) => setTimeout(r, 1000)); await route.continue(); });
    acceptDialog();
    const setImports = (list) => page.evaluate((importsOnto) => {
      const c = window.__ontologyCanvas, project = c.project;
      project.metadata.importsOnto = importsOnto;
      c.load(project);
    }, list);
    await setImports(["core=https://example.org/onto/core/", "https://other.example.org/"]);
    await started;
    acceptDialog();
    await setImports([]);
    await page.waitForTimeout(2000);
    await page.unroute("**/api/imports");
    check(await page.locator('#dl-ops option[value="core:hasUnit"]').count() === 0, "a late answer for removed imports is ignored");
    // The real tbox: its references into core are checked against tests/fixtures/core.ttl.
    acceptDialog();
    await page.setInputFiles("#file-input", TBOX_JSON);
    await page.waitForFunction(() => window.__ontologyCanvas.project.classes.length > 10);
    await page.waitForSelector(".import-row.loaded", { timeout: 15000 });
    const tboxNotes = (await page.evaluate(() => window.__ontologyCanvas.lint())).filter((x) => /imported ontology core/.test(x.msg)).map((x) => x.msg);
    check(tboxNotes.length === 0, `tbox: every core term it uses is defined in core.ttl${tboxNotes.length ? ":\n    " + [...new Set(tboxNotes)].join("\n    ") : ""}`);
    await page.click("#problems-btn");
    await page.screenshot({ path: path.join(OUT, "imports.png") });
    await page.click("#problems-btn");
  }

  // ---- 22. Project tabs, drafts, and open-project imports.
  const multi = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const first = await multi.newPage();
  const second = await multi.newPage();
  for (const tab of [first, second]) {
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(BASE_URL);
  }
  const small = (prefix, term) => ({ metadata: { prefix, ontoIRI: `https://example.org/${prefix}/` }, classes: [{ id: `${prefix}:${term}` }] });
  const editLabel = async (tab, id, label) => {
    await tab.locator(`.term:has-text("${id}")`).first().click();
    await tab.fill('[data-f="label_en"]', label);
    await tab.press('[data-f="label_en"]', "Tab");
  };
  await first.evaluate((raw) => window.__ontologyCanvas.open(raw, "first.json"), small("one", "A"));
  await second.evaluate((raw) => window.__ontologyCanvas.open(raw, "second.json"), small("two", "B"));
  await editLabel(first, "one:A", "First draft");
  await editLabel(second, "two:B", "Second draft");
  await first.waitForTimeout(500);
  await second.waitForTimeout(500);
  const firstId = await first.evaluate(() => window.__ontologyCanvas.pageId);
  const secondId = await second.evaluate(() => window.__ontologyCanvas.pageId);
  check(firstId !== secondId, "browser pages have separate draft owners");
  // Everything is kept in the browser: reloading does not ask.
  let reloadAsked = 0;
  for (const tab of [first, second]) tab.on("dialog", (d) => { reloadAsked++; d.accept(); });
  await first.reload();
  await second.reload();
  check(reloadAsked === 0, `reloading with unsaved changes does not ask (${reloadAsked} prompts)`);
  const draftsIn = (tab) => tab.evaluate(() => window.__ontologyCanvas.docs().map((d) => d.fileName));
  check(JSON.stringify(await draftsIn(first)) === '["first.json"]' && JSON.stringify(await draftsIn(second)) === '["second.json"]', "reload restores only each page's drafts");
  check((await first.evaluate(() => window.__ontologyCanvas.project)).classes[0].label_en === "First draft" &&
    (await second.evaluate(() => window.__ontologyCanvas.project)).classes[0].label_en === "Second draft", "separate draft contents survive reload");
  await second.close({ runBeforeUnload: false });
  await first.reload();
  await first.waitForFunction(() => window.__ontologyCanvas.docs().length === 2);
  check((await draftsIn(first)).includes("second.json"), "reloading live page claims closed page's orphan draft");
  check(await first.evaluate(() => Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i))).some((v) => v.includes('"fileName":"second.json"') && v.includes(`"owner":"${window.__ontologyCanvas.pageId}"`))), "orphan draft ownership transfers to live page");
  await multi.close();

  const legacyContext = await browser.newContext();
  const legacy = await legacyContext.newPage();
  legacy.on("pageerror", (e) => errors.push(e.message));
  await legacy.goto(BASE_URL);
  await legacy.evaluate((raw) => localStorage.setItem("ontology-canvas:draft", JSON.stringify({ savedAt: 1234, fileName: "legacy.json", project: raw })), small("old", "A"));
  await legacy.reload();
  await legacy.waitForFunction(() => window.__ontologyCanvas.docs().some((d) => d.fileName === "legacy.json"));
  check(await legacy.evaluate(() => !localStorage.getItem("ontology-canvas:draft") && !!localStorage.getItem("ontology-canvas:draft:legacy-1234")), "legacy single draft migrates once to a per-project key");
  await legacyContext.close();

  const existingLegacyContext = await browser.newContext();
  const existingLegacy = await existingLegacyContext.newPage();
  existingLegacy.on("pageerror", (e) => errors.push(e.message));
  await existingLegacy.goto(BASE_URL);
  await existingLegacy.evaluate(([oldProject, existingProject]) => {
    localStorage.setItem("ontology-canvas:draft", JSON.stringify({ savedAt: 1234, fileName: "old.json", project: oldProject }));
    localStorage.setItem("ontology-canvas:draft:legacy-1234", JSON.stringify({ docId: "legacy-1234", owner: null, savedAt: 1234, fileName: "existing.json", project: existingProject }));
  }, [small("old", "A"), small("existing", "B")]);
  await existingLegacy.reload();
  await existingLegacy.waitForFunction(() => window.__ontologyCanvas.docs().some((d) => d.fileName === "existing.json"));
  check(await existingLegacy.evaluate(() => {
    const docs = window.__ontologyCanvas.docs();
    const migrated = JSON.parse(localStorage.getItem("ontology-canvas:draft:legacy-1234"));
    return docs.length === 1 && docs[0].fileName === "existing.json" &&
      window.__ontologyCanvas.project.classes[0].id === "existing:B" &&
      migrated.fileName === "existing.json" && !localStorage.getItem("ontology-canvas:draft");
  }), "existing migrated draft is preserved and restored only once");
  await existingLegacyContext.close();

  const tabsContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const tabs = await tabsContext.newPage();
  tabs.on("pageerror", (e) => errors.push(e.message));
  await tabs.goto(BASE_URL);
  const core = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/core.json"), "utf8"));
  const tbox = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/tbox.json"), "utf8"));
  core.metadata.importsOnto = ["https://secondary.example.org/"];
  await tabs.evaluate(([c, t]) => { window.__ontologyCanvas.open(c, "core.json"); window.__ontologyCanvas.open(t, "tbox.json"); }, [core, tbox]);
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).length === 2, "core and tbox open in separate tabs");
  await tabs.locator("#tabs").screenshot({ path: path.join(OUT, "tabs.png") });
  await tabs.click("#ontology-btn");
  check((await tabs.locator(".import-row.open").innerText()).includes("core.json (open in editor)"), "tbox Ontology panel identifies open core project");
  await tabs.waitForSelector(".import-row.unmapped", { timeout: 15000 });
  check((await tabs.locator(".import-row.unmapped").innerText()).includes("secondary.example.org"), "core's own imports still reach the server through tbox");
  check(await tabs.locator('#dl-classes option[value="core:Space"]').count() === 1, "autocomplete offers an open project's terms");
  await tabs.keyboard.press("Alt+PageUp");
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).findIndex((d) => d.active) === 0, "Alt+PageUp switches to core");
  await editLabel(tabs, "core:Space", "Unsaved space");
  const [bundleDownload] = await Promise.all([tabs.waitForEvent("download"), tabs.click("#export-menu-btn").then(() => tabs.click("#bundle-btn"))]);
  check(bundleDownload.suggestedFilename() === "ontology-bundle.zip", "bundle exports as one ZIP");
  const bundleInfo = JSON.parse(execFileSync("python3", ["-c", [
    "import json,sys,zipfile",
    "with zipfile.ZipFile(sys.argv[1]) as z:",
    " names=z.namelist()",
    " core=z.read('core.ttl').decode()",
    " catalog=z.read('catalog-v001.xml').decode()",
    " print(json.dumps({'names':names,'edited':'Unsaved space' in core,'catalog':catalog}))",
  ].join("\n"), await bundleDownload.path()], { encoding: "utf8" }));
  check(bundleInfo.names.includes("core.ttl") && bundleInfo.names.includes("tbox.ttl") &&
    bundleInfo.names.includes("catalog-v001.xml") && bundleInfo.edited &&
    bundleInfo.catalog.includes("core.ttl"), "bundle includes unsaved source edits and relative catalog");
  await tabs.fill('[data-f="id"]', "core:RenamedSpace");
  await tabs.press('[data-f="id"]', "Enter");
  check((await tabs.evaluate(() => window.__ontologyCanvas.project)).classes.some((c) => c.id === "core:RenamedSpace"), "core term renamed without saving");
  await tabs.click("#zoom-in");
  const coreViewport = (await tabs.evaluate(() => window.__ontologyCanvas.project)).layout.viewport;
  await tabs.keyboard.press("Alt+PageDown");
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).findIndex((d) => d.active) === 1, "Alt+PageDown switches to tbox");
  check((await tabs.evaluate(() => window.__ontologyCanvas.lint())).some((x) => /core:Space is not defined in the imported ontology/.test(x.msg)), "tbox reports reference broken by unsaved core rename");
  await tabs.locator('.term').first().click();
  const tboxSelection = await tabs.locator(".insp-kind").innerText();
  await tabs.keyboard.press("Alt+PageUp");
  check((await tabs.locator('[data-f="id"]').inputValue()) === "core:RenamedSpace", "core selection survives tab switch");
  check(JSON.stringify((await tabs.evaluate(() => window.__ontologyCanvas.project)).layout.viewport) === JSON.stringify(coreViewport), "core viewport survives tab switch");
  await tabs.keyboard.press("Control+z");
  check((await tabs.evaluate(() => window.__ontologyCanvas.project)).classes.some((c) => c.id === "core:Space"), "core undo history survives tab switch");
  await tabs.keyboard.press("Alt+PageDown");
  check((await tabs.locator(".insp-kind").innerText()) === tboxSelection, "tbox selection survives tab switch");
  const alias = { metadata: { prefix: "other", ontoIRI: "https://example.org/other/", importsOnto: ["c=https://example.org/onto/core/"] }, classes: [{ id: "other:A", parent: ["c:Space"] }] };
  await tabs.evaluate((raw) => window.__ontologyCanvas.open(raw, "alias.json"), alias);
  check(await tabs.locator('#dl-classes option[value="c:Space"]').count() === 1, "open core terms use importing project's c: prefix");
  await tabs.waitForSelector(".import-row.unmapped", { timeout: 15000 });
  const dialog = tabs.waitForEvent("dialog");
  const closeDirty = tabs.evaluate(() => window.__ontologyCanvas.close(0));
  const question = await dialog;
  check(/discard its changes\? They are not exported to a file/.test(question.message()), "closing a tab not exported to a file asks to discard changes");
  await question.dismiss();
  await closeDirty;
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).length === 3, "cancelled close keeps the changed tab");

  // Hold a server answer while switching tabs; its terms must stay with the requester.
  let answerStarted;
  const waitingForAnswer = new Promise((resolve) => { answerStarted = resolve; });
  let releaseAnswer;
  const heldAnswer = new Promise((resolve) => { releaseAnswer = resolve; });
  await tabs.route("**/api/imports", async (route) => { answerStarted(); await heldAnswer; await route.continue(); });
  const delayed = { metadata: { prefix: "delay", ontoIRI: "https://example.org/delay/", importsOnto: ["https://delayed.example.org/"] }, classes: [] };
  await tabs.evaluate((raw) => window.__ontologyCanvas.open(raw, "delayed.json"), delayed);
  await waitingForAnswer;
  await tabs.evaluate(() => window.__ontologyCanvas.activate(2));
  releaseAnswer();
  await tabs.waitForTimeout(500);
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).findIndex((d) => d.active) === 2, "late imports answer leaves the active tab unchanged");
  check(await tabs.locator('.import-row:has-text("delayed.example.org")').count() === 0, "late imports answer does not enter the other tab");
  await tabs.evaluate(() => window.__ontologyCanvas.activate(3));
  await tabs.waitForSelector(".import-row.unmapped", { timeout: 15000 });
  check((await tabs.locator(".import-row.unmapped").innerText()).includes("delayed.example.org"), "late imports answer lands in its requesting tab");
  await tabs.unroute("**/api/imports");
  // A picker handle identifies an already open file, even after switching away.
  await tabs.evaluate((raw) => {
    const handle = { name: "picked.json", getFile: async () => new File([JSON.stringify(raw)], "picked.json", { type: "application/json" }),
      isSameEntry: async (other) => other === handle };
    window.showOpenFilePicker = async () => [handle];
  }, small("picked", "A"));
  const beforePick = (await tabs.evaluate(() => window.__ontologyCanvas.docs())).length;
  await tabs.click("#open-menu-btn");
  await tabs.click("#open-btn");
  await tabs.waitForFunction((count) => window.__ontologyCanvas.docs().length === count + 1, beforePick);
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).length === beforePick + 1, "Open creates a tab without a discard prompt");
  await tabs.evaluate(() => window.__ontologyCanvas.activate(0));
  await tabs.click("#open-menu-btn");
  await tabs.click("#open-btn");
  await tabs.waitForFunction(() => window.__ontologyCanvas.docs().some((d) => d.fileName === "picked.json" && d.active));
  check((await tabs.evaluate(() => window.__ontologyCanvas.docs())).length === beforePick + 1, "opening the same file handle switches to its tab");
  // The file contains the snapshot taken before write(); a later edit must keep its draft.
  await editLabel(tabs, "picked:A", "Before save");
  const pickedId = await tabs.evaluate(() => window.__ontologyCanvas.docs().find((d) => d.active).docId);
  await tabs.waitForFunction((id) => !!localStorage.getItem(`ontology-canvas:draft:${id}`), pickedId);
  await tabs.evaluate(() => {
    window.__saveWriteStarted = false;
    window.showSaveFilePicker = async () => ({ name: "picked-save.json", createWritable: async () => ({
      write: () => { window.__saveWriteStarted = true; return new Promise((resolve) => { window.__releaseSaveWrite = resolve; }); },
      close: async () => {},
    }) });
  });
  const exportProjectAs = async () => { await tabs.click("#export-menu-btn"); await tabs.click("#project-json-btn", { modifiers: ["Shift"] }); };
  await exportProjectAs();
  await tabs.waitForFunction(() => window.__saveWriteStarted);
  await editLabel(tabs, "picked:A", "After save started");
  await tabs.evaluate(() => window.__releaseSaveWrite());
  await tabs.waitForFunction(() => document.querySelector("#save-status").textContent.includes("picked-save.json"));
  await tabs.waitForFunction((id) => {
    const draft = JSON.parse(localStorage.getItem(`ontology-canvas:draft:${id}`) || "null");
    return draft && draft.project.classes[0].label_en === "After save started";
  }, pickedId);
  check(await tabs.evaluate((id) => window.__ontologyCanvas.docs().find((d) => d.active).dirty &&
    !!localStorage.getItem(`ontology-canvas:draft:${id}`), pickedId), "edit during pending save remains unsaved with its draft");

  // Cancelling the save picker changes nothing.
  await tabs.evaluate(() => { window.showSaveFilePicker = async () => { throw new DOMException("cancelled", "AbortError"); }; });
  await exportProjectAs();
  await tabs.waitForTimeout(200);
  check(await tabs.evaluate(() => window.__ontologyCanvas.docs().find((d) => d.active).dirty), "a cancelled save picker leaves the project unsaved");
  // Save keeps the project in the browser and writes no file.
  let saveDownloads = 0;
  const countDownload = () => saveDownloads++;
  tabs.on("download", countDownload);
  await tabs.click("#save-btn");
  await tabs.waitForFunction(() => document.querySelector("#save-status").textContent.startsWith("Saved in browser"));
  await tabs.waitForTimeout(300);
  tabs.off("download", countDownload);
  const kept = await tabs.evaluate((id) => ({ doc: window.__ontologyCanvas.docs().find((d) => d.active),
    draft: JSON.parse(localStorage.getItem(`ontology-canvas:draft:${id}`) || "null"), status: document.querySelector("#save-status").textContent }), pickedId);
  check(saveDownloads === 0 && !kept.doc.unsaved && kept.doc.dirty && kept.draft && !kept.draft.unsaved &&
    kept.draft.project.classes[0].label_en === "After save started", `Save keeps the project in the browser, no file: ${kept.status}`);
  check(/changed since picked-save\.json/.test(kept.status), "the status tells saved in the browser from exported to a file");
  check(await tabs.locator(".tab.active .tab-dirty.unexported").count() === 1, "the tab shows a hollow dot: saved, not exported");
  await editLabel(tabs, "picked:A", "After Save");
  check(await tabs.evaluate(() => window.__ontologyCanvas.docs().find((d) => d.active).unsaved) &&
    await tabs.locator(".tab.active .tab-dirty:not(.unexported):not(.unconfirmed)").count() === 1, "a new change is unsaved again: filled dot");
  await tabs.keyboard.press("Control+s");
  await tabs.waitForFunction(() => !window.__ontologyCanvas.docs().find((d) => d.active).unsaved);
  check(true, "Ctrl+S saves in the browser");
  // Without a save picker the file is a download the browser may cancel:
  // the draft stays and closing the tab still asks.
  await tabs.evaluate(() => { delete window.showSaveFilePicker; });
  const download = tabs.waitForEvent("download");
  await tabs.click("#export-menu-btn");
  await tabs.click("#project-json-btn");
  await download;
  await tabs.waitForFunction(() => document.querySelector("#save-status").textContent.includes("not confirmed"));
  check(await tabs.evaluate((id) => !!localStorage.getItem(`ontology-canvas:draft:${id}`), pickedId), "an unconfirmed download keeps the browser draft");
  check(await tabs.locator(".tab.active .tab-dirty.unconfirmed").count() === 1, "the tab shows the unconfirmed download");
  let closeAsked = "";
  tabs.once("dialog", (d) => { closeAsked = d.message(); d.dismiss(); });
  await tabs.locator(".tab.active .tab-close").click();
  await tabs.waitForTimeout(200);
  check(/cannot confirm/.test(closeAsked) && await tabs.evaluate((id) => window.__ontologyCanvas.docs().some((d) => d.docId === id), pickedId),
    `closing after an unconfirmed download asks first and can be cancelled: ${closeAsked}`);
  await tabsContext.close();

  // When the browser refuses to store the project, the status says so and leaving asks again.
  const failContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const fail = await failContext.newPage();
  fail.on("pageerror", (e) => errors.push(e.message));
  await fail.goto(BASE_URL);
  await fail.evaluate((raw) => window.__ontologyCanvas.open(raw, "fail.json"), small("fail", "A"));
  await fail.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await editLabel(fail, "fail:A", "Not storable");
  await fail.click("#save-btn");
  await fail.waitForFunction(() => /^Not kept/.test(document.querySelector("#save-status").textContent));
  check(await fail.evaluate(() => window.__ontologyCanvas.docs()[0].unsaved), "a failed Save leaves the project unsaved");
  let leaveAsked = "";
  fail.on("dialog", (d) => { leaveAsked = d.type(); d.accept(); });
  await fail.reload();
  check(leaveAsked === "beforeunload", `leaving after a failed browser write asks first (${leaveAsked || "no prompt"})`);
  await failContext.close();

  check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(`artifacts: ${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });

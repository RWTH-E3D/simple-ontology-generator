"use strict";
// Issue #22: edit individuals in the ABox inspector (draft, then apply), undo the
// last 20 actions per project, and export an edited dataset. User actions only.
// Run through tests/test_e2e.py. Env: BASE_URL, OUT_DIR; optional SHOT_DIR (PNG evidence).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "abox-roundtrip.ttl");
const BUILDING = path.join(ROOT, "tests", "fixtures", "abox-building-a.ttl");
const OUT = process.env.OUT_DIR;
const SHOTS = process.env.SHOT_DIR || "";
const EX = "https://example.org/building#";
const TBOX = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "abox-building-tbox.json"), "utf8"));
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "owl-style.ttl"), "@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix ex: <https://example.org/building#> .\n" +
  "ex:r1 a owl:NamedIndividual , ex:Room ; ex:locatedIn ex:s1 .\nex:s1 a owl:NamedIndividual , ex:Storey .\n");
fs.writeFileSync(path.join(OUT, "unrelated.ttl"), "@prefix z: <https://unrelated.example/> .\nz:a a z:Thing ; z:p z:b .\n");
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

/** Open ▸ Open instance data, without waiting for a particular instance. */
async function bindAnother(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
}
async function openInstanceData(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
  await page.locator(`.instance-subject[aria-label="${EX}room-101"]`).waitFor();
}
async function exportInstanceTtl(page, dest) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Instance data · ABox/ }).click();
  await (await download).saveAs(dest);
  return fs.readFileSync(dest, "utf8");
}
const subject = (page, local) => page.locator(`.instance-subject[aria-label="${EX}${local}"]`);
const inspector = (page) => page.locator("#instance-inspector");
const applyBtn = (page) => inspector(page).locator(".editor-actions .btn.primary");
const history = async (page) => Number((await page.locator("#undo-btn").getAttribute("title")).match(/· (\d+)\/20/)?.[1] ?? 0);

/** Close every project (accepting the prompts) and reload: nothing is restored. */
async function forgetAll(page) {
  const accept = (d) => d.accept();
  page.on("dialog", accept);
  const n = (await page.evaluate(() => window.__ontologyCanvas.docs())).length;
  for (let i = 0; i < n; i++) await page.evaluate(() => window.__ontologyCanvas.close(0));
  page.off("dialog", accept);
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForTimeout(500);
}

async function createInstance(page, curie, cls) {
  await page.locator("#new-instance-btn").click();
  await page.locator("#new-instance-iri").fill(curie);
  await page.locator("#new-instance-class").fill(cls);
  await page.locator("#new-instance-class").press("Enter");
  await subject(page, curie.split(":")[1]).waitFor();
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };

    // 1. Draft two changes on room-101: an invalid decimal blocks the whole batch.
    await openInstanceData(page, FIXTURE);
    await subject(page, "room-101").click();
    const area = inspector(page).getByLabel("Value of ex:area", { exact: true });
    await area.fill("24 m²");
    await inspector(page).getByRole("button", { name: "+ Value" }).click();
    await inspector(page).getByLabel("Predicate").fill("ex:floorCode");
    await inspector(page).getByLabel("Value of new row", { exact: true }).fill("F7");
    await inspector(page).getByText('"24 m²" is not xsd:decimal. Use 24, or change the type to string.').waitFor();
    await inspector(page).getByText("New predicate: not used in this data yet.").waitFor();
    assert.equal(await applyBtn(page).textContent(), "Apply 2");
    assert.ok(await applyBtn(page).isDisabled(), "an error blocks Apply");
    assert.equal(await page.locator("#instance-drafts").textContent(), "2 not applied · 1 error");
    assert.ok(await page.locator(`.inode.draft-error[data-id="${EX}room-101"]`).isVisible(), "the draft shows on the graph");
    assert.equal(await history(page), 0, "drafts are not history");
    await shot("01-draft-with-error.png");

    // 2. Fix the value and apply: two history entries, one per changed field.
    await area.fill("24");
    assert.ok(await applyBtn(page).isEnabled());
    await applyBtn(page).click();
    assert.equal(await history(page), 2);
    assert.match(await page.locator("#undo-btn").getAttribute("title"), /Undo: add ex:floorCode of room-101/);
    assert.equal(await page.locator("#instance-drafts").isVisible(), false);
    await shot("02-applied.png");

    // 3. Undo the second, redo it.
    await page.keyboard.press("Control+z");
    assert.equal(await history(page), 1);
    assert.equal(await inspector(page).getByLabel("Value of ex:floorCode").count(), 0);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await history(page), 2);
    assert.equal(await inspector(page).getByLabel("Value of ex:floorCode").inputValue(), "F7");

    // 4. Change room-102's type, link it to room-101; remove a literal of room-101.
    await subject(page, "room-102").click();
    await inspector(page).getByLabel("Value of rdf:type").fill("ex:MeetingRoom");
    await inspector(page).getByRole("button", { name: "+ Link" }).click();
    await inspector(page).getByLabel("Predicate").fill("ex:adjacentTo");
    await inspector(page).getByLabel("Value of new row", { exact: true }).fill("ex:room-101");
    await applyBtn(page).click();
    assert.equal(await history(page), 4);
    await subject(page, "room-101").click();
    await inspector(page).getByRole("button", { name: "Remove ex:measured" }).click();
    await applyBtn(page).click();
    assert.equal(await history(page), 5);

    // 4b. Checks before Apply: an impossible date, two rows ending in the same
    // statement. A language tag can be changed; untouched fields stay as they are.
    await subject(page, "room-102").click();
    await inspector(page).getByRole("button", { name: "+ Value" }).click();
    await inspector(page).getByLabel("Predicate").fill("ex:built");
    await inspector(page).getByLabel("Type of new row").selectOption({ label: "date" });
    await inspector(page).getByLabel("Value of new row", { exact: true }).fill("2025-02-31");
    await inspector(page).getByText('"2025-02-31" is not xsd:date.').waitFor();
    await inspector(page).getByRole("button", { name: "Remove row" }).click();
    for (let i = 0; i < 2; i++) {
      await inspector(page).getByRole("button", { name: "+ Value" }).click();
      await inspector(page).getByLabel("Predicate").last().fill("ex:note");
      await inspector(page).getByLabel("Value of new row", { exact: true }).last().fill("same");
    }
    await inspector(page).getByText("Another row already gives this statement.").waitFor();
    assert.ok(await applyBtn(page).isDisabled());
    await inspector(page).getByRole("button", { name: "Discard" }).click();
    assert.equal(await page.locator("#instance-drafts").isVisible(), false);
    await subject(page, "room-101").click();
    await inspector(page).getByLabel("Language of ex:label").nth(1).fill("de");
    await applyBtn(page).click();
    assert.equal(await history(page), 6);
    assert.equal(await inspector(page).getByLabel("Language of ex:label").nth(1).inputValue(), "de");

    // 5. Create an instance; delete another and undo the delete.
    await createInstance(page, "ex:room-103", "ex:Room");
    assert.equal(await history(page), 7);
    await createInstance(page, "ex:scratch", "ex:Room");
    await inspector(page).getByRole("button", { name: "Delete instance" }).click();
    assert.equal(await subject(page, "scratch").count(), 0);
    await page.keyboard.press("Control+z");
    await subject(page, "scratch").waitFor();
    await page.keyboard.press("Control+z");
    assert.equal(await subject(page, "scratch").count(), 0, "creating is undoable too");
    assert.equal(await history(page), 7);
    assert.ok(await page.locator(".tab .tab-dirty").first().isVisible(), "an edited dataset marks its project tab");
    await shot("03-edited.png");

    // 6. Export the edited dataset; tests/test_e2e.py compares it with the expected graph.
    const edited = await exportInstanceTtl(page, path.join(OUT, "edited.ttl"));
    assert.match(edited, /ex:room-103 a ex:Room/);

    // 7. Reopen the export: the edits are there; an unedited export gives the same bytes.
    await forgetAll(page);
    await openInstanceData(page, path.join(OUT, "edited.ttl"));
    await subject(page, "room-103").waitFor();
    await subject(page, "room-101").click();
    assert.equal(await inspector(page).getByLabel("Value of ex:floorCode").inputValue(), "F7");
    assert.equal(await exportInstanceTtl(page, path.join(OUT, "reexported.ttl")), edited);

    // 8. 21 actions over two datasets of one project: the last 20 undo, the first stays.
    await forgetAll(page);
    await openInstanceData(page, FIXTURE);
    for (let i = 1; i <= 20; i++) await createInstance(page, `ex:n${i}`, "ex:Room");
    assert.equal(await history(page), 20);
    await bindAnother(page, FIXTURE);
    await page.locator(".dataset").nth(1).waitFor();
    await createInstance(page, "ex:other", "ex:Room");
    assert.equal(await history(page), 20, "the history keeps 20 entries");

    // Another project keeps its own history.
    await page.locator("#tab-add").click();
    await page.getByRole("button", { name: "New ontology" }).click();
    await openInstanceData(page, FIXTURE);
    await createInstance(page, "ex:elsewhere", "ex:Room");
    assert.equal(await history(page), 1, "a new project starts its own history");
    await page.locator(".tab").first().click();
    assert.equal(await history(page), 20, "switching back restores the project's history");

    for (let i = 0; i < 20; i++) await page.locator("#undo-btn").click();
    assert.ok(await page.locator("#undo-btn").isDisabled());
    assert.equal(await subject(page, "other").count(), 0, "the newest action, in the second dataset, was undone");
    assert.equal(await page.locator(".dataset").nth(1).locator(".tab-dirty").count(), 0, "undone back to the file: no longer marked as edited");
    await page.locator(".dataset").first().click();
    assert.equal(await subject(page, "n1").count(), 1, "the 21st-oldest action stays applied");
    assert.equal(await subject(page, "n2").count(), 0);
    await shot("04-history-limit.png");

    // 9. A TBox without instance data: start an ABox by hand from a class.
    // Close every project first, so the reload starts empty.
    await forgetAll(page);
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "building.json"), TBOX);
    await page.locator("#ontology-terms .term", { hasText: /^ex:Room/ }).first().click();
    await page.locator("#inspector").getByRole("button", { name: "+ New instance" }).click();
    assert.equal(await page.locator("#new-instance-class").inputValue(), "ex:Room", "the class is filled in");
    assert.equal(await page.locator("#new-instance-iri").inputValue(), "ex:");
    await page.locator("#new-instance-iri").fill("ex:room-201");
    await page.locator("#new-instance-iri").press("Enter");
    await subject(page, "room-201").waitFor();
    assert.equal(await page.locator(".dataset").first().getAttribute("data-dataset"), "building-abox.ttl");
    await inspector(page).getByRole("button", { name: "+ Value" }).click();
    await inspector(page).getByLabel("Predicate").fill("ex:area");
    await inspector(page).getByLabel("Type of new row").selectOption({ label: "decimal" });
    await inspector(page).getByLabel("Value of new row", { exact: true }).fill("18.50");
    await applyBtn(page).click();
    await shot("05-new-dataset-from-tbox.png");
    const fresh = await exportInstanceTtl(page, path.join(OUT, "new.ttl"));
    assert.equal(fresh, '@prefix ex: <https://example.org/building#> .\n@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n\nex:room-201 a ex:Room ;\n    ex:area "18.50"^^xsd:decimal .\n',
      "only the prefixes in use are declared");
    // + beside Datasets starts another empty dataset of the project; the Open menu only opens files.
    assert.equal(await page.getByRole("menuitem", { name: /^New instance data/ }).count(), 0, "Open has no New item");
    await page.getByRole("button", { name: "New dataset" }).click();
    assert.equal(await page.locator(".dataset").nth(1).getAttribute("data-dataset"), "building-abox-2.ttl");

    // 10. Close a single dataset: an untouched one closes at once; one with
    // changes asks first. Its history steps go with it.
    await page.getByRole("button", { name: "Close building-abox-2.ttl" }).click();
    assert.equal(await page.locator(".dataset").count(), 1);
    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); d.dismiss(); });
    await page.getByRole("button", { name: "Close building-abox.ttl" }).click({ force: true });
    assert.match(asked, /cannot confirm that it was saved/, "exported as a download: asks first");
    assert.equal(await page.locator(".dataset").count(), 1, "cancelling keeps the dataset");
    const steps = await history(page);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Close building-abox.ttl" }).click({ force: true });
    assert.equal(await page.locator(".dataset").count(), 0);
    assert.ok(steps > 0 && await history(page) === 0, "the dataset's history steps are gone");
    assert.ok(await page.locator("#instance-empty-new").isVisible());

    // 11. Cards can be dragged; a drag does not select, Re-layout puts them back.
    await openInstanceData(page, FIXTURE);
    const cardId = await page.locator(".inode:not(.fold):not(.selected)").first().getAttribute("data-id");
    const card = page.locator(`.inode[data-id="${cardId}"]`);
    const selected = await page.evaluate(() => window.__ontologyCanvas.instances().selected);
    const b0 = await card.boundingBox();
    await page.mouse.move(b0.x + 30, b0.y + 12);
    await page.mouse.down();
    await page.mouse.move(b0.x + 130, b0.y + 92, { steps: 6 });
    await page.mouse.up();
    const b1 = await card.boundingBox();
    assert.ok(b1.x - b0.x > 50 && b1.y - b0.y > 40, `the card moved: ${JSON.stringify([b0, b1])}`);
    assert.equal(await page.evaluate(() => window.__ontologyCanvas.instances().selected), selected, "a drag does not select");
    await page.getByRole("button", { name: "Re-layout" }).click();
    const b2 = await card.boundingBox();
    assert.ok(Math.abs(b2.x - b0.x) < 2 && Math.abs(b2.y - b0.y) < 2, "Re-layout restores the automatic place");

    // 12. Alignment with the TBox: reported, not blocking; unrelated data asks first.
    await forgetAll(page);
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "building.json"), TBOX);
    const chooser2 = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
    await (await chooser2).setFiles(BUILDING);
    await page.locator(".dataset").first().waitFor();
    assert.equal(await page.locator("#instance-align").textContent(), "5 terms not in TBox");
    await page.locator("#problems-btn").click();
    const report = await page.locator("#problems-panel").innerText();
    assert.match(report, /1 of 4 classes are not defined in the TBox: sosa:Sensor/);
    assert.match(report, /4 of 7 predicates are not properties of the TBox: ex:adjacentTo/);
    await page.locator("#problems-panel .problem", { hasText: "sosa:Sensor" }).click();
    await inspector(page).getByText("Classes: 3 of 4 defined in the TBox").waitFor();
    await shot("06-alignment.png");
    let unrelated = "";
    page.once("dialog", (d) => { unrelated = d.message(); d.dismiss(); });
    const chooser3 = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
    await (await chooser3).setFiles(path.join(OUT, "unrelated.ttl"));
    await page.waitForTimeout(500);
    assert.match(unrelated, /uses none of the classes or properties of building/);
    assert.equal(await page.locator(".dataset").count(), 1, "declined: not bound");

    // 13. "All" draws every node of the dataset, without folds.
    await page.locator("#instance-hops").selectOption("all");
    assert.equal(await page.locator(".inode:not(.fold)").count(), 17);
    assert.equal(await page.locator(".inode.fold").count(), 0);
    await shot("07-all.png");

    // 14. Cards name their classes and link those the TBox defines; the
    // owl:NamedIndividual declaration is left off cards. New instances follow
    // the dataset's habit of declaring it.
    await bindAnother(page, path.join(OUT, "owl-style.ttl"));
    await page.locator(`.inode[data-id="${EX}s1"]`).waitFor();
    assert.equal(await page.locator(`.inode[data-id="${EX}s1"] .inode-type`).textContent(), "a ex:Storey");
    await page.locator("#new-instance-btn").click();
    assert.ok(await page.locator("#new-instance-declare").isChecked(), "OWL-style data: declare by default");
    await page.locator("#new-instance-iri").fill("ex:r2");
    await page.locator("#new-instance-class").fill("ex:Room");
    await page.locator("#new-instance-class").press("Enter");
    await subject(page, "r2").waitFor();
    assert.equal(await inspector(page).getByLabel("Value of rdf:type").count(), 2, "r2 a owl:NamedIndividual , ex:Room");
    await page.locator(`.inode[data-id="${EX}r2"] .ctype.defined`, { hasText: "ex:Room" }).click();
    await page.waitForFunction(() => document.getElementById("instance-view").hidden);
    assert.match(await page.locator("#inspector .insp-title").innerText(), /ex:Room/, "the card's class link opens the class in the TBox");

    // 15. Bound datasets are kept in the browser: a reload brings them back,
    // edits and view included, and returns to the ABox view.
    await page.evaluate(() => window.__ontologyCanvas.setView("instances"));
    await subject(page, "r2").click();
    const kept = await page.evaluate(() => window.__ontologyCanvas.instances());
    await page.waitForTimeout(700);  // the store is written shortly after a change
    await page.reload();
    await subject(page, "r2").waitFor();
    assert.equal(await page.evaluate(() => window.__ontologyCanvas.view()), "instances");
    const back = await page.evaluate(() => window.__ontologyCanvas.instances());
    assert.deepEqual(back.datasets.map((d) => [d.name, d.triples]), kept.datasets.map((d) => [d.name, d.triples]));
    assert.equal(back.selected, `${EX}r2`);
    const reExport = await exportInstanceTtl(page, path.join(OUT, "owl-style-reloaded.ttl"));
    assert.match(reExport, /ex:r2 a owl:NamedIndividual, ex:Room \./, "the edit survives the reload");
    // Closing the project forgets its datasets.
    await forgetAll(page);
    assert.equal((await page.evaluate(() => window.__ontologyCanvas.instances())).datasets.length, 0, "a closed project's data is gone");

    assert.deepEqual(errors, []);
    console.log("PASS ABox editing: draft/apply, errors block, create/delete, 20-step history per project, edited export round-trip");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

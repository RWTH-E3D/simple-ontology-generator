"use strict";
// Issue #21: browse instance neighbourhoods as a node-link graph and navigate between TBox and ABox.
// Run through tests/test_e2e.py. Env: BASE_URL; optional OUT_DIR (generated data) and SHOT_DIR (PNG evidence).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURES = path.join(ROOT, "tests", "fixtures");
const BUILDING_A = path.join(FIXTURES, "abox-building-a.ttl");
const BUILDING_B = path.join(FIXTURES, "abox-building-b.ttl");
const TBOX = JSON.parse(fs.readFileSync(path.join(FIXTURES, "abox-building-tbox.json"), "utf8"));
const OUT = process.env.OUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "abox-graph-"));
const SHOTS = process.env.SHOT_DIR || "";
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const EX = "https://example.org/building#";

async function openInstanceData(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
}

const state = (page) => page.evaluate(() => window.__ontologyCanvas.instances());
const node = (page, label) => page.locator(".inode:not(.fold)", { has: page.locator(".inode-title", { hasText: new RegExp(`^${label}$`) }) });
const graphLabels = (page) => page.locator("#instance-world .inode-title").allInnerTexts();

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const shot = async (name) => {
      if (!SHOTS) return;
      await page.locator("#toast").waitFor({ state: "hidden" });  // the "Opened …" notice would cover the graph
      await page.screenshot({ path: path.join(SHOTS, name) });
    };

    // 1. A standalone dataset (no TBox, no SHACL) opens as a graph around one instance.
    await openInstanceData(page, BUILDING_A);
    await page.locator(".inode.focus").waitFor();
    assert.equal(await page.getByRole("button", { name: /^ABox/ }).getAttribute("aria-pressed"), "true");
    let s = await state(page);
    assert.equal(s.focus, `${EX}Storey1`, "the best connected named instance is the first focus");
    const initial = await graphLabels(page);
    assert.ok(initial.includes("Room101") && initial.includes("BuildingA"), `neighbours drawn: ${initial}`);
    assert.ok(await page.locator(".elabel", { hasText: "ex:locatedIn" }).first().isVisible(), "object links carry readable predicates");
    assert.ok(await page.locator(".elabel", { hasText: "ex:partOf" }).isVisible());
    assert.ok(await node(page, "Room101").locator(".inode-lit", { hasText: "20.0" }).isVisible(), "literal values sit in the node");
    assert.equal(await node(page, "Storey1").locator(".inode-type").textContent(), "a ex:Storey", "rdf:type names the class in the card");
    assert.ok(!(await page.locator(".ctype.defined").count()), "without a TBox no class is a link");
    const fold = page.locator(".inode.fold");
    assert.match(await fold.innerText(), /^\+6 more$/, "Storey1's 14 neighbours fold after the first 8");
    assert.ok(await page.locator("#instance-subject-list").getByText("Room113").isVisible(), "the instance list stays for navigation");
    await shot("01-initial-graph.png");

    // 2. Expand the folded neighbours, then select one of them.
    await fold.click();
    await node(page, "Room113").waitFor();
    assert.equal(await fold.count(), 0, "all neighbours shown after expanding");
    assert.equal((await graphLabels(page)).length, 15);
    await node(page, "Room101").click();
    s = await state(page);
    assert.equal(s.selected, `${EX}Room101`);
    assert.equal(s.focus, `${EX}Storey1`, "selecting keeps the focus");
    assert.match(await page.locator("#instance-inspector .insp-title").innerText(), /ex:Room101/);
    const label = page.locator("#instance-inspector .erow", { has: page.locator(".lang-input") }).first();
    assert.equal(await label.locator("input").first().inputValue(), "Seminar", "literals with language in the inspector");
    assert.equal(await label.locator(".lang-input").inputValue(), "en");
    await shot("02-expanded-neighbour-selected.png");

    // 3. Double-click makes it the focus; IRIs the dataset only refers to stay visible.
    await node(page, "Room101").dblclick();
    await page.waitForFunction(() => window.__ontologyCanvas.instances().focus.endsWith("#Room101"));
    const unknown = node(page, "FacilityTeam");
    assert.ok(await unknown.isVisible(), "unknown IRI drawn");
    assert.match(await unknown.getAttribute("class"), /external/);
    assert.ok(await page.locator(".elabel", { hasText: "ex:managedBy" }).isVisible());
    assert.ok(await node(page, "Sensor-T1").isVisible(), "incoming links are neighbours too");
    await unknown.click();
    assert.match(await page.locator("#instance-inspector").innerText(), /External IRI[\s\S]*No statements in this dataset/i);

    // 4. Search the indexed instances, including unknown IRIs.
    await page.getByPlaceholder("Search instances or IRIs").fill("Room11");
    const listed = await page.locator("#instance-subject-list .instance-subject-name").allInnerTexts();
    assert.deepEqual(listed, ["Room110", "Room111", "Room112", "Room113"]);
    await page.getByPlaceholder("Search instances or IRIs").fill("facility");
    assert.deepEqual(await page.locator("#instance-subject-list .instance-subject-name").allInnerTexts(), ["FacilityTeam"]);
    await page.getByPlaceholder("Search instances or IRIs").fill("");
    assert.deepEqual(errors, []);

    // 5. Bind the same data to an ontology: Room101 -> class Room -> Room101 restores the graph.
    // Start empty: close every project so the reload restores nothing.
    await page.evaluate(() => { window.confirm = () => true; const n = window.__ontologyCanvas.docs().length; for (let i = 0; i < n; i++) window.__ontologyCanvas.close(0); });
    await page.reload();
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "building.json"), TBOX);
    await openInstanceData(page, BUILDING_A);
    await page.locator(".inode.focus").waitFor();
    assert.ok(await node(page, "Storey1").locator(".ctype.defined", { hasText: "ex:Storey" }).isVisible(), "a TBox class in a card links to the TBox");
    await page.locator("#instance-subject-list").getByText("Room101", { exact: true }).click();
    const canvasBox = await page.locator("#instance-canvas").boundingBox();
    await page.mouse.move(canvasBox.x + 300, canvasBox.y + 720);
    await page.mouse.down();
    await page.mouse.move(canvasBox.x + 380, canvasBox.y + 660, { steps: 4 });
    await page.mouse.up();
    await page.getByRole("button", { name: "Zoom in" }).last().click();
    const before = await state(page);
    assert.equal(before.selected, `${EX}Room101`);
    assert.equal(before.focus, `${EX}Storey1`, "a shown neighbour is selected in place");
    const transform = await page.locator("#instance-world").evaluate((el) => el.style.transform);

    await page.locator("#instance-inspector").getByRole("button", { name: "View class ex:Room" }).click();
    assert.equal(await page.getByRole("button", { name: /^TBox/ }).getAttribute("aria-pressed"), "true");
    assert.ok(await page.locator("#instance-view").isHidden());
    const classPanel = page.locator("#inspector");
    assert.match(await classPanel.locator(".insp-title").innerText(), /ex:Room/);
    assert.match(await classPanel.innerText(), /abox-building-a\.ttl\s*13 · active/, "the class counts its instances in the active dataset");
    await shot("03-class-view-room.png");

    await classPanel.getByRole("button", { name: "ex:Room101", exact: true }).click();
    assert.equal(await page.getByRole("button", { name: /^ABox/ }).getAttribute("aria-pressed"), "true");
    const after = await state(page);
    assert.deepEqual({ ...after, datasets: undefined }, { ...before, datasets: undefined }, "selection, focus and viewport restored");
    assert.equal(await page.locator("#instance-world").evaluate((el) => el.style.transform), transform);
    assert.match(await node(page, "Room101").getAttribute("class"), /selected/);
    await shot("04-back-from-class-restored.png");

    // The view switch restores the same state too, and the TBox keeps its own selection.
    await page.getByRole("button", { name: /^TBox/ }).click();
    assert.match(await classPanel.locator(".insp-title").innerText(), /ex:Room/);
    await page.getByRole("button", { name: /^ABox/ }).click();
    assert.deepEqual({ ...(await state(page)), datasets: undefined }, { ...before, datasets: undefined });

    // 6. A second dataset: the active target is named, each keeps its view, no content revision changes.
    await openInstanceData(page, BUILDING_B);
    await page.waitForFunction(() => window.__ontologyCanvas.instances().active === 1);
    assert.equal(await page.locator("#instance-target").innerText(), "abox-building-b.ttl");
    assert.equal(await page.locator('#dataset-list [aria-current="true"]').getAttribute("data-dataset"), "abox-building-b.ttl");
    assert.ok(await node(page, "StoreyB1").isVisible());
    await shot("05-second-dataset-active.png");
    // The Export menu offers the active dataset first while the ABox view is shown.
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const instanceItem = page.getByRole("menuitem", { name: /^Instance data · ABox/ });
    assert.match(await instanceItem.innerText(), /abox-building-b\.ttl/);
    assert.match(await instanceItem.getAttribute("class"), /suggested/);
    await shot("06-export-menu-abox.png");
    await page.keyboard.press("Escape");
    assert.ok(await page.locator("#export-menu").isHidden());
    await page.locator("#dataset-list").getByText("abox-building-a.ttl").click();
    assert.equal(await page.locator("#instance-target").innerText(), "abox-building-a.ttl");
    const back = await state(page);
    assert.deepEqual({ ...back, active: 0, datasets: undefined }, { ...before, active: 0, datasets: undefined }, "dataset A's view restored");
    assert.deepEqual(back.datasets.map((d) => d.revision), [0, 0], "viewing never changes content revisions");
    const docs = await page.evaluate(() => window.__ontologyCanvas.docs());
    assert.equal(docs.length, 1, "datasets bind to the open project rather than opening tabs");
    assert.equal(docs[0].fileName, "building.json");
    assert.equal(docs[0].dirty, false, "binding and browsing leave the ontology unchanged");

    // 7. Large lists page.
    const many = path.join(OUT, "many.ttl");
    fs.writeFileSync(many, "@prefix ex: <https://example.org/many#> .\n" +
      Array.from({ length: 230 }, (_, i) => `ex:item${String(i).padStart(3, "0")} a ex:Item ; ex:next ex:item${String(i + 1).padStart(3, "0")} .`).join("\n") + "\n");
    // Start empty: close every project so the reload restores nothing.
    await page.evaluate(() => { window.confirm = () => true; const n = window.__ontologyCanvas.docs().length; for (let i = 0; i < n; i++) window.__ontologyCanvas.close(0); });
    await page.reload();
    await openInstanceData(page, many);
    await page.locator(".inode.focus").waitFor();
    assert.equal(await page.locator("#instance-page").innerText(), "1–100 of 231");
    await page.getByRole("button", { name: "Next instances" }).click();
    assert.equal(await page.locator("#instance-page").innerText(), "101–200 of 231");
    await page.getByPlaceholder("Search instances or IRIs").fill("item22");
    assert.equal(await page.locator("#instance-subject-list .instance-subject").count(), 10);
    assert.ok(await page.locator("#instance-pages").isHidden());

    assert.deepEqual(errors, []);
    console.log("abox-neighborhood: ok");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

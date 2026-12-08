"use strict";
// Issue #26: undo and redo are checked like Apply. A blocked step changes nothing
// and opens the history, where the user selects actions to undo together.
// Create Room101, rename the window, add Room101's required location: undoing
// the location alone is blocked; undoing creation and location together keeps
// the rename. Env: BASE_URL, OUT_DIR; optional SHOT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const OUT = process.env.OUT_DIR;
const SHOTS = process.env.SHOT_DIR || "";
fs.mkdirSync(OUT, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const DATA = path.join(OUT, "building.ttl"), RULES = path.join(OUT, "room-rules.ttl");
fs.writeFileSync(DATA, `@prefix ex: <https://example.org/building#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:window1 a ex:Window ; rdfs:label "Window" .
`);
fs.writeFileSync(RULES, `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix ex: <https://example.org/building#> .
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ;
  sh:property [ sh:path ex:location ; sh:minCount 1 ; sh:message "A room has a location." ] .
`);
const EX = "https://example.org/building#";

async function pick(page, item, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await (await chooser).setFiles(file);
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };
    await pick(page, /^Open instance data/, DATA);
    await page.locator(".instance-subject").first().waitFor();
    await pick(page, /^Bind SHACL rules/, RULES);
    await page.locator(".toast", { hasText: "Bound room-rules.ttl" }).waitFor();

    const inspector = page.locator("#instance-inspector");
    const apply = inspector.locator(".editor-apply");
    const subject = (local) => page.locator(`.instance-subject[aria-label="${EX}${local}"]`);
    const select = async (local) => { await subject(local).click(); await inspector.locator(".editor").waitFor(); };
    const label = () => inspector.getByLabel("Value of rdfs:label", { exact: true }).inputValue();
    const revision = () => page.evaluate(() => window.__ontologyCanvas.instances().datasets[0].revision);
    const history = page.getByRole("dialog", { name: "Undo history" });
    const row = (dialog, text) => dialog.locator(".history-row", { hasText: text });
    // Apply, accepting the earlier results the check shows once.
    const applyChecked = async () => {
      const before = await revision();
      const applied = () => page.waitForFunction((r) => window.__ontologyCanvas.instances().datasets[0].revision > r, before);
      await apply.click();
      const confirm = inspector.locator(".gate.confirm");
      await Promise.race([confirm.waitFor(), applied()]);
      if (await confirm.count()) await confirm.getByRole("button", { name: /^Apply/ }).click();
      await applied();
    };

    // 1. Create Room101, rename the window, add Room101's location: three actions.
    await page.locator("#new-instance-btn").click();
    await page.locator("#new-instance-iri").fill("ex:Room101");
    await page.locator("#new-instance-class").fill("ex:Room");
    await page.locator("#new-instance-class").press("Enter");
    await subject("Room101").waitFor();
    await select("window1");
    await inspector.getByLabel("Value of rdfs:label", { exact: true }).fill("Window, north");
    await applyChecked();
    await select("Room101");
    await inspector.getByRole("button", { name: "+ Value" }).click();
    await inspector.getByLabel("Predicate").fill("ex:location");
    await inspector.getByLabel("Value of new row", { exact: true }).fill("Floor 1");
    await applyChecked();

    // 2. Undoing the location alone would leave Room101 without one: blocked, nothing changes,
    //    and the history opens with only that action selected.
    const rev = await revision();
    await page.keyboard.press("Escape");
    await page.locator("#undo-btn").click();
    await history.waitFor();
    assert.match(await history.locator(".gate.blocked").innerText(), /Undo blocked: 1 new violation[\s\S]*Room101[\s\S]*A room has a location/);
    assert.equal(await revision(), rev, "a blocked undo changes nothing");
    assert.ok(await row(history, "add ex:location of Room101").locator("input").isChecked());
    assert.equal(await row(history, "create Room101").locator("input").isChecked(), false, "dependencies are never selected for the user");
    assert.equal(await row(history, "change rdfs:label of window1").locator("input").isChecked(), false);
    assert.equal(await page.evaluate(() => document.querySelector("#undo-btn").disabled), false, "the history is intact");
    await shot("01-undo-blocked.png");

    // 3. Select the creation as well: the combined inverse is checked, then both are undone together.
    await row(history, "create Room101").locator("input").check();
    assert.equal(await history.locator(".gate").count(), 0, "a new selection needs a new check");
    await history.getByRole("button", { name: "Check" }).click();
    await history.locator(".gate.ok").waitFor();
    await shot("02-selection-checked.png");
    await history.getByRole("button", { name: "Undo 2 actions" }).click();
    await page.locator(".toast", { hasText: "Undid: 2 actions" }).waitFor();
    assert.equal(await subject("Room101").count(), 0, "Room101 is gone");
    await select("window1");
    assert.equal(await label(), "Window, north", "the rename is kept");

    // 4. The rename is still the latest undo, and undoes at once.
    await page.keyboard.press("Escape");
    await page.locator("#undo-btn").click();
    await page.locator(".toast", { hasText: "Undid: change rdfs:label of window1" }).waitFor();
    await page.locator("#redo-btn").click();
    await page.locator(".toast", { hasText: "Redid: change rdfs:label of window1" }).waitFor();

    // 5. Redo is checked too: Room101 again, without its location, is blocked.
    await page.locator("#redo-btn").click();
    const redoHistory = page.getByRole("dialog", { name: "Redo history" });
    await redoHistory.waitFor();
    assert.match(await redoHistory.locator(".gate.blocked").innerText(), /Redo blocked: 1 new violation/);
    await row(redoHistory, "add ex:location of Room101").locator("input").check();
    await redoHistory.getByRole("button", { name: "Check" }).click();
    await redoHistory.getByRole("button", { name: "Redo 2 actions" }).click();
    await page.locator(".toast", { hasText: "Redid: 2 actions" }).waitFor();
    await subject("Room101").waitFor();

    // 6. A statement changed by a later action: undoing the earlier one alone names the later one.
    await select("window1");
    await inspector.getByLabel("Value of rdfs:label", { exact: true }).fill("Window, east");
    await applyChecked();
    await page.keyboard.press("Escape");
    await page.locator("#history-btn").click();
    await history.waitFor();
    await row(history, "change rdfs:label of window1").first().locator("input").check();
    assert.equal(await row(history, "change rdfs:label of window1").count(), 2);
    // The first is the latest: choose the earlier rename only.
    await row(history, "change rdfs:label of window1").first().locator("input").uncheck();
    await row(history, "change rdfs:label of window1").last().locator("input").check();
    await history.getByRole("button", { name: "Check" }).click();
    const blocked = history.locator(".gate.blocked");
    await blocked.waitFor();
    assert.match(await blocked.innerText(), /statement changed since[\s\S]*“change rdfs:label of window1” \(#2\) needs window1 rdfs:label "Window, north" present, but “change rdfs:label of window1” \(#4\) changed it later\. Select that action too/);
    await shot("03-later-edit.png");
    await history.getByRole("button", { name: "Close" }).click();
    await select("window1");
    assert.equal(await label(), "Window, east");

    assert.deepEqual(errors, []);
    console.log("PASS undo: blocked single undo, selected inverse, rename kept, redo checked, later edit named");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

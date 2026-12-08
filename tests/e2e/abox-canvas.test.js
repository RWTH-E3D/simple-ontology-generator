// Issue #36: create and link instances on the ABox canvas, and data values that fit.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const FIXTURES = path.resolve(__dirname, "..", "fixtures");
const BUILDING_A = path.join(FIXTURES, "abox-building-a.ttl");
const TBOX = JSON.parse(fs.readFileSync(path.join(FIXTURES, "abox-building-tbox.json"), "utf8"));
const EX = "https://example.org/building#";
const SHOTS = process.env.SHOT_DIR || "";
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const card = (page, local) => page.locator(`.inode[data-id="${EX}${local}"]`);
const state = (page) => page.evaluate(() => window.__ontologyCanvas.instances());
const history = async (page) => Number((await page.locator("#undo-btn").getAttribute("title")).match(/· (\d+)\/20/)?.[1] ?? 0);

/** A point of the instance canvas with nothing on it. */
async function emptyPoint(page) {
  return page.evaluate(() => {
    const r = document.getElementById("instance-canvas").getBoundingClientRect();
    for (let y = r.top + 120; y < r.bottom - 120; y += 40) {
      for (let x = r.left + 80; x < r.right - 120; x += 40) {
        const el = document.elementFromPoint(x, y);
        const near = [[0, 0], [-110, -40], [110, 40], [-110, 40], [110, -40]].every(([dx, dy]) => {
          const e = document.elementFromPoint(x + dx, y + dy);
          return e && !e.closest(".inode, .elabel, .zoombar, .toolbar, .legend, .viewbar");
        });
        if (el && el.closest("#instance-canvas") && near) return { x, y };
      }
    }
    throw new Error("no empty point");
  });
}
/** Drag a card's link handle onto a card, or onto a point. */
async function dragLink(page, from, to) {
  const src = card(page, from);
  await src.hover();
  const h = await src.locator(".ihandle").boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  const target = typeof to === "string" ? await card(page, to).boundingBox() : null;
  const x = target ? target.x + target.width / 2 : to.x, y = target ? target.y + target.height / 2 + 8 : to.y;
  await page.mouse.move((h.x + x) / 2, (h.y + y) / 2, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
  await page.locator(".link-menu").waitFor();
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "building.json"), TBOX);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
    await (await chooser).setFiles(BUILDING_A);
    await card(page, "Storey1").waitFor();
    assert.equal((await state(page)).focus, `${EX}Storey1`);

    // 1. Double-click empty canvas: a form, a placeholder card there; the new card stays, the focus too.
    const spot = await emptyPoint(page);
    await page.mouse.dblclick(spot.x, spot.y);
    await page.locator(".inode.ghost").waitFor();
    await page.locator("#new-instance-iri").fill("ex:Room200");
    await page.locator("#new-instance-class").fill("ex:Room");
    await page.locator("#new-instance-class").press("Enter");
    await card(page, "Room200").waitFor();
    let s = await state(page);
    assert.equal(s.focus, `${EX}Storey1`, "creating on the canvas keeps the focus");
    assert.equal(s.selected, `${EX}Room200`);
    const box = await card(page, "Room200").boundingBox();
    assert.ok(Math.abs(box.x + box.width / 2 - spot.x) < 3 && Math.abs(box.y + box.height / 2 - spot.y) < 3, "the card is where it was made");
    assert.equal(await page.locator(".inode.ghost").count(), 0);
    assert.equal(await history(page), 1);

    // 2. Drag Room200 onto Storey1: the TBox property that fits comes first.
    await dragLink(page, "Room200", "Storey1");
    const items = page.locator(".link-menu .menu-item");
    assert.equal(await items.first().innerText(), "ex:locatedIn\nTBox");
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "01-link-menu.png") });
    await items.first().click();
    assert.equal(await history(page), 2);
    assert.ok(await card(page, "Room200").isVisible(), "the linked card stays");
    assert.ok(await page.locator(".elabel", { hasText: "ex:locatedIn" }).first().isVisible());
    const linked = await page.evaluate((ex) => window.__ontologyCanvas.instances(), EX);
    assert.equal(linked.selected, `${EX}Room200`);

    // 3. Drag Storey1 onto empty space: choose ex:partOf, the new instance gets its range class.
    await dragLink(page, "Storey1", await emptyPoint(page));
    assert.equal(await page.locator(".link-menu .menu-head").textContent(), "Storey1 → new instance");
    await page.locator(".link-menu .menu-item", { hasText: "ex:partOf" }).click();
    assert.equal(await page.locator("#new-instance-class").inputValue(), "ex:Building");
    await page.getByText("Linked from Storey1 by ex:partOf").waitFor();
    await page.locator("#new-instance-iri").fill("ex:BuildingB");
    await page.locator("#new-instance-iri").press("Enter");
    await card(page, "BuildingB").waitFor();
    assert.equal(await history(page), 3, "create and link are one action");

    // 4. Room200 onto Room101: no TBox property fits two rooms; the data's own predicate does.
    await dragLink(page, "Room200", "Room101");
    assert.equal(await page.locator(".link-menu .menu-item").first().innerText(), "ex:adjacentTo\nused");
    // Another property can be typed.
    await page.getByLabel("Other property").fill("ex:near");
    await page.getByLabel("Other property").press("Enter");
    assert.equal(await history(page), 4);
    await page.locator(".elabel", { hasText: "ex:near" }).waitFor();

    // 5. Values: ex:area fits a Room first and brings its datatype.
    await card(page, "Room200").click();
    const insp = page.locator("#instance-inspector");
    await insp.getByRole("button", { name: "+ Value" }).click();
    assert.equal(await page.locator("#dl-abox-values option").first().getAttribute("value"), "ex:area");
    await insp.getByLabel("Predicate").fill("ex:area");
    assert.equal(await insp.getByLabel("Type of new row").inputValue(), "http://www.w3.org/2001/XMLSchema#decimal");
    await insp.getByLabel("Value of new row", { exact: true }).fill("40");
    await insp.locator(".editor-actions .btn.primary").click();
    assert.equal(await card(page, "Room200").locator(".inode-lit .v").first().innerText(), "40");

    // 6. Undo all, back to the file; Re-layout drops the pinned card.
    for (let i = 0; i < 5; i++) await page.locator("#undo-btn").click();
    assert.equal(await card(page, "Room200").count(), 0);
    assert.equal(await card(page, "BuildingB").count(), 0);

    assert.deepEqual(errors, []);
    console.log("PASS canvas editing: double-click create, drag to link, link to a new instance, fitting values");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

"use strict";
// Issue #25, part 3: Apply checks a draft against the dataset as it was after
// the last Apply. A new violation blocks; a new warning is applied only when
// confirmed; results from before are shown once. Env: BASE_URL, OUT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const OUT = process.env.OUT_DIR;
fs.mkdirSync(OUT, { recursive: true });
const DATA = path.join(OUT, "rooms.ttl"), RULES = path.join(OUT, "room-rules.ttl");
fs.writeFileSync(DATA, `@prefix ex: <https://example.org/building#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:r1 a ex:Room ; ex:area "20.00"^^xsd:decimal ; rdfs:label "R1" .
ex:r2 a ex:Room ; rdfs:label "R2" .
`);
fs.writeFileSync(RULES, `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix ex: <https://example.org/building#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ;
  sh:property [ sh:path ex:area ; sh:minCount 1 ; sh:datatype xsd:decimal ] ;
  sh:property [ sh:path rdfs:label ; sh:minCount 1 ; sh:severity sh:Warning ] .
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
    await pick(page, /^Open instance data/, DATA);
    await page.locator(".instance-subject").first().waitFor();
    await pick(page, /^Bind SHACL rules/, RULES);
    await page.locator(".toast", { hasText: "Bound room-rules.ttl" }).waitFor();

    const inspector = page.locator("#instance-inspector");
    const gate = inspector.locator(".gate");
    const apply = inspector.locator(".editor-apply");
    const revision = () => page.evaluate(() => window.__ontologyCanvas.instances().datasets[0].revision);
    const select = async (local) => {
      await page.locator(`.instance-subject[aria-label="${EX}${local}"]`).click();
      await inspector.locator(".editor").waitFor();
    };

    // 1. Removing r1's area would add a violation: Apply is blocked, with a spinner while it checks.
    await select("r1");
    const rev0 = await revision();
    await inspector.getByRole("button", { name: "Remove ex:area" }).click();
    await page.route("**/api/validate-rules", async (route) => { await new Promise((r) => setTimeout(r, 700)); await route.continue(); });
    await apply.click();
    await page.locator("#gate-validating .spinner").waitFor();
    assert.match(await page.locator("#gate-validating").innerText(), /Checking 1 change to r1/);
    await gate.locator("b", { hasText: "Apply blocked: 1 new violation" }).waitFor();
    await page.unroute("**/api/validate-rules");
    assert.match(await gate.locator(".gate-row").innerText(), /this instance[\s\S]*ex:area/);
    assert.equal(await revision(), rev0, "a blocked change is not applied");

    // 2. Changing the draft drops the outcome: it needs a new check.
    await inspector.getByRole("button", { name: "Keep ex:area" }).click();
    assert.equal(await gate.count(), 0);

    // 3. Removing r1's label adds a warning: shown with r2's earlier violation, applied when confirmed.
    await inspector.getByRole("button", { name: "Remove rdfs:label" }).click();
    await apply.click();
    await gate.locator("b", { hasText: "1 new result to accept" }).waitFor();
    assert.match(await gate.innerText(), /already has 1 violation or warning from before/);
    assert.equal(await revision(), rev0);
    await gate.getByRole("button", { name: "Apply anyway" }).click();
    await page.locator(".toast", { hasText: "1 new result accepted" }).waitFor();
    assert.ok((await revision()) > rev0);
    // The checked version is the current report: r1 (warning) and r2 (violation) are marked.
    assert.equal(await page.locator(".instance-subject .count-badge").count(), 2);

    // 4. A change that adds nothing applies at once; the earlier results are not shown again.
    await inspector.getByRole("button", { name: "+ Value" }).click();
    await inspector.getByLabel("Predicate").fill("ex:note");
    await inspector.getByLabel("Value of new row", { exact: true }).fill("checked");
    await apply.click();
    await page.locator(".toast", { hasText: "checked, nothing new" }).waitFor();
    assert.equal(await gate.count(), 0);

    // 5. Giving r2 an area fixes its violation.
    await select("r2");
    await inspector.getByRole("button", { name: "+ Value" }).click();
    await inspector.getByLabel("Predicate").fill("ex:area");
    await inspector.getByLabel("Value of new row", { exact: true }).fill("12.5");
    await apply.click();
    await page.locator(".toast", { hasText: "1 result fixed" }).waitFor();
    assert.equal(await page.locator(`.instance-subject[aria-label="${EX}r2"] .count-badge`).count(), 0);

    // 6. A check that cannot run blocks Apply.
    await inspector.getByRole("button", { name: "+ Value" }).click();
    await inspector.getByLabel("Predicate").fill("ex:note");
    await inspector.getByLabel("Value of new row", { exact: true }).fill("later");
    await page.route("**/api/validate-rules", (route) => route.abort());
    const rev1 = await revision();
    await apply.click();
    await gate.locator("b", { hasText: "Apply blocked: the change could not be checked" }).waitFor();
    assert.equal(await revision(), rev1);
    await page.unroute("**/api/validate-rules");
    await apply.click();
    await page.locator(".toast", { hasText: "checked, nothing new" }).waitFor();

    assert.deepEqual(errors, []);
    console.log("PASS gate: block, recheck on edit, confirm with earlier results, pass, fixed, unreachable");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

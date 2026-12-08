"use strict";
// Issue #25, part 1: bind a headerless SHACL rule file to a project, validate a
// bound dataset with it, and find each result's instance. Env: BASE_URL, OUT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const OUT = process.env.OUT_DIR;
fs.mkdirSync(OUT, { recursive: true });
const DATA = path.join(OUT, "rooms.ttl"), RULES = path.join(OUT, "room-rules.ttl");
fs.writeFileSync(DATA, `@prefix ex: <https://example.org/building#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:r1 a ex:Room ; ex:area "20.00"^^xsd:decimal .
ex:r2 a ex:Room .
[] a ex:Room .
[] a ex:Room ; ex:area "large" .
`);
// No owl:Ontology header: a rule file as another team keeps it.
fs.writeFileSync(RULES, `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix ex: <https://example.org/building#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ;
  sh:property [ sh:path ex:area ; sh:minCount 1 ; sh:datatype xsd:decimal ] .
`);

async function pick(page, menu, item, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await (await chooser).setFiles(file);
}
const report = (page) => page.locator("#instance-report section.report");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);

    // 1. Bind the data and the rule file; the rules are listed read-only in Shapes.
    await pick(page, "Open", /^Open instance data/, DATA);
    await page.locator(".instance-subject").first().waitFor();
    await pick(page, "Open", /^Bind SHACL rules/, RULES);
    await page.locator(".toast", { hasText: "Bound room-rules.ttl" }).waitFor();
    const project = await page.evaluate(() => window.__ontologyCanvas.project);
    assert.equal(project.bound_rules.length, 1);
    assert.match(project.bound_rules[0].sha256, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(project).includes("sh:minCount"), "the rule text is not in the project JSON");

    // 2. Validate from the ABox view: the spinner shows while the server works.
    await page.getByRole("button", { name: "ABox", exact: false }).first().click();
    await page.route("**/api/validate-rules", async (route) => { await new Promise((r) => setTimeout(r, 800)); await route.continue(); });
    await page.locator("#instance-validate").click();
    await page.locator("#instance-validating", { hasText: "Validating rooms.ttl" }).waitFor();
    assert.ok(await page.locator("#instance-validating .spinner").isVisible());
    await page.locator(".toast", { hasText: "3 violations" }).waitFor();
    assert.ok(await page.locator("#instance-validating").isHidden(), "the spinner goes away");
    await page.unroute("**/api/validate-rules");

    // 3. The report, under the graph in the ABox view: three violations, two distinct blank nodes, the rule file named.
    await report(page).locator(".verdict", { hasText: "Does not conform" }).waitFor();
    const rows = await report(page).locator("tbody tr").allInnerTexts();
    assert.equal(rows.length, 3, rows.join("\n"));
    const blanks = rows.map((r) => r.match(/_:\S+/)?.[0]).filter(Boolean);
    assert.equal(new Set(blanks).size, 2, `two different blank nodes: ${blanks}`);
    assert.ok(rows.every((r) => r.includes("room-rules.ttl")), "each result names its rule file");
    assert.ok(rows.some((r) => r.includes("ex:RoomShape › ex:area")), "a blank-node shape is named by its owner and path");

    // 4. A result opens its instance; the inspector lists its results.
    await report(page).locator("tbody tr", { hasText: blanks[1] }).click();
    await page.locator("#instance-inspector", { hasText: blanks[1] }).first().waitFor();
    await page.locator("#instance-inspector .results-section", { hasText: "Validation · 1" }).waitFor();
    assert.ok(await page.locator(`.inode.has-violation[data-id="${blanks[1]}"] .count-badge`).isVisible(), "the card is marked");

    // 5. The list: a badge per instance with results, and a filter to only those (r1 conforms).
    assert.equal(await page.locator(".instance-subject .count-badge").count(), 3);
    await page.locator("#instance-problems", { hasText: "3 with results" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".instance-subject").length === 3);
    assert.equal(await page.locator(".instance-subject", { hasText: "r1" }).count(), 0);
    await page.locator("#instance-problems").click();

    // 6. Apply checks its change, so the report stays current; an unchecked edit (deleting r2) makes it out of date.
    const inspector = page.locator("#instance-inspector");
    await page.locator('.instance-subject[aria-label="https://example.org/building#r1"]').click();
    await inspector.getByRole("button", { name: "+ Value" }).click();
    await inspector.getByLabel("Predicate").fill("ex:note");
    await inspector.getByLabel("Value of new row", { exact: true }).fill("checked");
    await inspector.locator(".editor-actions .btn.primary").click();
    // The first Apply shows the dataset's earlier results once, to confirm.
    await inspector.locator(".gate.confirm", { hasText: "already has 3 violations or warnings" }).waitFor();
    await inspector.locator(".gate").getByRole("button", { name: "Apply", exact: true }).click();
    await page.locator(".toast", { hasText: "checked, nothing new" }).waitFor();
    assert.equal(await report(page).locator(".report-stale").count(), 0);
    assert.equal(await page.locator(".instance-subject .count-badge").count(), 3);
    await page.locator('.instance-subject[aria-label="https://example.org/building#r2"]').click();
    await inspector.getByRole("button", { name: "Delete instance" }).click();
    await report(page).locator(".report-stale").waitFor();
    assert.equal(await page.locator(".instance-subject .count-badge").count(), 0, "out-of-date results are not shown as marks");
    await page.locator("#instance-validate").click();
    await report(page).locator(".report-stale").waitFor({ state: "detached" });
    assert.equal(await page.locator(".instance-subject .count-badge").count(), 2, "fresh results mark the list again");

    // 7. Closing the report leaves a button to bring it back.
    await report(page).getByRole("button", { name: "Close report" }).click();
    await page.locator("#instance-report-btn").click();
    await report(page).waitFor();

    // 8. The ontology is checked on its own from the Shapes view, without touching the dataset's report.
    await page.getByRole("button", { name: "Shapes", exact: false }).first().click();
    await page.locator("#shapes-check").click();
    await page.locator("#shapes-view section.report .help", { hasText: "The ontology's own" }).waitFor();
    await page.getByRole("button", { name: "ABox", exact: false }).first().click();
    await report(page).locator(".verdict", { hasText: "Does not conform" }).waitFor();

    // 9. After a reload the rule file is still bound and runs.
    await page.waitForTimeout(800);
    await page.reload();
    await page.locator(".instance-subject").first().waitFor();
    await page.locator("#instance-validate").click();
    await page.locator(".toast", { hasText: "2 violations" }).waitFor();

    // 10. The project JSON opened elsewhere names the rule file and asks for it again.
    const saved = await page.evaluate(() => window.__ontologyCanvas.project);
    await page.evaluate((raw) => window.__ontologyCanvas.open(raw, "moved.json"), saved);
    await page.getByRole("button", { name: "Shapes", exact: false }).first().click();
    const row = page.locator(".rule-row.missing", { hasText: "room-rules.ttl" });
    await row.waitFor();
    const chooser = page.waitForEvent("filechooser");
    await row.getByRole("button", { name: "Bind file…" }).click();
    await (await chooser).setFiles(RULES);
    await page.locator(".rule-row:not(.missing)", { hasText: "room-rules.ttl" }).waitFor();

    assert.deepEqual(errors, []);
    console.log("PASS rules: bind, validate with progress, distinct blank nodes, reveal, reload, rebind");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

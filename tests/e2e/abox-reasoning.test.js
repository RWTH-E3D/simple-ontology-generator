"use strict";
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

const EX = "https://example.org/family#";
const prefix = `@prefix ex: <${EX}> .\n`;
const far = "https://example.org/" + "d".repeat(700) + "#";
const targets = Array.from({ length: 10 }, (_, i) => `far:item${i}`);
const limit = Number(process.env.UPLOAD_LIMIT);
const source = (prefix + `@prefix far: <${far}> .\n` +
  `ex:alice a ex:Guardian ; ex:links ${targets.join(",")} .\n[] a ex:Guardian .\n#`).padEnd(limit, '"');

function reasonParts(page) {
  return page.evaluate(async () => {
    const { headers, body } = window.reasonRequest;
    const end = Number(headers["X-Ontology-Project-Bytes"]);
    return {
      project: JSON.parse(await body.slice(0, end).text()),
      turtle: await body.slice(end).text(),
      mode: headers["X-Ontology-Blank-Nodes"],
      size: body.size,
    };
  });
}

async function bind(page, name, text) {
  await page.locator("#instance-file-input").setInputFiles({
    name, mimeType: "text/turtle", buffer: Buffer.from(text),
  });
  await page.locator(`[data-dataset="${name}"][aria-current="true"]`).waitFor();
}

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      const fetch = window.fetch;
      window.fetch = async (url, options) => {
        if (url !== "api/reason") return fetch(url, options);
        window.reasonRequest = options;
        const gate = window.reasonGate;
        window.reasonGate = null;
        const response = await fetch(url, options);
        if (gate) await gate;
        return response;
      };
    });
    await page.goto(process.env.BASE_URL);
    await page.evaluate((iri) => window.__ontologyCanvas.load({
      metadata: { ontoIRI: iri, defaultPrefix: "ex", prefixes: [`ex=${iri}`], title: "Família 家族" },
      classes: [{ id: "ex:Parent", equivalentTo: ["ex:Guardian"] }, { id: "ex:Guardian" }, { id: "ex:Person" }],
    }), EX);
    await bind(page, "family.ttl", source);
    const run = page.getByRole("button", { name: "Run reasoning" });
    const status = page.locator("#reasoning-status");
    const inferred = page.locator("#inferred-types");
    const parent = inferred.getByRole("button", { name: "ex:Parent", exact: true });
    const alice = page.locator(`.instance-subject[aria-label="${EX}alice"]`);
    const type = page.getByLabel("Value of rdf:type", { exact: true });

    for (let i = 0; i < 2; i++) {
      await run.click();
      await parent.waitFor();
      const snapshot = await reasonParts(page);
      assert.equal(snapshot.mode, "source");
      assert.equal(snapshot.turtle, source);
      assert.ok(snapshot.size > limit, "the project has its own byte budget");
      assert.equal(snapshot.project.metadata.title, "Família 家族");
      assert.equal(await status.textContent(), "2 inferred type assignments");
      assert.equal(await parent.count(), 1);
      assert.deepEqual(await type.evaluateAll((fields) => fields.map((f) => f.value)), ["ex:Guardian"]);
    }
    assert.ok(await page.locator("#undo-btn").isDisabled());
    await page.locator('.instance-subject[aria-label^="_:"]').click();
    await parent.waitFor();
    await alice.click();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Instance data · ABox/ }).click();
    assert.equal(await fs.readFile(await (await download).path(), "utf8"), source);

    // A reply from the old dataset is ignored, even after switching back.
    await page.evaluate(() => {
      window.reasonGate = new Promise((resolve) => { window.releaseReasoning = resolve; });
    });
    const stale = page.waitForResponse("**/api/reason");
    await run.click();
    await status.getByText("Running OWL 2 RL reasoning…").waitFor();
    assert.ok(await run.isDisabled());
    await bind(page, "other.ttl", prefix + "ex:eve a ex:Person .\n");
    await page.locator('[data-dataset="family.ttl"]').click();
    assert.ok((await stale).ok());
    await page.evaluate(() => window.releaseReasoning());
    assert.equal(await status.textContent(), "");
    assert.ok(await inferred.isHidden());

    await run.click();
    await parent.waitFor();
    await type.fill("ex:Person");
    assert.ok(await inferred.isVisible(), "unapplied edits do not change the reasoning inputs");
    await page.getByRole("button", { name: "Apply 1" }).click();
    assert.equal(await status.textContent(), "");
    assert.ok(await inferred.isHidden());
    await run.click();
    await status.getByText("1 inferred type assignment", { exact: true }).waitFor();
    const edited = await reasonParts(page);
    assert.equal(edited.mode, "labels");
    assert.ok(edited.turtle.includes(`ex:links ${targets.join(",")}`));
    assert.ok(edited.turtle.length < limit);
    assert.ok(await inferred.isHidden(), "Alice no longer has an inferred type");
    await page.locator('.instance-subject[aria-label^="_:"]').click();
    await parent.waitFor();
    await alice.click();

    await page.locator("#view-canvas").click();
    await page.locator(".edge-label.eq").click();
    await page.getByRole("button", { name: "Remove equivalence" }).click();
    await page.locator("#view-instances").click();
    assert.equal(await status.textContent(), "");
    await run.click();
    await status.getByText("No new types or links inferred.", { exact: true }).waitFor();

    await page.route("**/api/reason", (route) => route.fulfill({
      status: 500, json: { error: "Test reasoner error." },
    }), { times: 1 });
    await run.click();
    await status.getByText("Reasoning failed. Test reasoner error.").waitFor();
    assert.ok(await run.isEnabled());
    assert.ok(await inferred.isHidden());
    assert.equal(await type.inputValue(), "ex:Person");

    const family = JSON.parse(await fs.readFile("../fixtures/family-reasoning.json", "utf8"));
    await page.evaluate((project) => window.__ontologyCanvas.load(project), family);
    await bind(page, "grandchildren.ttl", await fs.readFile("../fixtures/family-reasoning.ttl", "utf8"));
    await page.locator(`.instance-subject[aria-label="${EX}Elena"]`).click();
    await run.click();
    await page.locator(".inode-type.inferred").filter({ hasText: "ex:Parent" }).first().waitFor();
    const grandchild = page.locator(`.iedge.inferred[data-from="${EX}Elena"][data-to="${EX}Leo"]`);
    await grandchild.waitFor({ state: "attached" });
    assert.equal(await grandchild.getAttribute("marker-end"), "url(#imk-inferred)");
    assert.ok(await page.locator(".elabel.inferred").filter({ hasText: "ex:hasGrandchild" }).isVisible());
    const inverse = page.locator(`.iedge.inferred[data-from="${EX}Leo"][data-to="${EX}Elena"]`);
    const straight = /^M[-.\d ]+ L[-.\d ]+$/;
    const curve = /^M([^Q]+) Q([^ ]+ [^ ]+) (.+)$/;
    const forward = (await grandchild.getAttribute("d")).match(curve);
    const reverse = (await inverse.getAttribute("d")).match(curve);
    assert.equal(forward[1], reverse[3]);
    assert.equal(forward[3], reverse[1]);
    const [start, control, end] = forward.slice(1).map(pair => pair.split(" ").map(Number));
    const opposite = reverse[2].split(" ").map(Number);
    assert.ok(Math.hypot(control[0] - opposite[0], control[1] - opposite[1]) > 1);
    for (const axis of [0, 1]) {
      assert.ok(Math.abs(control[axis] + opposite[axis] - start[axis] - end[axis]) < 1e-8);
    }
    assert.match(await page.locator("path.iedge:not(.inferred):not(.fold)[marker-end]").first().getAttribute("d"), straight);
    delete family.object_properties.find((p) => p.id === "ex:hasGrandchild").inverseOf;
    await page.evaluate((project) => window.__ontologyCanvas.load(project), family);
    await bind(page, "one-way.ttl", await fs.readFile("../fixtures/family-reasoning.ttl", "utf8"));
    await page.locator(`.instance-subject[aria-label="${EX}Elena"]`).click();
    await run.click();
    await grandchild.waitFor({ state: "attached" });
    assert.match(await grandchild.getAttribute("d"), straight);
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });

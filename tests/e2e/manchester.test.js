"use strict";

const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const fixture = {
      metadata: { defaultPrefix: "ex", ontoIRI: "https://example.org/family" },
      classes: [{ id: "ex:Parent" }, { id: "ex:Person" }],
      object_properties: [{ id: "ex:hasChild" }],
    };
    const input = page.locator("#file-input");
    await input.setInputFiles({
      name: "family.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(fixture)),
    });
    const parent = page.locator('[data-node="ex:Parent"]');
    const definition = page.getByLabel("Equivalent class definition");
    const lint = () => page.evaluate(() => window.__ontologyCanvas.lint().filter((m) => m.sev === "error"));
    const project = () => page.evaluate(() => window.__ontologyCanvas.project);

    await parent.click();
    await definition.fill("ex:Person and (ex:hasChild only ex:Person or ex:hasChild exactly 2 ex:Person)");
    assert.deepEqual(await lint(), []);
    await definition.fill("ex:hasChild some ex:hasChild");
    assert.ok((await lint()).some((m) => /must be a declared class/.test(m.msg)));
    await definition.fill("ex:hasChild some ex:Missing");
    assert.ok((await lint()).some((m) => /unknown class "ex:Missing"/.test(m.msg)));
    const expression = "ex:Person and (ex:hasChild some ex:Person)";
    await definition.fill(expression);
    assert.deepEqual(await lint(), []);
    assert.equal((await project()).classes[0].equivalentClassExpression, expression);

    await definition.fill(`${expression};\nex:hasChild some ex:Missing`);
    assert.ok((await lint()).some((m) => /definition 2: .*unknown class "ex:Missing"/.test(m.msg)));
    const additional = "ex:hasChild some ex:Person";
    await definition.fill(`${expression};\n${additional}`);
    assert.deepEqual(await lint(), []);
    assert.deepEqual((await project()).classes[0].equivalentClassExpression, [expression, additional]);
    await page.click("#save-btn");
    await page.waitForFunction(() => document.querySelector("#save-status").textContent.includes("Saved in browser"));
    await page.reload();
    await parent.click();
    assert.equal(await definition.inputValue(), `${expression};\n${additional}`);

    const exportTurtle = async (filename) => {
      await page.click("#export-menu-btn");
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#ttl-btn")]);
      const file = path.join(process.env.OUT_DIR, filename);
      await download.saveAs(file);
      return file;
    };
    const turtle = await exportTurtle("original.ttl");
    const imported = page.waitForResponse((response) => response.url().includes("/api/import?"));
    await input.setInputFiles(turtle);
    const response = await imported;
    assert.ok(response.ok());
    assert.deepEqual((await response.json()).warnings, []);
    await page.locator("#toast").filter({ hasText: "Imported original.ttl." }).waitFor();
    await parent.click();
    assert.equal(await definition.inputValue(), `ex:Person and ex:hasChild some ex:Person;\n${additional}`);

    // Renaming a declaration updates all occurrences, including the restriction filler.
    await page.locator('[data-node="ex:Person"]').click();
    await page.locator('[data-f="id"]').fill("ex:Human");
    await page.locator('[data-f="id"]').press("Enter");
    await page.locator('.insp-title:text-is("ex:Human")').waitFor();
    await parent.click();
    assert.equal(await definition.inputValue(), "ex:Human and ex:hasChild some ex:Human;\nex:hasChild some ex:Human");
    await definition.fill("ex:Human and ex:hasChild some (ex:Human and ex:hasChild some ex:Human);\nex:hasChild some ex:Human");
    assert.deepEqual(await lint(), []);
    await exportTurtle("edited.ttl");

    const deepest = `ex:Human and ${"ex:hasChild some ".repeat(127)}ex:Human`;
    await definition.fill(deepest);
    assert.deepEqual(await lint(), []);
    const deepFile = await exportTurtle("deep.ttl");
    const deepImport = page.waitForResponse((response) => response.url().includes("/api/import?"));
    await input.setInputFiles(deepFile);
    const deepResponse = await deepImport;
    assert.ok(deepResponse.ok());
    assert.deepEqual((await deepResponse.json()).warnings, []);
    await page.locator("#toast").filter({ hasText: "Imported deep.ttl." }).waitFor();
    await parent.click();
    assert.equal(await definition.inputValue(), deepest);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });

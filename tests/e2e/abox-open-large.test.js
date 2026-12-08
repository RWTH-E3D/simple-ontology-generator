"use strict";
// Opening a dataset with a well-connected node (a heating system feeding
// thousands of elements) must not be quadratic in its links: picking the
// starting instance once sorted the best node's neighbours at every step and
// took 40 s on a 35,000-triple building file. Run through tests/test_e2e.py.
// Env: BASE_URL, OUT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const OUT = process.env.OUT_DIR;
const LEAVES = 3000;
fs.mkdirSync(OUT, { recursive: true });
// The hub sorts first, as the server orders subjects, so that it is the best
// candidate from the start: the slow path compared every other node with it.
const lines = ["@prefix ex: <https://example.org/plant#> .", "ex:a-hub a ex:System ."];
for (let i = 0; i < LEAVES; i++) lines.push(`ex:a-hub ex:feeds ex:e-${i} .`, `ex:e-${i} a ex:Element .`);
const FILE = path.join(OUT, "hub.ttl");
fs.writeFileSync(FILE, lines.join("\n") + "\n");

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open", exact: true }).click();
    await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
    await (await chooser).setFiles(FILE);
    await page.locator(".instance-subject").first().waitFor({ timeout: 60000 });

    const took = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType("measure")
      .filter((m) => m.name.startsWith("abox-open-")).map((m) => [m.name.slice("abox-open-".length), Math.round(m.duration)])));
    assert.ok(took.focus < 1000, `picking the starting instance took ${took.focus} ms`);
    assert.ok(took.total - took.server < 5000, `the browser took ${took.total - took.server} ms after the server answered`);
    // The best connected named instance is still the one shown first.
    await page.locator("#instance-inspector", { hasText: "a-hub" }).first().waitFor();
    assert.deepEqual(errors, []);
    console.log(`PASS open large: ${JSON.stringify(took)}`);
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

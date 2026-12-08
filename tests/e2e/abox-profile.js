"use strict";
// Issue #23: profile the ABox editor on a large dataset. Not part of the test
// suite; run by hand against a running GUI server:
//
//   uv run scripts/gui-server.py --port 8765 &      (or any port)
//   cd tests/e2e && BASE_URL=http://127.0.0.1:8765/ node abox-profile.js [triples] [file.ttl]
//
// Without a file it writes a synthetic building dataset of about `triples`
// triples (default 80,000). It reports, separately from SHACL validation:
// open to first useful view, the write of the bound dataset to IndexedDB,
// instance lookup, edit to updated view, the store write after the edit, and
// recovery after a reload. Store writes are timed from the transaction's
// start to its completion, by wrapping IndexedDB, so older versions of the
// editor can be measured the same way. Prints one JSON line per run.
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");

const EX = "https://example.org/building#";
const target = Number(process.argv[2]) || 80000;
const RUNS = Number(process.env.RUNS) || 3;

/** Storeys of rooms with two windows each: 12 triples per room. */
function synthetic(triples) {
  const lines = [
    "@prefix ex: <https://example.org/building#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .", "",
    'ex:building-1 a ex:Building ; rdfs:label "Building 1"@en .',
  ];
  let n = 2, room = 0;
  for (let s = 1; n < triples; s++) {
    lines.push(`ex:storey-${s} a ex:Storey ; ex:partOf ex:building-1 ; ex:elevation "${(s * 3.2).toFixed(2)}"^^xsd:decimal .`);
    n += 3;
    for (let r = 0; r < 50 && n < triples; r++) {
      room++;
      lines.push(`ex:room-${room} a ex:Room ; rdfs:label "Room ${room}"@en ; ex:area "${(10 + (room % 40)).toFixed(2)}"^^xsd:decimal ; ex:locatedIn ex:storey-${s} .`);
      for (const w of [1, 2]) lines.push(`ex:window-${room}-${w} a ex:Window ; ex:width "1.20"^^xsd:decimal ; ex:inRoom ex:room-${room} ; ex:glazing "double" .`);
      n += 12;
    }
  }
  return { text: lines.join("\n") + "\n", triples: n, rooms: room };
}

// Times every read-write transaction: start, completion and the number of puts.
const TIMING = () => {
  window.__idbWrites = [];
  const tx = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
    const t = tx.call(this, stores, mode, ...rest);
    if (mode === "readwrite") {
      const rec = { start: performance.now(), puts: 0 };
      t.__rec = rec;
      t.addEventListener("complete", () => { rec.ms = performance.now() - rec.start; window.__idbWrites.push(rec); });
    }
    return t;
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (this.transaction.__rec) this.transaction.__rec.puts++;
    return put.apply(this, args);
  };
};
const ms = (x) => Math.round(x);

async function lastWrite(page, before, timeout = 120000) {
  await page.waitForFunction((n) => window.__idbWrites.length > n, before, { timeout });
  // A write can be followed at once by another (the draft); take the largest of the burst.
  await page.waitForTimeout(700);
  return page.evaluate((n) => window.__idbWrites.slice(n).reduce((a, b) => (b.puts > a.puts ? b : a)), before);
}

async function run(browser, file, rooms) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(TIMING);
  await page.goto(process.env.BASE_URL);
  const room = rooms > 1 ? Math.ceil(rooms / 2) : 1;
  const out = {};

  // Open to first useful view.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  let t = Date.now();
  await (await chooser).setFiles(file);
  await page.locator(".instance-subject").first().waitFor({ timeout: 300000 });
  await page.locator("#instance-canvas, .instance-graph, svg").first().waitFor({ timeout: 300000 }).catch(() => {});
  out.openToView = Date.now() - t;
  const bind = await lastWrite(page, 0);
  out.bindWrite = ms(bind.ms);
  out.bindPuts = bind.puts;

  // Lookup: search an instance by name and show it.
  t = Date.now();
  await page.locator("#instance-search").fill(`room-${room}`);
  const hit = page.locator(`.instance-subject[aria-label="${EX}room-${room}"]`);
  await hit.waitFor();
  out.lookup = Date.now() - t;
  await hit.click();

  // Edit to updated view: apply a new area and wait for the applied value.
  const field = page.locator("#instance-inspector").getByLabel("Value of ex:area", { exact: true });
  await field.fill("99.50");
  const before = await page.evaluate(() => window.__idbWrites.length);
  t = Date.now();
  await page.locator("#instance-inspector .editor-actions .btn.primary").click();
  await page.waitForFunction(() => /· 1\/20/.test(document.getElementById("undo-btn").title));
  await page.waitForFunction(() => !document.querySelector("#instance-inspector .editor-actions .btn.primary:not([disabled])"))
    .catch(() => {});
  out.editToView = Date.now() - t;
  const edit = await lastWrite(page, before);
  out.editWrite = ms(edit.ms);
  out.editPuts = edit.puts;

  // Recovery: reload until the instances are back.
  t = Date.now();
  await page.reload();
  await page.locator(".instance-subject").first().waitFor({ timeout: 300000 });
  out.recovery = Date.now() - t;

  // Leave nothing behind for the next run.
  page.on("dialog", (d) => d.accept());
  await page.evaluate(() => { while (window.__ontologyCanvas.docs().length > 1) window.__ontologyCanvas.close(0); window.__ontologyCanvas.close(0); });
  await page.waitForTimeout(500);
  await page.close();
  return out;
}

(async () => {
  let file = process.argv[3], info;
  if (!file) {
    const data = synthetic(target);
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "abox-profile-")), `synthetic-${data.triples}.ttl`);
    fs.writeFileSync(file, data.text);
    info = { file: path.basename(file), triples: data.triples, rooms: data.rooms, bytes: data.text.length };
  } else {
    info = { file: path.basename(file), bytes: fs.statSync(file).size };
  }
  const browser = await chromium.launch();
  try {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await run(browser, file, info.rooms || 1));
    const median = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, runs.map((r) => r[k]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]]));
    console.log(JSON.stringify({ ...info, runs: runs.length, median, all: runs }));
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

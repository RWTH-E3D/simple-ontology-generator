"use strict";
// Issue #23: bound datasets are kept in IndexedDB record by record. An edit
// writes only the nodes it changed; a reload rebuilds the same dataset; the
// one-record layout of version 1 is migrated; closing a dataset removes its
// records; a refused write is shown to the user.
// Run through tests/test_e2e.py. Env: BASE_URL, OUT_DIR.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "abox-roundtrip.ttl");
const BUILDING = path.join(ROOT, "tests", "fixtures", "abox-building-a.ttl");
const OUT = process.env.OUT_DIR;
const EX = "https://example.org/building#";
fs.mkdirSync(OUT, { recursive: true });

const subject = (page, local) => page.locator(`.instance-subject[aria-label="${EX}${local}"]`);
const inspector = (page) => page.locator("#instance-inspector");

async function openInstanceData(page, file) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Open instance data/ }).click();
  await (await chooser).setFiles(file);
}
async function exportInstanceTtl(page, dest) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Instance data · ABox/ }).click();
  await (await download).saveAs(dest);
  return fs.readFileSync(dest, "utf8");
}
async function setArea(page, value) {
  await subject(page, "room-101").click();
  await inspector(page).getByLabel("Value of ex:area", { exact: true }).fill(value);
  await inspector(page).locator(".editor-actions .btn.primary").click();
}
/** The store writes so far: [{ buckets }] (buckets of nodes written), oldest first. */
const writes = (page) => page.evaluate(() => performance.getEntriesByName("abox-store-write").map((m) => m.detail));
async function nextWrite(page, before) {
  await page.waitForFunction((n) => performance.getEntriesByName("abox-store-write").length > n, before);
  return (await writes(page)).at(-1);
}
/** What the database holds: its version, and per store the keys (records of nodes counted per dataset). */
const dump = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open("ontology-canvas-abox");
  req.onerror = () => reject(req.error);
  req.onsuccess = () => {
    const db = req.result, out = { version: db.version, stores: [...db.objectStoreNames] };
    if (!out.stores.includes("nodes")) { db.close(); resolve(out); return; }
    const tx = db.transaction(out.stores, "readonly");
    tx.objectStore("docs").getAll().onsuccess = (e) => { out.docs = e.target.result; };
    tx.objectStore("nodes").getAllKeys().onsuccess = (e) => { out.nodeKeys = e.target.result; };
    tx.objectStore("files").getAllKeys().onsuccess = (e) => { out.fileKeys = e.target.result; };
    tx.oncomplete = () => { db.close(); resolve(out); };
  };
}));
const subjectOrder = (page) => page.locator(".instance-subject").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.BASE_URL);

    // 1. Binding writes every node once, with the original file.
    await openInstanceData(page, FIXTURE);
    await subject(page, "room-101").waitFor();
    const first = await nextWrite(page, 0);
    assert.equal(first.buckets, 1, "a small dataset is one bucket of nodes");
    let n = (await writes(page)).length;
    await openInstanceData(page, BUILDING);
    await page.locator('[data-dataset="abox-building-a.ttl"][aria-current="true"]').waitFor();
    const second = await nextWrite(page, n);
    let db = await dump(page);
    assert.equal(db.version, 3);
    assert.equal(db.docs.length, 1);
    assert.equal(db.docs[0].datasets.length, 2, "one header lists both datasets");
    assert.equal(db.fileKeys.length, 2, "each original file is kept");
    const nodesBefore = db.nodeKeys.length;

    // 2. An edit of one value writes that node's bucket only, not the other dataset or the file.
    await page.locator('[data-dataset="abox-roundtrip.ttl"]').click();
    await subject(page, "room-101").waitFor();
    n = (await writes(page)).length;
    await setArea(page, "24");
    const edit = await nextWrite(page, n);
    assert.equal(second.buckets, 1, "binding a second dataset writes it alone: the first one is stored and unchanged");
    assert.equal(edit.buckets, 1, "an edit writes the bucket it changed");
    assert.equal((await dump(page)).nodeKeys.length, nodesBefore, "no bucket added or lost");

    // 3. A reload rebuilds the same dataset: same export, same order of instances.
    const order = await subjectOrder(page);
    const before = await exportInstanceTtl(page, path.join(OUT, "before-reload.ttl"));
    await page.reload();
    await subject(page, "room-101").waitFor();
    assert.deepEqual(await subjectOrder(page), order, "the instance list keeps its order");
    const after = await exportInstanceTtl(page, path.join(OUT, "after-reload.ttl"));
    assert.equal(after, before, "the restored dataset exports the same Turtle");
    assert.match(after, /ex:area "?24/);
    assert.ok(await page.evaluate(() => performance.getEntriesByName("abox-store-restore").length === 1), "the restore is measured");

    // 4. A version-1 record (one per project, whole datasets) is split when the page opens the database.
    await page.waitForTimeout(800);  // the write after the export
    await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("ontology-canvas-abox");
      req.onsuccess = () => {
        const db = req.result, tx = db.transaction(["docs", "datasets", "files", "nodes", "log"], "readonly"), got = {};
        tx.objectStore("docs").getAll().onsuccess = (e) => { got.docs = e.target.result; };
        for (const s of ["datasets", "files", "nodes", "log"]) {
          tx.objectStore(s).getAll().onsuccess = (e) => { got[s] = e.target.result; };
          tx.objectStore(s).getAllKeys().onsuccess = (e) => { got[s + "Keys"] = e.target.result; };
        }
        tx.oncomplete = () => {
          db.close();
          const v1 = got.docs.map((head) => ({
            docId: head.docId, savedAt: head.savedAt, datasetIndex: head.datasetIndex,
            datasets: head.datasets.map((dsId) => {
              const at = (s) => got[s].filter((_, i) => got[s + "Keys"][i][0] === head.docId && got[s + "Keys"][i][1] === dsId);
              const nodes = at("nodes").flatMap((b) => b.nodes).sort((a, b) => a.seq - b.seq).map(({ seq, ...node }) => node);
              const { nextSeq, ...meta } = at("datasets")[0];
              return { ...meta, file: at("files")[0] ?? null, log: at("log"), nodes: new Map(nodes.map((x) => [x.id, x])),
                order: nodes.map((x) => x.id), labelCounts: new Map(), keys: new Set() };
            }),
          }));
          const del = indexedDB.deleteDatabase("ontology-canvas-abox");
          del.onsuccess = () => {
            const open = indexedDB.open("ontology-canvas-abox", 1);
            open.onupgradeneeded = () => open.result.createObjectStore("docs");
            open.onsuccess = () => {
              const t = open.result.transaction("docs", "readwrite");
              for (const rec of v1) t.objectStore("docs").put(rec, rec.docId);
              t.oncomplete = () => { open.result.close(); resolve(); };
            };
          };
          del.onerror = () => reject(del.error);
        };
      };
    }));
    assert.equal((await dump(page)).version, 1);
    await page.reload();
    await subject(page, "room-101").waitFor();
    assert.equal(await exportInstanceTtl(page, path.join(OUT, "after-migration.ttl")), before, "the migrated dataset is unchanged");
    db = await dump(page);
    assert.equal(db.version, 3);
    assert.equal(db.docs[0].datasets.length, 2);
    assert.ok(db.docs[0].datasets.every((id) => typeof id === "string"), "the header lists dataset ids");
    assert.equal(db.nodeKeys.length, nodesBefore, "the nodes were split into buckets");

    // 5. Closing a dataset removes its records.
    page.on("dialog", (d) => d.accept());
    const closeBtn = page.getByRole("button", { name: "Close abox-building-a.ttl" });
    const closedName = (await closeBtn.getAttribute("aria-label")).replace(/^Close /, "");
    n = (await writes(page)).length;
    await closeBtn.click();
    await nextWrite(page, n);
    await page.waitForTimeout(200);
    db = await dump(page);
    assert.equal(db.docs[0].datasets.length, 1, `${closedName} is no longer listed`);
    assert.equal(db.fileKeys.length, 1, `the file of ${closedName} is gone`);
    assert.ok(db.nodeKeys.every((k) => k[1] === db.docs[0].datasets[0]), `no node of ${closedName} is left`);

    // 6. Full browser storage is shown, in a message and in the status bar.
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = function () { throw new DOMException("quota", "QuotaExceededError"); };
    });
    await subject(page, "room-101").waitFor();
    await setArea(page, "25");
    await page.locator(".toast.error", { hasText: "Browser storage is full" }).waitFor();
    assert.match(await page.locator("#save-status").textContent(), /browser storage is full/);

    assert.deepEqual(errors, []);
    console.log("PASS store: an edit writes one bucket; reload, v1 migration, close and quota");
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

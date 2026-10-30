"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const window = {};
const source = fs.readFileSync(path.join(__dirname, "../../gui/open-imports.js"), "utf8");
vm.runInNewContext(source, { window }, { filename: "open-imports.js" });
assert.deepEqual(Object.keys(window), ["OpenImports"]);
assert.deepEqual(Object.keys(window.OpenImports), ["answersTo", "termsOfProject", "resolveOpenImports"]);
const { answersTo, termsOfProject, resolveOpenImports } = window.OpenImports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const builtins = { owl: "http://www.w3.org/2002/07/owl#" };
const options = { builtins };
const project = (name, iri, imports = [], fields = {}) => ({
  metadata: { prefix: name, ontoIRI: iri, versionInfo: "", externalPrefixes: [], importsOnto: imports },
  classes: [], object_properties: [], data_properties: [], annotation_properties: [], ...fields,
});
const doc = (name, iri, imports = [], fields = {}) => ({
  docId: name, fileName: `${name}.json`, project: project(name, iri, imports, fields),
});

assert.deepEqual(plain(answersTo(project("a", "https://a.org/o/#", [], {
  metadata: { ontoIRI: "https://a.org/o/#", versionInfo: "1.0" },
}), options)), ["https://a.org/o/#", "https://a.org/o/1.0"]);
assert.deepEqual(plain(answersTo(project("a", "https://a.org/o/"), options)), ["https://a.org/o/"]);
const implicitSource = {
  metadata: { ontoIRI: "https://e.org/onto", defaultPrefix: "ex", prefixes: [] },
  classes: [{ id: "ex:Method", parent: [] }], object_properties: [], data_properties: [], annotation_properties: [],
};
assert.equal(plain(termsOfProject(implicitSource, { prefixes: ["local=https://e.org/onto#"] }, options))[0].id,
  "local:Method");
assert.deepEqual(plain(answersTo(project("a", "https://a.org/o", [], {
  metadata: { ontoIRI: "https://a.org/o", versionInfo: "1.0", versionIRI: "https://a.org/releases/one" },
}), options)), ["https://a.org/o", "https://a.org/releases/one"]);

const sourceProject = project("src", "https://src.org/", [], {
  classes: [
    { id: "src:B", label_en: ["", "Bee"], label: "Other", parent: ["src:A", "owl:Thing"] },
    { id: "<https://src.org/A>", label: ["", "Ay"], parent: [] },
    { id: "src:C", label_de: ["Cee"], parent: [] },
    { id: "src:D", parent: [] },
  ],
  object_properties: [{ id: "src:op", label_en: "", label_fr: ["Objet"], parent: ["src:parent"] }],
  data_properties: [{ id: "src:dp", parent: [] }],
  annotation_properties: [{ id: "src:ap", parent: [] }],
});
const consumer = { prefix: "c", ontoIRI: "https://consumer.org/", externalPrefixes: [
  "c=https://src.org/", "long=https://src.org/nested/"], importsOnto: [] };
const terms = plain(termsOfProject(sourceProject, consumer, options));
assert.deepEqual(terms.map(({ kind, id }) => [kind, id]), [
  ["ap", "c:ap"], ["class", "c:A"], ["class", "c:B"], ["class", "c:C"], ["class", "c:D"],
  ["dp", "c:dp"], ["op", "c:op"],
]);
assert.deepEqual(terms.find((t) => t.id === "c:B"), {
  id: "c:B", kind: "class", label: "Bee", parents: ["c:A", "owl:Thing"],
});
assert.equal(terms.find((t) => t.id === "c:A").label, "Ay");
assert.equal(terms.find((t) => t.id === "c:C").label, "Cee");
assert.equal(terms.find((t) => t.id === "c:D").label, "");
assert.equal(terms.find((t) => t.id === "c:op").label, "Objet");
assert.deepEqual(plain(termsOfProject(project("s", "https://src.org/", [], {
  classes: [{ id: "s:nested/Item", parent: ["<https://other.org/P>"] }],
}), consumer, options)), [{ id: "long:Item", kind: "class", label: "", parents: ["https://other.org/P"] }]);
assert.deepEqual(plain(termsOfProject(project("s", "https://old.org/", [], {
  metadata: { prefix: "s", ontoIRI: "https://old.org/", externalPrefixes: ["s=https://new.org/"],
    importsOnto: ["s=https://last.org/"] },
  classes: [{ id: "s:X", parent: [] }],
}), { prefix: "z", ontoIRI: "https://consumer.org/", externalPrefixes: [],
  importsOnto: ["z=https://last.org/"] }, options)),
[{ id: "z:X", kind: "class", label: "", parents: [] }]);

const active = doc("active", "https://active.org/", [
  "a=https://a.org/", "https://b.org/v1", "https://missing.org/", "a=https://a.org/",
]);
active.project.metadata.externalPrefixes = ["b=https://b.org/"];
const a = doc("a", "https://a.org/", ["c=https://c.org/", "https://missing.org/", "a=https://a.org/"], {
  classes: [{ id: "a:A", label_en: "A", parent: [] }],
});
const b = doc("b", "https://b.org/", ["c=https://c.org/"], {
  metadata: { prefix: "b", ontoIRI: "https://b.org/", versionInfo: "v1",
    externalPrefixes: [], importsOnto: ["c=https://c.org/"] },
});
const c = doc("c", "https://c.org/", ["https://active.org/", "https://d.org/"], {
  classes: [{ id: "c:C", parent: [] }],
});
const d = doc("d", "https://d.org/");
const resolved = plain(resolveOpenImports(active, [active, a, b, c, d], options));
assert.deepEqual(resolved.entries.map(({ iri, prefix, via }) => [iri, prefix, via]), [
  ["https://a.org/", "a", null],
  ["https://b.org/v1", "", null],
  ["https://c.org/", "c", "https://a.org/"],
  ["https://d.org/", "", "https://c.org/"],
]);
assert.deepEqual(resolved.extraImports, [
  "c=https://c.org/", "https://missing.org/", "a=https://a.org/",
  "https://active.org/", "https://d.org/",
]);
assert.deepEqual(resolved.entries[0], {
  iri: "https://a.org/", prefix: "a", status: "open", source: "a.json (open in editor)",
  via: null, message: "", terms: [{ id: "a:A", kind: "class", label: "A", parents: [] }], docId: "a",
});
const bare = doc("bare", "https://bare.org/");
const bareConsumer = doc("consumer", "https://consumer.org/", ["https://bare.org/"]);
bareConsumer.project.metadata.externalPrefixes = ["bound=https://bare.org/"];
assert.equal(resolveOpenImports(bareConsumer, [bareConsumer, bare], options).entries[0].prefix, "bound");

const moduleSource = {
  metadata: { ontoIRI: "urn:demo:ontology/person", defaultPrefix: "demo",
    prefixes: ["demo=urn:demo:term/"], importsOnto: [] },
  classes: [{ id: "demo:Person", parent: [] }],
};
const moduleConsumer = {
  metadata: { ontoIRI: "urn:demo:ontology/project", defaultPrefix: "demo",
    prefixes: ["demo=urn:demo:term/"], importsOnto: ["urn:demo:ontology/person"] },
  classes: [],
};
const moduleDocs = [
  { docId: "project", fileName: "project.json", project: moduleConsumer },
  { docId: "person", fileName: "person.json", project: moduleSource },
];
const moduleImport = plain(resolveOpenImports(moduleDocs[0], moduleDocs, options));
assert.equal(moduleImport.entries[0].iri, "urn:demo:ontology/person");
assert.equal(moduleImport.entries[0].terms[0].id, "demo:Person");

const chain = Array.from({ length: 6 }, (_, i) =>
  doc(`n${i + 1}`, `https://n${i + 1}.org/`, i < 5 ? [`https://n${i + 2}.org/`] : []));
const root = doc("root", "https://root.org/", ["https://n1.org/"]);
const limited = plain(resolveOpenImports(root, [root, ...chain], options));
assert.deepEqual(limited.entries.map((e) => e.iri), chain.slice(0, 5).map((d) => d.project.metadata.ontoIRI));
assert.deepEqual(limited.extraImports, chain.slice(0, 5).flatMap((d) => d.project.metadata.importsOnto));

console.log("open-imports.test.js: all assertions passed");

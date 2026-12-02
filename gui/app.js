// Ontology Canvas: a dependency-free editor for the simple-ontology JSON format
// (docs/json-format.md). The project object `P` is kept in exactly that shape, so
// what is saved is what the generator reads.
"use strict";
(() => {

// ---------------------------------------------------------------- constants

const FORMAT = "simple-ontology/1";
const LANG_FIELDS = ["label_en", "label_de", "definition_en", "definition_de"];
const EXTRA_ANN = ["seeAlso", "deprecated", "annotations"];
// <name>_<lang> or <name> annotation columns (docs/json-format.md, "Annotations").
const ANN_COL_RE = /^(label|definition|comment|altLabel|example|editorialNote)(?:_(.+))?$/;
const ANN_MULTI = new Set(["altLabel", "example", "editorialNote"]);
const ANN_NAMES = ["label", "definition", "comment", "altLabel", "example", "editorialNote"];
const LANG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const COMMON_ANN_PROPS = ["rdfs:isDefinedBy", "skos:note", "skos:scopeNote", "skos:historyNote", "skos:changeNote",
  "skos:hiddenLabel", "dcterms:source", "dcterms:creator", "dcterms:contributor", "dcterms:created", "dcterms:modified",
  "dcterms:license", "dcterms:bibliographicCitation", "owl:versionInfo"];
const COLUMNS = {
  metadata: ["title", "titleLang", "description", "descriptionLang", "defaultPrefix", "ontoIRI", "versionInfo", "versionIRI", "prefixes",
             "importsOnto", "createdBy", "contributedBy", "createdOn", "license", "seeAlso", "annotations"],
  classes: ["id", ...LANG_FIELDS, "parent", "equivalentTo", "disjointWith", ...EXTRA_ANN],
  restrictions: ["class_id", "property", "constraint", "value", "onClass", "onDataRange"],
  object_properties: ["id", ...LANG_FIELDS, "domain", "domain_mode", "range", "range_mode", "inverseOf", "parent",
                      "equivalentTo", "disjointWith", "chains", "characteristics", ...EXTRA_ANN],
  data_properties: ["id", ...LANG_FIELDS, "domain", "domain_mode", "range_datatype", "range_mode", "parent",
                    "equivalentTo", "disjointWith", "characteristics", ...EXTRA_ANN],
  annotation_properties: ["id", ...LANG_FIELDS, "parent", ...EXTRA_ANN],
  datatypes: ["id", ...LANG_FIELDS, ...EXTRA_ANN],
  // SHACL shapes (docs/json-format.md, "SHACL shapes"); name/description/message columns are extra keys.
  node_shapes: ["id", "targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf", "property", "severity", "deactivated"],
  property_shapes: ["id", "shape", "path", "minCount", "maxCount", "datatype", "class", "nodeKind", "pattern", "flags",
                    "minLength", "maxLength", "minInclusive", "maxInclusive", "minExclusive", "maxExclusive", "in", "hasValue",
                    "targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf", "severity", "deactivated"],
};
const MULTI = {
  metadata: ["prefixes", "importsOnto", "createdBy", "contributedBy", "seeAlso", "annotations"],
  classes: ["parent", "equivalentTo", "disjointWith", "seeAlso", "annotations"],
  restrictions: [],
  object_properties: ["domain", "range", "parent", "equivalentTo", "disjointWith", "chains", "characteristics", "seeAlso", "annotations"],
  data_properties: ["domain", "parent", "equivalentTo", "disjointWith", "characteristics", "seeAlso", "annotations"],
  annotation_properties: ["parent", "seeAlso", "annotations"],
  datatypes: ["seeAlso", "annotations"],
  node_shapes: ["targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf", "property"],
  property_shapes: ["class", "in", "targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf"],
};
const SHAPE_SHEETS = ["node_shapes", "property_shapes"];
// Shape text columns: <name> or <name>_<lang>.
const SHAPE_TEXT_RE = /^(name|description|message)(?:_(.+))?$/;
const SHAPE_TEXT_NAMES = ["name", "description", "message"];
// Multi-valued shape columns that may hold quoted literals, so ';' inside quotes stays.
const QUOTED_COLS = new Set(["in", "targetNode"]);
const SHAPE_TARGETS = ["targetClass", "targetNode", "targetSubjectsOf", "targetObjectsOf"];
const SEVERITIES = ["sh:Violation", "sh:Warning", "sh:Info"];
const NODE_KINDS = [["sh:IRI", "IRI"], ["sh:Literal", "Literal"], ["sh:BlankNode", "Blank node"],
  ["sh:BlankNodeOrIRI", "Blank node or IRI"], ["sh:BlankNodeOrLiteral", "Blank node or literal"], ["sh:IRIOrLiteral", "IRI or literal"]];
const SHAPE_RANGES = [["minExclusive", "Greater than", ">"], ["maxExclusive", "Less than", "<"],
  ["minInclusive", "At least", "≥"], ["maxInclusive", "At most", "≤"]];
const LEGACY_RESTRICTION = ["OWL_restriction_Property", "OWL_restriction_constraint", "OWL_restriction_Class"];
const TERM_SHEETS = ["classes", "object_properties", "data_properties", "annotation_properties", "datatypes"];
const SHEET_KIND = { classes: "class", object_properties: "op", data_properties: "dp", annotation_properties: "ap", datatypes: "datatype" };
const KIND_SHEET = { class: "classes", op: "object_properties", dp: "data_properties", ap: "annotation_properties", datatype: "datatypes" };
const BUILTIN_PREFIXES = {
  xsd: "http://www.w3.org/2001/XMLSchema#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  owl: "http://www.w3.org/2002/07/owl#",
  skos: "http://www.w3.org/2004/02/skos/core#",
  dcterms: "http://purl.org/dc/terms/",
  sh: "http://www.w3.org/ns/shacl#",
};
const CONSTRAINTS = [
  { v: "owl:someValuesFrom", label: "some ∃", sym: "∃", kind: "class" },
  { v: "owl:allValuesFrom", label: "only ∀", sym: "∀", kind: "class" },
  { v: "owl:hasValue", label: "value ∋", sym: "∋", kind: "value" },
  { v: "owl:minCardinality", label: "min ≥", sym: "≥", kind: "number" },
  { v: "owl:maxCardinality", label: "max ≤", sym: "≤", kind: "number" },
  { v: "owl:cardinality", label: "exactly =", sym: "=", kind: "number" },
];
const CONSTRAINT = Object.fromEntries(CONSTRAINTS.map((c) => [c.v, c]));
const CHARS = [
  { v: "owl:TransitiveProperty", name: "Transitive", badge: "T", desc: "a → b, b → c ⟹ a → c" },
  { v: "owl:SymmetricProperty", name: "Symmetric", badge: "S", desc: "a → b ⟹ b → a" },
  { v: "owl:AsymmetricProperty", name: "Asymmetric", badge: "AS", desc: "a → b ⟹ never b → a" },
  { v: "owl:ReflexiveProperty", name: "Reflexive", badge: "R", desc: "every a → a" },
  { v: "owl:IrreflexiveProperty", name: "Irreflexive", badge: "IR", desc: "never a → a" },
  { v: "owl:FunctionalProperty", name: "Functional", badge: "F", desc: "at most one object per subject" },
  { v: "owl:InverseFunctionalProperty", name: "Inverse functional", badge: "IF", desc: "at most one subject per object" },
];
const CHAR = Object.fromEntries(CHARS.map((c) => [c.v, c]));
// Pairs that are contradictory or not allowed together in OWL 2 DL.
const CHAR_CONFLICTS = [
  ["owl:TransitiveProperty", "owl:FunctionalProperty", "Not allowed with Transitive (OWL 2 DL)"],
  ["owl:TransitiveProperty", "owl:InverseFunctionalProperty", "Not allowed with Transitive (OWL 2 DL)"],
  ["owl:TransitiveProperty", "owl:AsymmetricProperty", "Not allowed with Transitive (OWL 2 DL)"],
  ["owl:TransitiveProperty", "owl:IrreflexiveProperty", "Not allowed with Transitive (OWL 2 DL)"],
  ["owl:SymmetricProperty", "owl:AsymmetricProperty", "Contradicts Symmetric"],
  ["owl:ReflexiveProperty", "owl:IrreflexiveProperty", "Contradicts Reflexive"],
];
const DATATYPE_IDS = new Set(["rdf:langString", "rdf:PlainLiteral", "rdfs:Literal", "owl:rational", "owl:real"]);
const isDatatype = (id) => /^xsd:/.test(id) || DATATYPE_IDS.has(id);
const DATATYPES = ["xsd:string", "xsd:boolean", "xsd:decimal", "xsd:integer", "xsd:double", "xsd:float",
  "xsd:nonNegativeInteger", "xsd:positiveInteger", "xsd:date", "xsd:dateTime", "xsd:time", "xsd:duration",
  "xsd:gYear", "xsd:anyURI", "rdf:langString", "rdfs:Literal"];
const PREFIX_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
// Unsaved drafts, one per open project, owned by the page (browser tab) that edits it.
const DRAFT_PREFIX = "ontology-canvas:draft:";   // + docId -> {docId, owner, savedAt, fileName, project}
const LEGACY_DRAFT_KEY = "ontology-canvas:draft"; // the single draft of earlier versions
const PAGE_PREFIX = "ontology-canvas:page:";     // + pageId -> heartbeat timestamp
const PAGE_ALIVE_MS = 30000;
// The local server only accepts API calls carrying this header (other sites cannot send it).
const API_HEADERS = { "X-Ontology-Canvas": "1" };
const NODE_W = 190;
const EDGE_GROUPS = ["sub", "eq", "op", "rs"];
const EDGE_GROUP = { sub: "sub", eq: "eq", op: "op", "op-in": "op", rs: "rs" };

// ---------------------------------------------------------------- state

let P = null;            // set by loadProject() at start-up
let sel = null;         // {kind: class|op|dp|ext|sub|rs, index?, id?, k?, parent?}
let undoStack = [];
let redoStack = [];
let fieldBefore = null;  // snapshot taken when an inspector field gains focus
let dirty = false;
let fileHandle = null;
let fileName = "";
let problems = [];
let nodeSizes = {};      // node key -> {w, h}
let nodeIndex = {};      // node key -> {key, id, kind: class|ext, index?}
let drag = null;         // active pointer gesture
let focus = null;        // {key, hops}: show only the neighbourhood of one node
// Terms of imported ontologies from the server (docs/imports.md); never saved.
let imports = { key: null, status: "idle", entries: [], terms: new Map(), message: "" };
let importsTimer = null;
let importsGen = 0;       // number of the latest /api/imports request
// What lint and the panels use: open projects (OpenImports) merged over the server's answer.
let importsView = { status: "idle", message: "", entries: [], terms: new Map() };
let visibleKeys = new Set();
let draftTimer = null;
let docId = null;        // id of the active project's draft, never saved in the file
let edits = 0;           // changes to the active project, to tell edits made during a save

// Open projects (docs/multi-project.md). The variables above hold the
// active one; docs[active] is only up to date while another project is shown.
let docs = [];
let active = -1;
// This page's id: kept across reloads of the tab (sessionStorage), different in every tab.
const pageId = (() => {
  try {
    const id = sessionStorage.getItem("ontology-canvas:page") || newId();
    sessionStorage.setItem("ontology-canvas:page", id);
    return id;
  } catch { return newId(); }
})();
function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

const $ = (id) => document.getElementById(id);
const canvas = $("canvas"), world = $("world"), edgeLayer = $("edge-layer"), labelsEl = $("labels"),
  nodesEl = $("nodes"), tempEdge = $("temp-edge"), inspector = $("inspector"), menuEl = $("connect-menu");

// ---------------------------------------------------------------- helpers

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "value") value = v;
    else if (k === "checked") el.checked = !!v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  if (value !== undefined) el.value = value;
  return el;
}
function svg(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  return el;
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const snapshot = () => JSON.stringify(P);
const today = () => new Date().toISOString().slice(0, 10);

function toList(v) {
  if (v == null) return [];
  // A JSON list is already split; only a ';'-separated string is split here.
  if (Array.isArray(v)) return v.flat(Infinity).map((x) => String(x ?? "").trim()).filter(Boolean);
  return String(v).split(";").map((x) => x.trim()).filter(Boolean);
}
/** Split a ';'-separated value, keeping ';' that sits inside double quotes. */
function splitQuoted(v) {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flat(Infinity).map((x) => String(x ?? "").trim()).filter(Boolean);
  const out = [];
  let cur = "", quoted = false, escaped = false;
  for (const ch of String(v)) {
    if (escaped) escaped = false;
    else if (ch === "\\" && quoted) escaped = true;
    else if (ch === '"') quoted = !quoted;
    if (ch === ";" && !quoted && !escaped) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

function toText(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean).join("; ");
  return String(v).trim();
}
/** The members of a union cell ("A; B" means owl:unionOf (A B)); one value is a list of one. */
function unionParts(v) { return toList(v); }
/** A restriction's value members; a hasValue literal or a cardinality is never split. */
function restrictionValues(r) {
  const con = CONSTRAINT[r.constraint];
  return con && con.kind === "class" ? unionParts(r.value) : r.value ? [r.value] : [];
}
/** Show a union cell compactly: local names joined by ∪. */
function unionLabel(v) {
  const parts = unionParts(v);
  return parts.length > 1 ? parts.map(localName).join(" ∪ ") : v;
}
/** Label shown for a term: English, untagged, German, any other language, then the local name. */
function displayLabel(t) {
  if (t.label_en) return t.label_en;
  if (t.label) return t.label;
  if (t.label_de) return t.label_de;
  for (const [k, v] of Object.entries(t)) if (/^label_/.test(k) && v && !Array.isArray(v)) return v;
  return localName(t.id);
}
const isDeprecated = (t) => /^true$/i.test(t.deprecated || "");

function localName(id) {
  const s = (id || "").replace(/^<|>$/g, "");
  const m = s.match(/[#/:]([^#/:]*)$/);
  return m && m[1] ? m[1] : s;
}
function pascal(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
function defaultPrefix() { return P.metadata.defaultPrefix || P.metadata.prefixes[0]?.split("=", 1)[0] || ""; }
function derivedNamespace(iri) { return /[#/:]$/.test(iri) ? iri : iri + "#"; }
function creationPrefix() {
  const prefix = defaultPrefix();
  if (!prefix || !(prefix in knownPrefixes())) {
    toast("Add a prefix binding in Ontology before creating a term.");
    return "";
  }
  return prefix;
}

function emptyView() { return { hiddenEdges: [], hideExternal: false, collapsed: [] }; }

function emptyProject() {
  return {
    format: FORMAT,
    metadata: {
      title: "", titleLang: "", description: "", descriptionLang: "", defaultPrefix: "ex", ontoIRI: "https://example.org/ontology/", versionInfo: "0.1",
      prefixes: ["ex=https://example.org/ontology/"], importsOnto: [], createdBy: [], contributedBy: [], createdOn: today(), license: "",
      versionIRI: "", seeAlso: [], annotations: [],
    },
    classes: [], restrictions: [], object_properties: [], data_properties: [], annotation_properties: [], datatypes: [],
    node_shapes: [], property_shapes: [],
    layout: { nodes: {}, viewport: { x: 80, y: 80, zoom: 1 }, view: emptyView() },
  };
}

function normRow(raw, sheet) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${sheet}: rows must be objects`);
  // Known columns first, in sheet order, then any extra keys untouched.
  const row = {};
  for (const col of COLUMNS[sheet]) {
    row[col] = col === "annotations" || (SHAPE_SHEETS.includes(sheet) && QUOTED_COLS.has(col)) ? splitQuoted(raw[col])
      : MULTI[sheet].includes(col) ? toList(raw[col]) : toText(raw[col]);
  }
  for (const [k, v] of Object.entries(raw)) {
    if (k in row) continue;
    if (SHAPE_SHEETS.includes(sheet)) { row[k] = SHAPE_TEXT_RE.test(k) ? toText(v) : v; continue; }
    const m = sheet !== "metadata" && sheet !== "restrictions" && k.match(ANN_COL_RE);
    row[k] = !m ? v : ANN_MULTI.has(m[1]) ? toList(v) : toText(v);
  }
  return row;
}

/** Move the legacy parallel restriction columns of a class row into restriction rows. */
function migrateLegacyRestrictions(c) {
  // Keep empty segments ("a;;b") so the three lists stay aligned; lint flags them.
  const split = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim())
    : v == null || !String(v).trim() ? [] : String(v).split(";").map((x) => x.trim()));
  const cols = LEGACY_RESTRICTION.map((k) => split(c[k]));
  LEGACY_RESTRICTION.forEach((k) => delete c[k]);
  const n = Math.max(...cols.map((l) => l.length));
  const at = (l, i) => (l.length === 1 ? l[0] : l[i] || "");
  const rows = [];
  for (let i = 0; i < n; i++) {
    rows.push(normRow({ class_id: c.id, property: at(cols[0], i), constraint: at(cols[1], i), value: at(cols[2], i) }, "restrictions"));
  }
  return rows;
}

/** Turn any accepted JSON project (lists or ';' strings) into the editor's canonical shape. */
function normalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("A project file must be a JSON object.");
  if (raw.format != null && raw.format !== FORMAT) throw new Error(`Unsupported format ${JSON.stringify(raw.format)} (expected ${FORMAT}).`);
  const p = emptyProject();
  for (const [k, v] of Object.entries(raw)) if (!(k in p)) p[k] = v;  // keep unknown keys
  p.metadata = normRow(raw.metadata || {}, "metadata");
  const old = raw.metadata || {};
  const legacyPrefixes = [...toList(old.externalPrefixes)];
  if (old.prefix) legacyPrefixes.unshift(`${toText(old.prefix)}=${derivedNamespace(p.metadata.ontoIRI)}`);
  p.metadata.prefixes = [...legacyPrefixes, ...p.metadata.prefixes].filter((entry, index, all) => all.indexOf(entry) === index);
  p.metadata.importsOnto = p.metadata.importsOnto.map((entry) => {
    const i = entry.indexOf("=");
    if (i > 0 && !isAbsoluteIri(entry)) {
      p.metadata.prefixes.push(entry);
      return entry.slice(i + 1).trim();
    }
    return entry;
  });
  p.metadata.prefixes = p.metadata.prefixes.filter((entry, index, all) => all.indexOf(entry) === index);
  if (!p.metadata.defaultPrefix && old.prefix) p.metadata.defaultPrefix = toText(old.prefix);
  delete p.metadata.prefix;
  delete p.metadata.externalPrefixes;
  for (const sheet of TERM_SHEETS) {
    if (raw[sheet] == null) continue;
    if (!Array.isArray(raw[sheet])) throw new Error(`"${sheet}" must be a list of rows.`);
    if (!COLUMNS[sheet]) continue;
    p[sheet] = raw[sheet].map((r) => normRow(r, sheet));
  }
  for (const sheet of SHAPE_SHEETS) {
    if (raw[sheet] == null) continue;
    if (!Array.isArray(raw[sheet])) throw new Error(`"${sheet}" must be a list of rows.`);
    p[sheet] = raw[sheet].map((r) => normRow(r, sheet));
  }
  const legacy = p.classes.flatMap((c) => migrateLegacyRestrictions(c));
  if (raw.restrictions != null && !Array.isArray(raw.restrictions)) throw new Error('"restrictions" must be a list of rows.');
  p.restrictions = [...legacy, ...(raw.restrictions || []).map((r) => normRow(r, "restrictions"))];
  const lay = raw.layout || {};
  p.layout.nodes = {};
  for (const [k, v] of Object.entries(lay.nodes || {})) {
    if (v && Number.isFinite(+v.x) && Number.isFinite(+v.y)) p.layout.nodes[k] = { x: +v.x, y: +v.y };
  }
  const view = lay.view || {};
  p.layout.view = {
    hiddenEdges: toList(view.hiddenEdges).filter((t) => EDGE_GROUPS.includes(t)),
    hideExternal: view.hideExternal === true,
    collapsed: toList(view.collapsed),
  };
  const vp = lay.viewport || {};
  if (Number.isFinite(+vp.x) && Number.isFinite(+vp.y) && +vp.zoom > 0) {
    p.layout.viewport = { x: +vp.x, y: +vp.y, zoom: +vp.zoom };
  }
  return p;
}

const restrictionBlank = (r) => !r.property && !r.value && !r.onClass && !r.onDataRange;

/** Prefix entries for export: the declared entries as written, plus undeclared standard built-ins. */
function exportedPrefixes(project = P) {
  const entries = [...(project.metadata.prefixes || [])];
  const bound = new Set(entries.map((e) => e.slice(0, Math.max(e.indexOf("="), 0)).trim()));
  for (const prefix of ["rdf", "rdfs", "owl", "xsd", "skos", "dcterms", "sh"]) {
    if (!bound.has(prefix)) entries.push(`${prefix}=${BUILTIN_PREFIXES[prefix]}`);
  }
  return entries;
}

/** The JSON written to disk. Rows keep their order; blank restrictions are dropped. */
function serialize(project = P) {
  const out = clone(project);
  out.format = FORMAT;
  out.metadata.prefixes = exportedPrefixes(project);
  for (const k of Object.keys(out.layout.nodes)) {
    const n = out.layout.nodes[k];
    out.layout.nodes[k] = { x: Math.round(n.x), y: Math.round(n.y) };
  }
  const vp = out.layout.viewport;
  out.layout.viewport = { x: Math.round(vp.x), y: Math.round(vp.y), zoom: +vp.zoom.toFixed(3) };
  out.restrictions = out.restrictions.filter((r) => !restrictionBlank(r));
  // Unions are edited as "A; B" and written as JSON lists.
  const cell = (parts, v) => (parts.length > 1 ? parts : v);
  for (const p of out.data_properties) p.range_datatype = cell(unionParts(p.range_datatype), p.range_datatype);
  for (const r of out.restrictions) {
    r.value = cell(restrictionValues(r), r.value);
    r.onClass = cell(unionParts(r.onClass), r.onClass);
    r.onDataRange = cell(unionParts(r.onDataRange), r.onDataRange);
  }
  return out;
}

/** Index in P.restrictions of the n-th (1-based) serialized restriction row. */
function restrictionIndexOfRow(n) {
  let seen = 0;
  for (let i = 0; i < P.restrictions.length; i++) {
    if (!restrictionBlank(P.restrictions[i]) && ++seen === n) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- prefixes & validation

let nsCache = { key: null, ns: null };
function knownPrefixes() {
  const m = P.metadata;
  const key = JSON.stringify([m.prefixes, m.defaultPrefix, m.ontoIRI]);
  if (nsCache.key === key) return nsCache.ns;
  const ns = { ...BUILTIN_PREFIXES };
  for (const e of m.prefixes) {
    const i = e.indexOf("=");
    if (i > 0) ns[e.slice(0, i).trim()] = e.slice(i + 1).trim();
  }
  if (m.defaultPrefix && !(m.defaultPrefix in ns) && isWritableIri(m.ontoIRI))
    ns[m.defaultPrefix] = derivedNamespace(m.ontoIRI);
  nsCache = { key, ns };
  return ns;
}

/** Prefixes bound twice to different IRIs, in the generator's declaration order. */
function prefixConflicts() {
  const m = P.metadata;
  const bound = { ...BUILTIN_PREFIXES };
  const out = [];
  const declare = (prefix, iri, where) => {
    if (prefix in bound && bound[prefix] !== iri) out.push(`${where}: prefix "${prefix}" is already bound to ${bound[prefix]}, cannot rebind to ${iri}`);
    else bound[prefix] = iri;
  };
  for (const e of m.prefixes) {
    const i = e.indexOf("=");
    if (i > 0) declare(e.slice(0, i).trim(), e.slice(i + 1).trim(), "prefixes");
  }
  return out;
}

/** Full IRI of a CURIE / <IRI> / absolute IRI, resolved like the generator does. */
function resolveIri(v, ns = knownPrefixes()) {
  if (!v) return "";
  if (v.startsWith("<") && v.endsWith(">")) return v.slice(1, -1).trim();
  const i = v.indexOf(":");
  if (i > 0 && v.slice(0, i) in ns) return ns[v.slice(0, i)] + v.slice(i + 1);
  return v;
}

/** Two spellings of the same term (ex:A, <https://e/A>, https://e/A). */
function sameRef(a, b, ns = knownPrefixes()) {
  return !!a && !!b && (a === b || resolveIri(a, ns) === resolveIri(b, ns));
}
function isAbsoluteIri(v) { return /^[A-Za-z][A-Za-z0-9+.-]*:/.test(v) && (v.includes("://") || /^urn:/i.test(v)); }
/** An absolute IRI the generator can write (its checked_iri rejects spaces and <>"{}|\^`). */
function isWritableIri(v) { return isAbsoluteIri(v) && !/[\s<>"{}|\\^`]/.test(v); }
function derivedVersionIri(m) {
  if (!m.ontoIRI || !m.versionInfo) return "";
  const iri = `${m.ontoIRI.replace(/[/#]+$/, "")}/${m.versionInfo}`;
  return isWritableIri(iri) ? iri : "";
}

/** Return an error message for a CURIE/IRI reference, or "" when it is fine. */
function refError(v, ns = knownPrefixes()) {
  if (!v) return "empty value";
  if (/\s/.test(v)) return `"${v}" contains spaces`;
  if (v.startsWith("<") && v.endsWith(">")) return "";
  const i = v.indexOf(":");
  if (i > 0 && v.slice(0, i) in ns) return "";
  if (isAbsoluteIri(v)) return "";
  if (i < 0) return `"${v}" is not a CURIE (prefix:name)`;
  return `unknown prefix "${v.slice(0, i)}" in "${v}"`;
}

function allTermIds() {
  const ids = new Map();
  for (const sheet of TERM_SHEETS) P[sheet].forEach((t, i) => { if (t.id && !ids.has(t.id)) ids.set(t.id, { sheet, index: i }); });
  return ids;
}
function uniqueId(base) {
  const ids = allTermIds();
  if (!ids.has(base)) return base;
  for (let n = 2; ; n++) if (!ids.has(base + n)) return base + n;
}
function findIndex(sheet, id) { return P[sheet].findIndex((t) => t.id === id); }
const KIND_NAME = { class: "class", op: "object property", dp: "data property", ap: "annotation property", datatype: "datatype" };
// Kinds of imported terms that are not classes or properties (/api/imports).
const IMPORTED_KIND_NAME = { datatype: "datatype", individual: "individual", other: "term" };

/** "class" | "op" | "dp" for a term defined in this project, else null. */
function termKind(id) {
  if (!id) return null;
  for (const sheet of TERM_SHEETS) if (P[sheet].some((t) => t.id === id)) return SHEET_KIND[sheet];
  return null;
}
function isDataProp(id) { return termKind(id) === "dp"; }
function classIndexOf(id) { return id ? P.classes.findIndex((c) => sameRef(c.id, id)) : -1; }
function restrictionsOf(id) { return P.restrictions.map((r, i) => ({ r, i })).filter(({ r }) => id && sameRef(r.class_id, id)); }
function restrictionClassIndex(ri) { const r = P.restrictions[ri]; return r ? classIndexOf(r.class_id) : -1; }

/** Mirrors the generator's owl:hasValue parsing: true when the value is written as a literal. */
function isLiteralValue(v) {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return true;
  if (/^(true|false)$/i.test(v) || /^[+-]?(\d+|\d+\.\d*|\.\d+)$/.test(v)) return true;
  return !(v.includes(":") || v.startsWith("<"));
}

/** OWL 2 DL non-simple object properties: transitive or with a chain, plus their inverses and super-properties. */
function nonSimpleProps() {
  const ns = new Set(P.object_properties.filter((p) => p.id && (p.characteristics.includes("owl:TransitiveProperty") || p.chains.length)).map((p) => p.id));
  for (let changed = true; changed;) {
    changed = false;
    const add = (id) => { if (id && !ns.has(id)) { ns.add(id); changed = true; } };
    for (const p of P.object_properties) {
      if (!p.id) continue;
      if (p.inverseOf && ns.has(p.inverseOf)) add(p.id);
      if (p.inverseOf && ns.has(p.id)) add(p.inverseOf);
      if (ns.has(p.id)) p.parent.forEach(add);
    }
  }
  return ns;
}

// rdf:/rdfs:/owl:/xsd: terms that are not annotation properties (mirrors the generator).
const ANNOTATION_BUILTINS = new Set([
  "http://www.w3.org/2000/01/rdf-schema#label", "http://www.w3.org/2000/01/rdf-schema#comment",
  "http://www.w3.org/2000/01/rdf-schema#seeAlso", "http://www.w3.org/2000/01/rdf-schema#isDefinedBy",
  "http://www.w3.org/2002/07/owl#deprecated", "http://www.w3.org/2002/07/owl#versionInfo",
  "http://www.w3.org/2002/07/owl#priorVersion", "http://www.w3.org/2002/07/owl#backwardCompatibleWith",
  "http://www.w3.org/2002/07/owl#incompatibleWith"]);
function reservedProperty(iri) {
  return ["rdf", "rdfs", "owl", "xsd"].some((p) => iri.startsWith(BUILTIN_PREFIXES[p])) && !ANNOTATION_BUILTINS.has(iri);
}

/** "p1 o p2 o p3" -> ["p1", "p2", "p3"]. */
function chainLinks(chain) { return chain.split(/\s+o\s+/).map((x) => x.trim()).filter(Boolean); }

/** Error text for an annotation value, or "" (quoted literal, number, boolean, CURIE or <IRI>). */
function annotationValueError(v) {
  if (!v) return "value is missing";
  if (/^"(?:[^"\\]|\\.)*"(@[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*|\^\^\S+)?$/.test(v)) return "";
  if (/^[+-]?(\d+|\d+\.\d*|\.\d+)$/.test(v) || /^(true|false)$/.test(v)) return "";
  if (/^<[^>\s]+>$/.test(v) || /^[A-Za-z_][\w.-]*:\S*$/.test(v)) return "";
  return `value ${v} must be "quoted text" (optionally @lang or ^^datatype), a number, true/false, a CURIE or <IRI>`;
}

function lint() {
  const out = [];
  const ns = knownPrefixes();
  const m = P.metadata;
  const meta = { kind: "meta" };
  const err = (msg, s) => out.push({ sev: "error", msg, sel: s });
  const warn = (msg, s) => out.push({ sev: "warning", msg, sel: s });
  const info = (msg, s) => out.push({ sev: "info", msg, sel: s });
  if (!isWritableIri(m.ontoIRI)) err(`Ontology IRI must be an absolute IRI (got "${m.ontoIRI}")`, meta);
  if (m.defaultPrefix && !PREFIX_RE.test(m.defaultPrefix)) err(`Invalid default prefix "${m.defaultPrefix}"`, meta);
  if (m.defaultPrefix && !(m.defaultPrefix in ns)) err(`Default prefix "${m.defaultPrefix}" has no namespace binding`, meta);
  if (m.versionIRI && !isWritableIri(m.versionIRI)) err(`Version IRI must be an absolute IRI (got "${m.versionIRI}")`, meta);
  for (const field of ["title", "description"]) {
    const language = m[`${field}Lang`];
    if (language && !LANG_RE.test(language)) err(`${field} language must be a valid language tag`, meta);
    if (language && !m[field]) err(`${field} language requires a ${field}`, meta);
  }
  for (const [col, bareOk] of [["prefixes", false], ["importsOnto", true]]) {
    for (const e of m[col]) {
      const i = e.indexOf("=");
      const valid = bareOk ? isWritableIri(e) :
        i > 0 && PREFIX_RE.test(e.slice(0, i).trim()) && isWritableIri(e.slice(i + 1).trim());
      if (!valid) {
        err(`${col}: expected "prefix=IRI"${bareOk ? " or an IRI" : ""}, got "${e}"`, meta);
      }
    }
  }

  // Term kinds by resolved IRI, so ex:A and <https://e/A> are the same term.
  const kindMap = new Map();
  for (const sheet of TERM_SHEETS) P[sheet].forEach((t) => { const k = resolveIri(t.id, ns); if (t.id && !kindMap.has(k)) kindMap.set(k, SHEET_KIND[sheet]); });
  // Imported datatypes and individuals only count as defined; kinds are classes and properties.
  const kindOf = { get: (v) => {
    const r = resolveIri(v, ns), t = importsView.terms.get(r);
    return kindMap.get(r) || (t && KIND_NAME[t.kind] ? t.kind : undefined);
  } };
  // Namespaces of loaded imports: a reference inside one must be one of its terms.
  const importSpaces = importsView.entries.filter((e) => e.status === "loaded" || e.status === "open")
    .map((e) => ({ ns: (e.prefix && ns[e.prefix]) || e.iri, entry: e }));
  const checkImported = (v, what, name, s) => {
    const r = resolveIri(v, ns);
    if (kindMap.has(r) || importsView.terms.has(r)) return;
    const hit = importSpaces.find((x) => r.startsWith(x.ns) && r !== x.ns);
    if (hit) warn(`${name}: ${what} ${v} is not defined in the imported ontology ${hit.entry.prefix || hit.entry.iri} (${hit.entry.source})`, s);
  };
  for (const c of prefixConflicts()) err(c, meta);
  const ref = (v, what, name, s) => {
    const e = refError(v, ns);
    if (e) err(`${name}: ${what} ${e}`, s);
    else checkImported(v, what, name, s);
    return !e;
  };
  const asClass = (v, what, name, s) => {
    if (!ref(v, what, name, s)) return;
    const k = kindOf.get(v);
    if (k === "op" || k === "dp" || k === "ap" || k === "datatype") err(`${name}: ${what} ${v} is a ${KIND_NAME[k]}, not a class`, s);
    else if (isDatatype(v) || (importedTerm(v) || {}).kind === "datatype") err(`${name}: ${what} ${v} is a datatype, not a class`, s);
  };
  const asDatatype = (v, what, name, s) => {
    if (!ref(v, what, name, s)) return;
    const k = kindOf.get(v);
    if (k && k !== "datatype") err(`${name}: ${what} ${v} is a ${KIND_NAME[k]}, not a datatype`, s);
  };
  const asProp = (v, what, name, s, want) => {
    if (!ref(v, what, name, s)) return;
    const k = kindOf.get(v);
    if (k === "class" || k === "datatype") err(`${name}: ${what} ${v} is a ${KIND_NAME[k]}, not a property`, s);
    else if (want && k && k !== want) err(`${name}: ${what} ${v} is a ${KIND_NAME[k]}, expected a ${KIND_NAME[want]}`, s);
    else if (!want && k === "ap") err(`${name}: ${what} ${v} is an annotation property, not an object or data property`, s);
  };
  const nonSimple = nonSimpleProps();
  const lintAnnotations = (t, name, s) => {
    for (const [k, v] of Object.entries(t)) {
      const m = k.match(ANN_COL_RE);
      if (!m || !v || (Array.isArray(v) && !v.length)) continue;
      if (m[2] && !LANG_RE.test(m[2])) err(`${name}: "${m[2]}" in column ${k} is not a language tag (e.g. en, de, pt-BR)`, s);
      if (!ANN_MULTI.has(m[1]) && Array.isArray(v) && v.length > 1) err(`${name}: only one ${m[1]}${m[2] ? " in " + m[2] : ""} is allowed`, s);
    }
    for (const v of t.seeAlso) ref(v, "seeAlso", name, s);
    if (t.deprecated && !/^(true|false)$/i.test(t.deprecated)) err(`${name}: deprecated must be true or false, got "${t.deprecated}"`, s);
    for (const e of t.annotations) {
      const i = e.indexOf("=");
      if (i <= 0) { err(`${name}: annotation "${e}" must be PROPERTY=VALUE`, s); continue; }
      const prop = e.slice(0, i).trim(), value = e.slice(i + 1).trim();
      if (ref(prop, "annotation property", name, s)) {
        const k = kindOf.get(prop);
        if (k && k !== "ap") err(`${name}: ${prop} is a ${KIND_NAME[k]}, not an annotation property`, s);
        else if (reservedProperty(resolveIri(prop, ns))) err(`${name}: ${prop} is reserved and cannot be used as an annotation`, s);
      }
      const e2 = annotationValueError(value);
      if (e2) err(`${name}: annotation ${prop}: ${e2}`, s);
      else if (!/^"|^[+-]?\d|^(true|false)$/.test(value)) ref(value, `annotation ${prop} value`, name, s);
    }
  };
  lintAnnotations(m, "Ontology", meta);

  const seen = new Map();
  const external = [];
  for (const sheet of TERM_SHEETS) {
    const kind = SHEET_KIND[sheet];
    P[sheet].forEach((t, index) => {
      const s = { kind, index };
      const name = t.id || `${sheet} row ${index + 1}`;
      if (!t.id) err(`${name}: missing id`, s);
      else {
        ref(t.id, "id", name, s);
        const key = resolveIri(t.id, ns);
        if (seen.has(key)) err(`${t.id}: duplicate id (same IRI as the ${seen.get(key)})`, s);
        else seen.set(key, `${KIND_NAME[kind]} ${t.id}`);
      }
      lintAnnotations(t, name, s);
      if (kind === "datatype") return;
      if (kind === "ap") {
        for (const v of t.parent) asProp(v, "parent", name, s, "ap");
        return;
      }
      if (kind === "class") {
        for (const v of t.parent) asClass(v, "parent", name, s);
        for (const v of t.equivalentTo) {
          if (sameRef(v, t.id, ns)) err(`${name}: a class cannot be listed as equivalent to itself`, s);
          else asClass(v, "equivalentTo", name, s);
        }
        for (const v of t.disjointWith) {
          if (sameRef(v, t.id, ns)) err(`${name}: a class cannot be disjoint with itself`, s);
          else asClass(v, "disjointWith", name, s);
        }
        return;
      }
      for (const v of t.domain) asClass(v, "domain", name, s);
      const localNamespace = ns[defaultPrefix()];
      const ranges = kind === "op" ? t.range : unionParts(t.range_datatype);
      if (localNamespace && !resolveIri(t.id, ns).startsWith(localNamespace) && (t.domain.length || ranges.length)) {
        external.push(name);
      }
      for (const [side, values] of [["domain", t.domain], ["range", ranges]]) {
        if (values.length > 1 && !t[`${side}_mode`]) warn(`${name}: multiple ${side} values default to intersection (all of them simultaneously); choose an explicit mode`, s);
      }
      for (const col of ["domain_mode", "range_mode"]) {
        if (t[col] && t[col] !== "intersection" && t[col] !== "union") err(`${name}: ${col} must be intersection or union, got "${t[col]}"`, s);
      }
      for (const v of t.parent) asProp(v, "parent", name, s, kind);
      for (const v of t.equivalentTo) asProp(v, "equivalentTo", name, s, kind);  // equivalent to itself is harmless
      for (const v of t.disjointWith) sameRef(v, t.id, ns) ? err(`${name}: a property cannot be disjoint with itself`, s) : asProp(v, "disjointWith", name, s, kind);
      if (kind === "op") {
        for (const chain of t.chains) {
          const links = chainLinks(chain);
          if (links.length < 2) err(`${name}: property chain "${chain}" needs at least two properties joined by " o "`, s);
          for (const l of links) asProp(l, "chain link", name, s, "op");
        }
        for (const v of t.disjointWith) {
          if (nonSimple.has(t.id) || nonSimple.has(v)) { warn(`${name}: disjointWith ${v} involves a non-simple (transitive/chain) property, not OWL 2 DL`, s); break; }
        }
      }
      if (kind === "op") {
        for (const v of t.range) asClass(v, "range", name, s);
        if (t.inverseOf) asProp(t.inverseOf, "inverseOf", name, s, "op");
      } else {
        for (const v of ranges) asDatatype(v, "range", name, s);
      }
      for (const c of t.characteristics) {
        if (!CHAR[c]) err(`${name}: unknown characteristic "${c}"`, s);
        else if (kind === "dp" && c !== "owl:FunctionalProperty") err(`${name}: data properties can only be Functional`, s);
      }
      for (const [a, b, why] of CHAR_CONFLICTS) {
        if (why.startsWith("Contradicts") && t.characteristics.includes(a) && t.characteristics.includes(b)) {
          warn(`${name}: ${CHAR[a].name} and ${CHAR[b].name} contradict each other`, s);
        }
      }
      if (kind === "op" && nonSimple.has(t.id)) {
        const bad = t.characteristics.filter((c) => ["owl:FunctionalProperty", "owl:InverseFunctionalProperty", "owl:AsymmetricProperty", "owl:IrreflexiveProperty"].includes(c));
        if (bad.length) warn(`${name}: non-simple (transitive/chain) property cannot be ${bad.map((c) => CHAR[c].name).join("/")} in OWL 2 DL`, s);
      }
    });
  }
  if (external.length) {
    info(`${external.length} ${external.length > 1 ? "properties" : "property"} outside the default term namespace have domain/range, which are global axioms affecting every use, not class-local field rules: ${external.join(", ")}`, meta);
  }

  P.restrictions.forEach((r, ri) => {
    if (restrictionBlank(r)) return;
    const s = { kind: "rs", r: ri };
    const name = `${r.class_id || "?"} restriction`;
    if (!r.class_id) err(`${name}: no class`, s);
    else if (classIndexOf(r.class_id) < 0) err(`${name}: ${r.class_id} is not a class of this ontology`, s);
    if (!r.property) { err(`${name}: property is missing`, s); return; }
    asProp(r.property, "property", name, s);
    const con = CONSTRAINT[r.constraint];
    if (!con) { err(`${name}: unsupported constraint "${r.constraint}"`, s); return; }
    const pk = kindOf.get(r.property);
    const label = `${name} on ${r.property}`;
    if (!r.value) { err(`${label}: value is missing`, s); return; }
    if (con.kind === "class") {
      const values = restrictionValues(r);
      for (const v of values) {
        if (pk === "dp") {
          if (kindOf.get(v) === "class") err(`${label}: a data property needs a datatype, not the class ${v}`, s);
          else asDatatype(v, "value", label, s);
        } else if (pk === "op") asClass(v, "value", label, s);
        else ref(v, "value", label, s);
      }
      if (!pk && values.length > 1) {
        const types = values.map((v) => isDatatype(v) || kindOf.get(v) === "datatype");
        if (types.some(Boolean) && !types.every(Boolean)) err(`${label}: a union value mixes classes and datatypes`, s);
      }
    } else if (con.kind === "value") {
      const literal = isLiteralValue(r.value);
      if (pk === "dp" && !literal) err(`${label}: hasValue on a data property needs a literal, got ${r.value}`, s);
      else if (pk === "op" && literal) err(`${label}: hasValue on an object property needs an individual, got ${r.value}`, s);
      else if (!literal) ref(r.value, "value", label, s);
    } else if (!/^\d+$/.test(r.value)) {
      err(`${label}: ${r.constraint} needs a non-negative integer, got "${r.value}"`, s);
    }
    if (con.kind !== "number" && (r.onClass || r.onDataRange)) err(`${label}: onClass/onDataRange only apply to cardinalities`, s);
    if (r.onClass && r.onDataRange) err(`${label}: use onClass or onDataRange, not both`, s);
    if (r.onClass) {
      if (pk === "dp") err(`${label}: a data property is qualified with onDataRange, not onClass`, s);
      else for (const v of unionParts(r.onClass)) asClass(v, "onClass", label, s);
    }
    if (r.onDataRange) {
      if (pk === "op") err(`${label}: an object property is qualified with onClass, not onDataRange`, s);
      else for (const v of unionParts(r.onDataRange)) asDatatype(v, "onDataRange", label, s);
    }
    if (con.kind === "number" && nonSimple.has(r.property)) warn(`${label}: cardinality on a non-simple (transitive) property is not OWL 2 DL`, s);
  });
  lintShapes({ err, warn, ref, asClass, asDatatype, kindOf, ns });
  return out;
}

/** "" or why a SHACL value cell is invalid: "text", "text"@lang, "x"^^dt, a number, true/false, a CURIE or <IRI>. */
function shapeValueError(v, literalOnly) {
  if (/^"/.test(v)) return /^"(?:[^"\\]|\\.)*"(@[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*|\^\^\S+)?$/.test(v) ? "" : `${v} is not a valid quoted literal`;
  if (/^[+-]?(\d+|\d+\.\d*|\.\d+)$/.test(v) || /^(true|false)$/i.test(v)) return "";
  if (literalOnly) return `expected a literal such as 0, 2.5 or "2020-01-01"^^xsd:date, got ${v}`;
  if (v.startsWith("<") || v.includes(":")) return "";
  return `"${v}" is neither a CURIE/IRI nor a literal; write text as "quoted"`;
}
const isCount = (v) => /^\d+$/.test(v);
/** The node shape that owns an inline property shape, by its `shape` cell. */
function ownerIndex(ps) { return ps.shape ? P.node_shapes.findIndex((n) => sameRef(n.id, ps.shape)) : -1; }
/** Indexes of the property shapes a node shape uses: its inline ones and the shared ones it lists. */
function shapeMembers(ni) {
  const n = P.node_shapes[ni];
  const out = [];
  P.property_shapes.forEach((ps, i) => { if (ownerIndex(ps) === ni) out.push(i); });
  for (const ref of n.property) {
    const i = P.property_shapes.findIndex((ps) => ps.id && sameRef(ps.id, ref));
    if (i >= 0 && !out.includes(i)) out.push(i);
  }
  return out;
}
/** Node shapes that list a shared property shape in their `property` column. */
function shapeUsers(pi) {
  const ps = P.property_shapes[pi];
  return ps.id ? P.node_shapes.map((n, i) => ({ n, i })).filter(({ n }) => n.property.some((r) => sameRef(r, ps.id))) : [];
}

/** Live checks of the shape sheets, mirroring the generator's errors and warnings. */
function lintShapes({ err, warn, ref, asClass, asDatatype, kindOf, ns }) {
  const shapes = new Map();   // resolved IRI -> "node shape ex:A"
  const asPath = (v, what, name, s) => {
    if (!ref(v, what, name, s)) return;
    const k = kindOf.get(v);
    if (k === "class" || k === "datatype") err(`${name}: ${what} ${v} is a ${KIND_NAME[k]}, not a property`, s);
    else if (isDatatype(v)) err(`${name}: ${what} ${v} is a datatype, not a property`, s);
  };
  const value = (v, what, name, s, literalOnly) => {
    const e = shapeValueError(v, literalOnly);
    if (e) err(`${name}: ${what}: ${e}`, s);
    else if (!/^"|^[+-]?\.?\d|^(true|false)$/i.test(v)) ref(v, what, name, s);
  };
  const common = (t, name, s) => {
    for (const v of t.targetClass) asClass(v, "targetClass", name, s);
    for (const v of t.targetNode) value(v, "targetNode", name, s);
    for (const v of [...t.targetSubjectsOf, ...t.targetObjectsOf]) asPath(v, "target property", name, s);
    if (t.severity && !SEVERITIES.some((x) => sameRef(x, t.severity, ns))) err(`${name}: severity must be ${SEVERITIES.join(", ")}, got "${t.severity}"`, s);
    if (t.deactivated && !/^(true|false)$/i.test(t.deactivated)) err(`${name}: deactivated must be true or false, got "${t.deactivated}"`, s);
    for (const k of Object.keys(t)) {
      const m = k.match(SHAPE_TEXT_RE);
      if (m && m[2] && !LANG_RE.test(m[2])) err(`${name}: "${m[2]}" in column ${k} is not a language tag (e.g. en, de)`, s);
    }
    return SHAPE_TARGETS.some((c) => t[c].length);
  };
  const claim = (t, sheet, index, name, s) => {
    if (!ref(t.id, "id", name, s)) return;
    const key = resolveIri(t.id, ns);
    const k = kindOf.get(t.id);
    if (shapes.has(key)) err(`${t.id}: duplicate shape id (same IRI as the ${shapes.get(key)})`, s);
    else if (k && k !== "class") err(`${t.id}: already used by a ${KIND_NAME[k]}; a shape can share its IRI only with a class`, s);
    shapes.set(key, `${sheet === "node_shapes" ? "node shape" : "property shape"} ${t.id}`);
  };
  P.node_shapes.forEach((n, index) => {
    const s = { kind: "ns", index };
    const name = n.id || `node shape ${index + 1}`;
    if (!n.id) err(`${name}: missing id`, s);
    else claim(n, "node_shapes", index, name, s);
  });
  P.property_shapes.forEach((ps, index) => { if (ps.id) claim(ps, "property_shapes", index, ps.id, { kind: "ps", index }); });
  const referenced = new Set();
  P.node_shapes.forEach((n, index) => {
    const s = { kind: "ns", index };
    const name = n.id || `node shape ${index + 1}`;
    const targeted = common(n, name, s);
    for (const v of n.property) {
      if (!P.property_shapes.some((ps) => ps.id && sameRef(ps.id, v, ns))) err(`${name}: property ${v} is not a shared property shape of this project`, s);
      else referenced.add(resolveIri(v, ns));
    }
    if (n.id && !targeted && kindOf.get(n.id) !== "class") warn(`${name}: no target (instances of a class, nodes, subjects or objects of a property), so it checks nothing`, s);
  });
  P.property_shapes.forEach((ps, index) => {
    const s = { kind: "ps", index };
    const name = ps.id || `${ps.shape || "?"} › ${ps.path || "(no path)"}`;
    if (ps.shape) {
      if (ownerIndex(ps) < 0) err(`${name}: shape ${ps.shape} is not a node shape of this project`, s);
    } else if (!ps.id) err(`${name}: a property constraint without an id needs its node shape`, s);
    if (!ps.path) err(`${name}: path is missing`, s);
    else asPath(ps.path, "path", name, s);
    const targeted = common(ps, name, s);
    if (ps.datatype) asDatatype(ps.datatype, "datatype", name, s);
    for (const v of ps.class) asClass(v, "class", name, s);
    if (ps.nodeKind && !NODE_KINDS.some(([v]) => sameRef(v, ps.nodeKind, ns))) err(`${name}: nodeKind must be one of ${NODE_KINDS.map(([v]) => v).join(", ")}`, s);
    for (const c of ["minCount", "maxCount", "minLength", "maxLength"]) {
      if (ps[c] && !isCount(ps[c])) err(`${name}: ${c} needs a non-negative integer, got "${ps[c]}"`, s);
    }
    for (const [c] of SHAPE_RANGES) if (ps[c]) value(ps[c], c, name, s, true);
    if (ps.flags && !ps.pattern) err(`${name}: flags need a pattern`, s);
    if (ps.flags && !/^[smixq]+$/.test(ps.flags)) err(`${name}: flags may only use the letters s, m, i, x, q`, s);
    for (const v of ps.in) value(v, "in", name, s);
    if (ps.hasValue) value(ps.hasValue, "hasValue", name, s);
    for (const [lo, hi] of [["minCount", "maxCount"], ["minLength", "maxLength"]]) {
      if (isCount(ps[lo]) && isCount(ps[hi]) && +ps[lo] > +ps[hi]) warn(`${name}: ${lo} ${ps[lo]} > ${hi} ${ps[hi]}; no value can conform`, s);
    }
    if (!ps.shape && ps.id && !referenced.has(resolveIri(ps.id, ns)) && !targeted) warn(`${name}: not used by a node shape and has no target, so it checks nothing`, s);
  });
}

// ---------------------------------------------------------------- undo / change tracking

function afterChange(before, opts = {}) {
  if (before !== snapshot()) {
    undoStack.push(before);
    if (undoStack.length > 300) undoStack.shift();
    redoStack = [];
    setDirty(true);
  }
  render(opts);
}
function mutate(fn, opts) { const before = snapshot(); fn(); afterChange(before, opts); }

function undo() {
  if (!undoStack.length) return;
  redoStack.push(snapshot());
  P = JSON.parse(undoStack.pop());
  fixSelection(); setDirty(true); render();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(snapshot());
  P = JSON.parse(redoStack.pop());
  fixSelection(); setDirty(true); render();
}
function fixSelection() {
  if (!sel) return;
  if (sel.kind === "rs") { if (!P.restrictions[sel.r]) sel = null; return; }
  if (sel.kind === "ns" || sel.kind === "ps") { if (!P[sel.kind === "ns" ? "node_shapes" : "property_shapes"][sel.index]) sel = null; return; }
  const sheet = KIND_SHEET[sel.kind] || (sel.kind === "sub" || sel.kind === "eq" ? "classes" : null);
  if (sheet && !P[sheet][sel.index]) sel = null;
}

function setDirty(d) {
  dirty = d;
  if (d) edits++;
  if (d) scheduleDraft();
  renderSaveStatus();
}
function scheduleDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { draftTimer = null; writeDraft(); }, 400);
}
/** Write a pending draft of the active project now (before switching or leaving). */
function flushDraft() {
  if (!draftTimer) return;
  clearTimeout(draftTimer);
  draftTimer = null;
  writeDraft();
}
function writeDraft() {
  if (!dirty) return;
  const draft = { docId, owner: pageId, savedAt: Date.now(), fileName, project: serialize() };
  try { localStorage.setItem(DRAFT_PREFIX + docId, JSON.stringify(draft)); } catch { /* storage unavailable */ }
}
function removeDraft(id) {
  if (id === docId) { clearTimeout(draftTimer); draftTimer = null; }
  try { localStorage.removeItem(DRAFT_PREFIX + id); } catch { /* ignore */ }
}
let savedLabel = "";
function renderSaveStatus() {
  $("save-status").textContent = dirty ? (fileName ? `${fileName} · unsaved changes (draft kept in browser)` : "Unsaved · draft kept in browser") : savedLabel;
  $("undo-btn").disabled = !undoStack.length;
  $("redo-btn").disabled = !redoStack.length;
  renderTabs();
}

// ---------------------------------------------------------------- graph model (nodes & edges)

/** An object property gets its own hub node unless it maps one domain to one range. */
const needsHub = (p) => p.domain.length + p.range.length > 0 && !(p.domain.length === 1 && p.range.length === 1);
const hubKey = (p, index) => `prop:${p.id || "#" + index}`;

function buildNodes() {
  const nodes = [];
  const byId = {};
  P.classes.forEach((c, index) => {
    const key = c.id && !byId[c.id] ? c.id : `__row${index}`;
    const n = { key, id: c.id, kind: "class", index };
    nodes.push(n);
    if (c.id && !byId[c.id]) byId[c.id] = n;
  });
  // Map every spelling of a local class (ex:A, <https://e/A>) to its node.
  const ns = knownPrefixes();
  const byIri = {};
  for (const n of nodes) if (n.id && !(resolveIri(n.id, ns) in byIri)) byIri[resolveIri(n.id, ns)] = n.id;
  const canon = (v) => (v && byIri[resolveIri(v, ns)]) || v;
  const propIds = new Set([...P.object_properties, ...P.data_properties].map((p) => p.id));
  const dpIds = new Set(P.data_properties.map((p) => p.id));
  const addExt = (raw) => {
    const id = canon(raw);
    if (!id || byId[id] || propIds.has(id) || isDatatype(id)) return;
    const n = { key: id, id, kind: "ext" };
    nodes.push(n); byId[id] = n;
    byIri[resolveIri(id, ns)] = id;  // later spellings of this term join its node
  };
  for (const c of P.classes) { c.parent.forEach(addExt); c.equivalentTo.forEach(addExt); }
  for (const r of P.restrictions) if (!dpIds.has(r.property)) addExt(restrictionTarget(r));
  for (const p of P.object_properties) { p.domain.forEach(addExt); p.range.forEach(addExt); }
  for (const p of P.data_properties) p.domain.forEach(addExt);
  P.object_properties.forEach((p, index) => {
    if (needsHub(p)) nodes.push({ key: hubKey(p, index), id: p.id, kind: "hub", index });
  });
  nodeIndex = Object.fromEntries(nodes.map((n) => [n.key, n]));
  return { nodes, byId, dpIds, canon };
}

function buildEdges(byId, dpIds, canon = (v) => v) {
  const edges = [];
  const seenEq = new Set();
  P.classes.forEach((c, index) => {
    const from = c.id && byId[canon(c.id)];
    if (!from) return;
    for (const parent of c.parent) {
      if (byId[canon(parent)]) edges.push({ type: "sub", from: from.key, to: byId[canon(parent)].key, sel: { kind: "sub", index, parent } });
    }
    for (const other of c.equivalentTo) {
      const pair = [c.id, other].sort().join("|");
      if (!byId[canon(other)] || other === c.id || seenEq.has(pair)) continue;
      seenEq.add(pair);
      edges.push({ type: "eq", from: from.key, to: byId[canon(other)].key, label: "≡", sel: { kind: "eq", index, other } });
    }
  });
  P.restrictions.forEach((r, ri) => {
    const from = byId[canon(r.class_id)];
    const con = CONSTRAINT[r.constraint];
    if (!from || !con || dpIds.has(r.property)) return;
    const target = restrictionTarget(r);
    if (!target || !byId[canon(target)]) return;
    const prop = localName(r.property) || "?";
    const label = con.kind === "number" ? `${con.sym}${r.value} ${prop}` : `${con.sym} ${prop}`;
    edges.push({ type: "rs", from: from.key, to: byId[canon(target)].key, label, sel: { kind: "rs", r: ri } });
  });
  P.object_properties.forEach((p, index) => {
    const s = { kind: "op", index };
    if (!needsHub(p)) {
      const d = byId[canon(p.domain[0])], r = byId[canon(p.range[0])];
      if (d && r) edges.push({ type: "op", from: d.key, to: r.key, label: localName(p.id) || "(no id)", chars: p.characteristics, sel: s });
      return;
    }
    const hub = hubKey(p, index);
    for (const d of p.domain) if (byId[canon(d)]) edges.push({ type: "op-in", from: byId[canon(d)].key, to: hub, sel: s });
    for (const r of p.range) if (byId[canon(r)]) edges.push({ type: "op", from: hub, to: byId[canon(r)].key, sel: s });
  });
  return edges;
}

function edgeSelected(e) {
  if (!sel) return false;
  if (e.type === "op" || e.type === "op-in") return sel.kind === "op" && sel.index === e.sel.index;
  if (e.type === "sub") return sel.kind === "sub" && sel.index === e.sel.index && sel.parent === e.sel.parent;
  if (e.type === "eq") return sel.kind === "eq" && sel.index === e.sel.index && sel.other === e.sel.other;
  return sel.kind === "rs" && sel.r === e.sel.r;
}

function isClassSelected(index) {
  if (!sel) return false;
  if (sel.kind === "class") return sel.index === index;
  if (sel.kind === "rs") return restrictionClassIndex(sel.r) === index;
  return false;
}

function nodeSelected(n) {
  if (!sel) return false;
  if (n.kind === "ext") return sel.kind === "ext" && sel.id === n.id;
  if (n.kind === "hub") return sel.kind === "op" && sel.index === n.index;
  return isClassSelected(n.index);
}

// ---------------------------------------------------------------- layout

function pos(key) { return P.layout.nodes[key]; }
function sizeOf(key) { return nodeSizes[key] || { w: NODE_W, h: 60 }; }

function autoLayout(nodes, only) {
  // Layered layout along subClassOf: parents above children. Property hubs are
  // re-placed afterwards by ensurePositions().
  nodes = nodes.filter((n) => n.kind !== "hub");
  if (!only) for (const k of Object.keys(P.layout.nodes)) if (k.startsWith("prop:")) delete P.layout.nodes[k];
  const { byId } = buildNodes();
  const parents = {};
  for (const n of nodes) parents[n.key] = [];
  P.classes.forEach((c) => {
    const k = byId[c.id] && byId[c.id].key;
    if (k) parents[k] = c.parent.map((p) => byId[p] && byId[p].key).filter(Boolean);
  });
  const depth = {};
  const visiting = new Set();
  const d = (k) => {
    if (depth[k] != null) return depth[k];
    if (visiting.has(k)) return 0;
    visiting.add(k);
    const ps = parents[k] || [];
    depth[k] = ps.length ? 1 + Math.max(...ps.map(d)) : 0;
    visiting.delete(k);
    return depth[k];
  };
  nodes.forEach((n) => d(n.key));
  const rows = [];
  for (const n of nodes) (rows[depth[n.key]] = rows[depth[n.key]] || []).push(n.key);
  const x = {};
  rows.forEach((row, r) => {
    if (r > 0) {
      const bary = (k) => { const ps = parents[k].filter((p) => x[p] != null); return ps.length ? ps.reduce((a, p) => a + x[p], 0) / ps.length : Infinity; };
      row.sort((a, b) => bary(a) - bary(b));
    }
    row.forEach((k, i) => { x[k] = i; });
  });
  // Wide layers wrap onto several lines so big flat hierarchies stay readable.
  const perLine = Math.max(6, Math.ceil(Math.sqrt(nodes.length) * 1.4));
  const lines = [];
  for (const row of rows) {
    if (!row) continue;
    for (let i = 0; i < row.length; i += perLine) lines.push({ keys: row.slice(i, i + perLine), first: i === 0 });
  }
  const widest = Math.max(1, ...lines.map((l) => l.keys.length));
  let y = 0;
  lines.forEach((line, li) => {
    if (li > 0) y += line.first ? 200 : 140;
    const offset = (widest - line.keys.length) / 2;
    line.keys.forEach((k, i) => {
      if (only && !only.has(k)) return;
      P.layout.nodes[k] = { x: (i + offset) * 250, y };
    });
  });
}

function ensurePositions(nodes, byId) {
  const terms = nodes.filter((n) => n.kind !== "hub");
  const missing = terms.filter((n) => !pos(n.key));
  if (missing.length) {
    const placed = terms.filter((n) => pos(n.key));
    if (!placed.length) autoLayout(terms);
    else {
      const maxY = Math.max(...placed.map((n) => pos(n.key).y + sizeOf(n.key).h));
      const minX = Math.min(...placed.map((n) => pos(n.key).x));
      missing.forEach((n, i) => { P.layout.nodes[n.key] = { x: minX + (i % 5) * 250, y: maxY + 120 + Math.floor(i / 5) * 160 }; });
    }
  }
  // A hub sits between the classes its property connects.
  for (const n of nodes) {
    if (n.kind !== "hub" || pos(n.key)) continue;
    const p = P.object_properties[n.index];
    const ends = [...p.domain, ...p.range].map((id) => byId[id]).filter(Boolean).map((e) => boxOf(e.key));
    if (!ends.length) { P.layout.nodes[n.key] = freeSpotNear(viewCenterWorld()); continue; }
    let cx = ends.reduce((a, b) => a + b.cx, 0) / ends.length, cy = ends.reduce((a, b) => a + b.cy, 0) / ends.length;
    if (ends.length === 1) cx += 260;
    // Step away from the centroid until the hub does not cover a class.
    const boxes = terms.filter((t) => pos(t.key)).map((t) => boxOf(t.key));
    const hits = (x, y) => boxes.some((b) => x + 120 > b.x - 12 && x < b.x + b.w + 12 && y + 28 > b.y - 12 && y < b.y + b.h + 12);
    let at = { x: cx - 60, y: cy - 14 };
    for (let i = 1; i < 12 && hits(at.x, at.y); i++) at = { x: cx - 60, y: cy - 14 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 70 };
    P.layout.nodes[n.key] = at;
  }
}

function viewCenterWorld() {
  const r = canvas.getBoundingClientRect();
  return toWorld(r.left + r.width / 2, r.top + r.height / 2);
}
function toWorld(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const v = P.layout.viewport;
  return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
}
function freeSpotNear(pt) {
  let { x, y } = pt;
  const taken = (x0, y0) => Object.values(P.layout.nodes).some((p) => Math.abs(p.x - x0) < 200 && Math.abs(p.y - y0) < 90);
  for (let i = 0; i < 40 && taken(x, y); i++) { x += 30; y += 30; }
  return { x, y };
}

// ---------------------------------------------------------------- rendering

/** Ask the server for the imported ontologies' terms when the imports or prefixes change. */
function maybeFetchImports(open) {
  const m = P.metadata;
  // Imports of open projects are asked as bare IRIs, so the server writes CURIEs with this project's prefixes.
  const own = new Set(m.importsOnto.map(importIri));
  const extra = [...new Set(open.extraImports.map(importIri))].filter((iri) => !own.has(iri));
  const key = JSON.stringify([m.prefixes, m.importsOnto, extra]);
  if (key === imports.key) return;
  clearTimeout(importsTimer);
  const gen = ++importsGen;  // a request still running for the old imports is ignored
  if (location.protocol === "file:") { imports = { key, status: "offline", entries: [], terms: new Map(), message: "" }; return; }
  if (!m.importsOnto.length) { imports = { key, status: "ok", entries: [], terms: new Map(), message: "" }; return; }
  // Old terms would hide or cause warnings for the new imports, so drop them now.
  imports = { key, status: "loading", entries: [], terms: new Map(), message: "" };
  importsTimer = setTimeout(async () => {
    // The answer belongs to this project, even if another tab is active when it arrives.
    const doc = docs[active], id = docId, metadata = { ...P.metadata, importsOnto: [...m.importsOnto, ...extra] };
    let next;
    try {
      const res = await fetch("api/imports", {
        method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS }, body: JSON.stringify({ metadata }),
      });
      let data = {};
      try { data = await res.json(); } catch { /* not JSON */ }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      next = { key, status: "ok", entries: data.imports, terms: new Map(), message: "" };
    } catch (e) {
      next = { key, status: "error", entries: [], terms: new Map(), message: e.message };
    }
    if (doc === docs[active] && docId === id) {
      if (gen !== importsGen) return;  // the imports changed while this request ran
      imports = next;
      render();
    } else if (docs.includes(doc) && doc.docId === id && gen === doc.importsGen) {
      doc.imports = next;
    }
  }, 300);
}

/** The imported term a reference points to, if any. */
function importedTerm(v) { return v ? importsView.terms.get(resolveIri(v)) : undefined; }

/** The IRI of a current or legacy importsOnto entry. */
function importIri(entry) { const i = entry.indexOf("="); return i > 0 && !isAbsoluteIri(entry) ? entry.slice(i + 1).trim() : entry.trim(); }

/** Imports of the active project answered by other open projects (gui/open-imports.js). */
function openImports() {
  if (!window.OpenImports || docs.length < 2 || !P.metadata.importsOnto.length) return { entries: [], extraImports: [] };
  const self = { docId, project: P, fileName };
  const others = docs.map((d, i) => (i === active ? self : { docId: d.docId, project: d.P, fileName: d.fileName }));
  return window.OpenImports.resolveOpenImports(self, others, { builtins: BUILTIN_PREFIXES });
}

/** Open projects first, then the server's entries for every other IRI. */
function mergeImports(open) {
  const local = new Set(open.entries.map((e) => e.iri));
  const entries = [...open.entries, ...imports.entries.filter((e) => !local.has(e.iri))];
  const terms = new Map();
  const ns = knownPrefixes();
  for (const entry of entries) {
    for (const t of entry.terms) {
      const iri = resolveIri(t.id, ns);
      if (!terms.has(iri)) terms.set(iri, { ...t, from: entry.prefix || entry.iri, source: entry.source });
    }
  }
  return { status: imports.status, message: imports.message, entries, terms };
}

function render(opts = {}) {
  const open = openImports();
  maybeFetchImports(open);
  importsView = mergeImports(open);
  problems = lint();
  const { nodes, byId, dpIds, canon } = buildNodes();
  ensurePositions(nodes, byId);
  const edges = buildEdges(byId, dpIds, canon);
  const vis = computeVisibility(nodes, edges);
  visibleKeys = vis.keep;
  renderNodes(nodes.filter((n) => vis.keep.has(n.key)), vis);
  renderEdges(vis.edges);
  renderLegend();
  renderViewbar(vis, nodes);
  renderMetrics();
  applyViewport();
  renderSidebar(nodes);
  renderShapesView();
  renderStatus();
  renderSaveStatus();
  renderDatalists();
  $("hint").hidden = nodes.length > 0;
  if (opts.keepInspector) syncVersionIriPreview();
  else renderInspector();
}

/**
 * Which nodes and lines are shown: edge-type filters, hidden external terms,
 * collapsed sub-class trees, then the focus neighbourhood.
 */
function computeVisibility(nodes, edges) {
  const view = P.layout.view;
  const hiddenTypes = new Set(view.hiddenEdges);
  const keep = new Set(nodes.map((n) => n.key));
  for (const n of nodes) {
    if (n.kind === "ext" && view.hideExternal) keep.delete(n.key);
    if (n.kind === "hub" && hiddenTypes.has("op")) keep.delete(n.key);
  }
  // Sub-class children per node, and everything below each collapsed node.
  const children = {};
  for (const e of edges) if (e.type === "sub") (children[e.to] = children[e.to] || []).push(e.from);
  const below = {};
  for (const root of view.collapsed) {
    if (!nodeIndex[root]) continue;
    const seen = new Set();
    const stack = [...(children[root] || [])];
    while (stack.length) {
      const k = stack.pop();
      if (seen.has(k) || k === root) continue;
      seen.add(k);
      stack.push(...(children[k] || []));
    }
    below[root] = seen.size;
    seen.forEach((k) => keep.delete(k));
  }
  let shown = edges.filter((e) => !hiddenTypes.has(EDGE_GROUP[e.type]) && keep.has(e.from) && keep.has(e.to));
  let hiddenByFocus = 0;
  if (focus && keep.has(focus.key)) {
    // Breadth-first over visible lines; passing through a property hub is free.
    const adj = {};
    for (const e of shown) { (adj[e.from] = adj[e.from] || []).push(e.to); (adj[e.to] = adj[e.to] || []).push(e.from); }
    const dist = { [focus.key]: 0 };
    const queue = [focus.key];
    while (queue.length) {
      const k = queue.shift();
      for (const n of adj[k] || []) {
        const d = dist[k] + (nodeIndex[n].kind === "hub" ? 0 : 1);
        if (d > focus.hops || (dist[n] != null && dist[n] <= d)) continue;
        dist[n] = d;
        nodeIndex[n].kind === "hub" ? queue.unshift(n) : queue.push(n);
      }
    }
    for (const k of [...keep]) if (dist[k] == null) { keep.delete(k); hiddenByFocus++; }
    shown = shown.filter((e) => keep.has(e.from) && keep.has(e.to));
  } else if (focus) {
    focus = null;
  }
  // A property hub without any visible line is noise.
  const touched = new Set(shown.flatMap((e) => [e.from, e.to]));
  for (const n of nodes) if (n.kind === "hub" && !touched.has(n.key)) keep.delete(n.key);
  return { keep, edges: shown, children, below, hiddenByFocus };
}

/** Counts in the spirit of Protégé's "Ontology metrics", computed from the project. */
function ontologyMetrics() {
  const terms = TERM_SHEETS.reduce((n, sh) => n + P[sh].length, 0);
  const sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0);
  const props = [...P.object_properties, ...P.data_properties];
  const axiomsFor = (list, mode) => (list.length > 1 && mode === "union" ? 1 : list.length);
  const classAxioms = {
    "SubClassOf (named)": sum(P.classes, (c) => c.parent.length),
    "SubClassOf (restriction)": P.restrictions.filter((r) => !restrictionBlank(r)).length,
    EquivalentClasses: sum(P.classes, (c) => c.equivalentTo.length),
    DisjointClasses: sum(P.classes, (c) => c.disjointWith.length),
  };
  const propertyAxioms = {
    SubPropertyOf: sum([...props, ...P.annotation_properties], (p) => p.parent.length),
    "Domain / range": sum(P.object_properties, (p) => axiomsFor(p.domain, p.domain_mode) + axiomsFor(p.range, p.range_mode))
      + sum(P.data_properties, (p) => axiomsFor(p.domain, p.domain_mode) + axiomsFor(unionParts(p.range_datatype), p.range_mode)),
    InverseOf: sum(P.object_properties, (p) => (p.inverseOf ? 1 : 0)),
    Characteristics: sum(props, (p) => p.characteristics.length),
    "Equivalent / disjoint": sum(props, (p) => p.equivalentTo.length + p.disjointWith.length),
    "Property chains": sum(P.object_properties, (p) => p.chains.length),
  };
  const annotationAssertions = sum(TERM_SHEETS.flatMap((sh) => P[sh]), (t) =>
    Object.entries(t).reduce((n, [k, v]) => n + (ANN_COL_RE.test(k) ? [].concat(v).filter(Boolean).length : 0), 0)
    + t.seeAlso.length + t.annotations.length + (isDeprecated(t) ? 1 : 0));
  const logical = Object.values(classAxioms).reduce((a, b) => a + b, 0) + Object.values(propertyAxioms).reduce((a, b) => a + b, 0);
  // Class hierarchy: depth along local parents, top-level classes.
  const ids = new Set(P.classes.map((c) => c.id).filter(Boolean));
  const parents = Object.fromEntries(P.classes.filter((c) => c.id).map((c) => [c.id, c.parent.filter((x) => ids.has(x) && x !== c.id)]));
  const depth = {};
  const d = (id, seen = new Set()) => {
    if (depth[id] != null) return depth[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    const ps = parents[id] || [];
    return (depth[id] = ps.length ? 1 + Math.max(...ps.map((x) => d(x, seen))) : 0);
  };
  const depths = [...ids].map((id) => d(id));
  const has = (t, name) => Object.entries(t).some(([k, v]) => (k === name || k.startsWith(name + "_")) && [].concat(v).some(Boolean));
  const pct = (n) => (P.classes.length ? `${Math.round((100 * n) / P.classes.length)}%` : "–");
  return {
    counts: { Classes: P.classes.length, "Object properties": P.object_properties.length, "Data properties": P.data_properties.length, "Annotation properties": P.annotation_properties.length, Datatypes: P.datatypes.length },
    totals: { Axioms: terms + logical + annotationAssertions, "Logical axioms": logical, Declarations: terms, "Annotation assertions": annotationAssertions },
    classAxioms, propertyAxioms,
    hierarchy: {
      "Max depth": depths.length ? Math.max(...depths) : 0,
      "Top-level classes": [...ids].filter((id) => !parents[id].length).length,
      "Classes with a label": pct(P.classes.filter((c) => has(c, "label")).length),
      "Classes with a definition": pct(P.classes.filter((c) => has(c, "definition")).length),
      "Deprecated terms": TERM_SHEETS.reduce((n, sh) => n + P[sh].filter(isDeprecated).length, 0),
    },
  };
}

function renderMetrics() {
  const box = $("metrics");
  let open = false;
  try { open = localStorage.getItem("ontology-canvas:metrics") === "open"; } catch { /* storage unavailable */ }
  const toggle = () => {
    try { localStorage.setItem("ontology-canvas:metrics", open ? "closed" : "open"); } catch { /* ignore */ }
    renderMetrics();
  };
  const m = ontologyMetrics();
  const head = h("button", { type: "button", class: "metrics-head", "aria-expanded": String(open), onclick: toggle },
    h("span", { class: "section-title", text: "Metrics" }),
    h("span", { class: "metrics-sum", text: `${m.counts.Classes} classes · ${m.totals["Logical axioms"]} logical axioms` }),
    h("span", { class: "chev", "aria-hidden": "true", text: open ? "▾" : "▸" }));
  const group = (title, obj) => h("div", { class: "metrics-group" }, h("div", { class: "metrics-title", text: title }),
    Object.entries(obj).map(([k, v]) => h("div", { class: "metrics-row" }, h("span", { text: k }), h("span", { class: "num", text: String(v) }))));
  box.replaceChildren(head, ...(open ? [
    group("Entities", m.counts), group("Axioms", m.totals), group("Class axioms", m.classAxioms),
    group("Property axioms", m.propertyAxioms), group("Hierarchy & documentation", m.hierarchy),
  ] : []));
  box.classList.toggle("open", open);
}

function setView(fn) { fn(P.layout.view); setDirty(true); render(); }

function renderLegend() {
  const hidden = new Set(P.layout.view.hiddenEdges);
  const items = [
    ["sub", "subClassOf", '<path d="M0 4h15" class="lg-sub"/><path d="M14 0.5l7 3.5-7 3.5z" class="mk-sub"/>'],
    ["eq", "equivalent", '<path d="M0 2.5h21M0 5.5h21" class="lg-eq"/>'],
    ["op", "object property", '<path d="M0 4h15" class="lg-op"/><path d="M14 0l7 4-7 4z" class="mk-op"/>'],
    ["rs", "restriction", '<path d="M0 4h15" class="lg-rs"/><path d="M14 0l7 4-7 4z" class="mk-rs"/>'],
  ];
  const btn = (label, icon, on, onclick, title) => {
    const b = h("button", { type: "button", class: `legend-item${on ? "" : " off"}`, "aria-pressed": String(on), title, onclick });
    if (icon) b.innerHTML = `<svg width="22" height="8" aria-hidden="true">${icon}</svg>`;
    b.append(label);
    return b;
  };
  $("legend").replaceChildren(
    ...items.map(([t, label, icon]) => btn(label, icon, !hidden.has(t),
      () => setView((v) => { v.hiddenEdges = hidden.has(t) ? v.hiddenEdges.filter((x) => x !== t) : [...v.hiddenEdges, t]; }),
      `${hidden.has(t) ? "Show" : "Hide"} ${label} lines`)),
    btn("external", '<rect x="1" y="0.5" width="20" height="7" rx="2" class="lg-ext"/>', !P.layout.view.hideExternal,
      () => setView((v) => { v.hideExternal = !v.hideExternal; }), `${P.layout.view.hideExternal ? "Show" : "Hide"} external terms`));
}

function renderViewbar(vis, nodes) {
  const view = P.layout.view;
  const bar = $("viewbar");
  const filters = view.hiddenEdges.length + (view.hideExternal ? 1 : 0) + view.collapsed.filter((k) => nodeIndex[k]).length;
  if (!focus && !filters) { bar.hidden = true; return; }
  const shown = nodes.filter((n) => n.kind !== "hub" && vis.keep.has(n.key)).length;
  const total = nodes.filter((n) => n.kind !== "hub").length;
  bar.replaceChildren(...[
    focus ? h("span", {}, "Focus on ", h("b", { class: "mono", text: nodeIndex[focus.key] ? nodeIndex[focus.key].id || focus.key : focus.key })) : null,
    focus ? h("span", { class: "hops", role: "group", "aria-label": "Neighbourhood size" }, [1, 2, 3].map((n) =>
      h("button", { type: "button", class: focus.hops === n ? "on" : "", "aria-pressed": String(focus.hops === n), text: `${n} hop${n > 1 ? "s" : ""}`,
        onclick: () => { focus.hops = n; render(); fit(); } }))) : null,
    h("span", { class: "muted", text: `${shown} of ${total} terms shown` }),
    focus ? h("button", { type: "button", class: "link-btn", text: "Exit focus", onclick: () => { focus = null; render(); } }) : null,
    filters ? h("button", { type: "button", class: "link-btn", text: "Show all", onclick: () => { focus = null; setView((v) => Object.assign(v, emptyView())); } }) : null,
  ].filter(Boolean));
  bar.hidden = false;
}

/** Key of the canvas node that stands for the current selection. */
function selectionKey() {
  if (!sel) return null;
  if (sel.kind === "ext") return sel.id;
  const ci = sel.kind === "rs" ? restrictionClassIndex(sel.r) : ["class", "sub", "eq"].includes(sel.kind) ? sel.index : -1;
  if (ci >= 0 && P.classes[ci]) return P.classes[ci].id || `__row${ci}`;
  if (sel.kind === "op") {
    const p = P.object_properties[sel.index];
    return needsHub(p) ? hubKey(p, sel.index) : p.domain.find((d) => nodeIndex[d]) || null;
  }
  if (sel.kind === "dp") return P.data_properties[sel.index].domain.find((d) => nodeIndex[d]) || null;
  return null;
}

function toggleFocus() {
  const key = selectionKey();
  if (focus && (!key || focus.key === key)) { focus = null; render(); return; }
  if (!key || !nodeIndex[key]) { toast("Select a class (or a property with a domain) to focus on it."); return; }
  focus = { key, hops: focus ? focus.hops : 1 };
  render();
  fit();
}

/** Re-render everything except the inspector (used while typing in it). */
function softRender() { render({ keepInspector: true }); }

function applyViewport() {
  const v = P.layout.viewport;
  world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
  $("zoom-label").textContent = `${Math.round(v.zoom * 100)}%`;
}

function problemKeys() {
  const s = new Set();
  for (const p of problems) {
    if (p.sev !== "error" || !p.sel) continue;
    if (p.sel.kind === "rs") s.add(`class:${restrictionClassIndex(p.sel.r)}`);
    else if (p.sel.index != null) s.add(`${p.sel.kind}:${p.sel.index}`);
  }
  return s;
}

/** The single class a restriction points to on the canvas; a union stays a row in its class. */
function restrictionTarget(r) {
  const con = CONSTRAINT[r.constraint];
  const target = !con ? "" : con.kind === "class" ? r.value : con.kind === "number" ? r.onClass : "";
  return unionParts(target).length > 1 ? "" : target;
}

/** True when a restriction is shown as a line on the canvas rather than a row in its class. */
function restrictionIsEdge(r) {
  if (isDataProp(r.property)) return false;
  const target = restrictionTarget(r);
  return !!(target && nodeIndex[target] && nodeIndex[r.class_id]);
}

function hubContent(n) {
  const p = P.object_properties[n.index];
  const badges = p.characteristics.filter((c) => CHAR[c]).map((c) => h("span", { class: "badge", text: CHAR[c].badge }));
  const mode = (list, m, side) => (list.length > 1 ? h("span", { class: "hub-mode", title: `${side}: ${m === "union" ? "union (any of)" : "intersection (all of)"}`, text: `${side} ${m === "union" ? "∪" : "∩"}` }) : null);
  return [h("span", { class: "hub-name", text: localName(p.id) || "(no id)" }), badges, mode(p.domain, p.domain_mode, "dom"), mode(p.range, p.range_mode, "rng")];
}

/** Node rows for the data properties whose domain includes the class `id`. */
function dataPropertyRows(id) {
  const rows = [];
  P.data_properties.forEach((dp, index) => {
    if (!dp.domain.some((d) => sameRef(d, id))) return;
    const on = sel && sel.kind === "dp" && sel.index === index;
    rows.push(h("div", { class: `node-row${on ? " selected" : ""}`, "data-select": `dp:${index}`, title: dp.id },
      h("span", { class: "ln", text: localName(dp.id) + (dp.characteristics.length ? " ·F" : "") }),
      h("span", { class: "rt", text: unionLabel(dp.range_datatype) })));
  });
  return rows;
}

function renderNodes(nodes, vis) {
  const bad = problemKeys();
  nodesEl.replaceChildren();
  for (const n of nodes) {
    const p = pos(n.key);
    const kindClass = n.kind === "ext" ? " external" : n.kind === "hub" ? " hub" : "";
    const el = h("div", {
      class: `node${kindClass}${nodeSelected(n) ? " selected" : ""}${n.kind === "class" && bad.has(`class:${n.index}`) ? " has-error" : ""}`,
      "data-node": n.key, style: `left:${p.x}px;top:${p.y}px`,
      title: n.kind === "hub" ? `${n.id} — drag to move, click to edit` : null,
    });
    if (n.kind === "hub") {
      el.append(...hubContent(n).flat().filter(Boolean));
      nodesEl.append(el);
      continue;
    }
    if (n.kind === "ext") {
      const it = importedTerm(n.id);
      if (it) el.classList.add("imported");
      el.append(h("div", { class: "node-head" },
        h("div", { class: "node-title", text: (it && it.label) || localName(n.id) }),
        h("div", { class: "node-id", text: `${n.id} · ${it ? `imported from ${it.from}` : "external"}` })));
      if (!it || it.kind === "class") {
        el.append(...dataPropertyRows(n.id));
        el.append(h("button", { type: "button", class: "node-add", "data-add-dp": n.id, text: "+ data property" }));
      }
    } else {
      const c = P.classes[n.index];
      el.append(h("div", { class: "node-head" },
        h("div", { class: `node-title${isDeprecated(c) ? " deprecated" : ""}`, text: displayLabel(c) || "(no id)", title: isDeprecated(c) ? "deprecated" : null }),
        h("div", { class: "node-id", text: c.id || "missing id" })));
      el.append(...dataPropertyRows(c.id));
      // Restrictions not drawn as lines (values, data properties, unqualified cardinalities).
      for (const { r, i } of restrictionsOf(c.id)) {
        if (restrictionBlank(r) || restrictionIsEdge(r)) continue;
        const con = CONSTRAINT[r.constraint];
        const qual = unionLabel(r.onClass || r.onDataRange);
        const v = restrictionValues(r).length > 1 ? unionLabel(r.value) : r.value.length > 14 ? localName(r.value) : r.value;
        const on = sel && sel.kind === "rs" && sel.r === i;
        el.append(h("div", { class: `node-row rs${on ? " selected" : ""}`, "data-select": `rs:${i}`, title: `${r.property} ${r.constraint} ${r.value}${qual ? " " + qual : ""}` },
          h("span", { class: "ln", text: localName(r.property) || "?" }),
          h("span", { class: "rt", text: `${con ? con.sym : "?"}${con && con.kind === "number" ? "" : " "}${v}${qual ? " " + (qual.includes(" ∪ ") ? qual : localName(qual)) : ""}` })));
      }
      el.append(h("button", { type: "button", class: "node-add", "data-add-dp": c.id, text: "+ data property" }));
    }
    const kids = vis && vis.children[n.key] ? vis.children[n.key].length : 0;
    if (kids) {
      const collapsed = P.layout.view.collapsed.includes(n.key);
      el.append(h("button", { type: "button", class: `collapse${collapsed ? " on" : ""}`, "data-collapse": n.key,
        title: collapsed ? `Show the ${vis.below[n.key]} sub-classes below` : `Hide the sub-classes below (${kids} direct)`,
        text: collapsed ? `+${vis.below[n.key]}` : "−" }));
    }
    el.append(h("div", { class: "handle", "data-handle": n.key, title: "Drag onto a class to connect" }));
    nodesEl.append(el);
  }
  nodeSizes = {};
  for (const el of nodesEl.children) nodeSizes[el.dataset.node] = { w: el.offsetWidth, h: el.offsetHeight };
}

function boxOf(key) { const p = pos(key), s = sizeOf(key); return { x: p.x, y: p.y, w: s.w, h: s.h, cx: p.x + s.w / 2, cy: p.y + s.h / 2 }; }
function clipToBox(b, tx, ty) {
  const dx = tx - b.cx, dy = ty - b.cy;
  if (!dx && !dy) return { x: b.cx, y: b.cy };
  const t = Math.min(dx ? (b.w / 2 + 3) / Math.abs(dx) : Infinity, dy ? (b.h / 2 + 3) / Math.abs(dy) : Infinity);
  return { x: b.cx + dx * t, y: b.cy + dy * t };
}

function edgeGeometry(e, slot, slots) {
  const a = boxOf(e.from), b = boxOf(e.to);
  if (e.from === e.to) {
    const lift = 80 + slot * 40, spread = 34 + slot * 8;
    const x0 = a.cx - spread, x1 = a.cx + spread, y = a.y - 2;
    return { d: `M${x0} ${y} C ${x0 - 50} ${y - lift}, ${x1 + 50} ${y - lift}, ${x1} ${y}`, lx: a.cx, ly: y - lift * 0.75 };
  }
  // Parallel edges between the same pair bend apart from each other.
  const off = (slot - (slots - 1) / 2) * 34;
  const mx = (a.cx + b.cx) / 2, my = (a.cy + b.cy) / 2;
  let nx = -(b.cy - a.cy), ny = b.cx - a.cx;
  const len = Math.hypot(nx, ny) || 1;
  nx /= len; ny /= len;
  if (e.from > e.to) { nx = -nx; ny = -ny; }  // same normal for both directions
  const cx = mx + nx * off * 2, cy = my + ny * off * 2;
  const s = clipToBox(a, off ? cx : b.cx, off ? cy : b.cy);
  const t = clipToBox(b, off ? cx : a.cx, off ? cy : a.cy);
  if (!off) return { d: `M${s.x} ${s.y} L${t.x} ${t.y}`, lx: (s.x + t.x) / 2, ly: (s.y + t.y) / 2 };
  return { d: `M${s.x} ${s.y} Q${cx} ${cy} ${t.x} ${t.y}`, lx: 0.25 * s.x + 0.5 * cx + 0.25 * t.x, ly: 0.25 * s.y + 0.5 * cy + 0.25 * t.y };
}

let lastEdges = [];
function renderEdges(edges) {
  lastEdges = edges || lastEdges;
  edgeLayer.replaceChildren();
  labelsEl.replaceChildren();
  const groups = {};
  for (const e of lastEdges) {
    const g = e.from === e.to ? `self|${e.from}` : [e.from, e.to].sort().join("|");
    (groups[g] = groups[g] || []).push(e);
  }
  for (const group of Object.values(groups)) {
    group.forEach((e, slot) => {
      const g = edgeGeometry(e, slot, group.length);
      const on = edgeSelected(e);
      const selAttr = JSON.stringify(e.sel);
      if (on && (e.type === "op" || e.type === "op-in")) edgeLayer.append(svg("path", { d: g.d, class: "edge-halo" }));
      const marker = e.type === "sub" ? "url(#m-sub)" : e.type === "rs" ? "url(#m-rs)" : e.type === "op-in" || e.type === "eq" ? null : on ? "url(#m-op-sel)" : "url(#m-op)";
      edgeLayer.append(svg("path", { d: g.d, class: `edge ${e.type}${on ? " selected" : ""}`, "marker-end": marker }));
      if (e.type === "eq") edgeLayer.append(svg("path", { d: g.d, class: "eq-inner" }));  // double line
      edgeLayer.append(svg("path", { d: g.d, class: "edge-hit", "data-edge": selAttr }));
      if (e.label && e.type !== "sub") {
        const badges = (e.chars || []).filter((c) => CHAR[c]).map((c) => h("span", { class: "badge", text: CHAR[c].badge }));
        labelsEl.append(h("button", {
          type: "button", class: `edge-label ${e.type}${on ? " selected" : ""}`, "data-edge": selAttr,
          style: `left:${g.lx}px;top:${g.ly}px`, title: e.type === "op" ? P.object_properties[e.sel.index].id : e.type === "eq" ? "Equivalent classes" : "Restriction",
        }, e.label, badges));
      }
    });
  }
}

let dragTerm = null;   // sidebar drag: {sheet, index, shownParent}

function renderSidebar(nodes) {
  const q = $("search").value.trim().toLowerCase();
  const labels = (t) => Object.entries(t).filter(([k]) => /^(label|altLabel)(_|$)/.test(k)).flatMap(([, v]) => [].concat(v));
  const match = (t) => !q || [t.id, ...labels(t)].some((v) => v && String(v).toLowerCase().includes(q));
  const bad = problemKeys();
  const wrap = $("term-lists");
  wrap.replaceChildren();
  const section = (sheet, title, count, addLabel, onAdd) => h("div", { class: "list-head", "data-drop-root": sheet, title: "Drop here to make it a top-level term" },
    h("span", { class: "section-title", text: `${title} · ${count}` }),
    h("button", { type: "button", class: "add-btn", "aria-label": addLabel, title: addLabel, onclick: onAdd, text: "+" }));
  const item = (text, selected, onClick, opts = {}) => h("button", {
    type: "button", class: `term${selected ? " selected" : ""}${opts.ext ? " external" : ""}${opts.bad ? " has-problem" : ""}${opts.deprecated ? " deprecated" : ""}`,
    style: opts.indent ? `padding-left:${8 + opts.indent * 14}px` : null, onclick: onClick,
    title: opts.sheet ? `${text}\nDrag onto another item to change its parent (Alt+drag adds a parent)` : text,
    draggable: opts.sheet ? "true" : null, "data-sheet": opts.sheet, "data-index": opts.index, "data-shown-parent": opts.sheet ? opts.shownParent || "" : null,
  }, h("span", { class: "id", text }), opts.tag ? h("span", { class: "tag", text: opts.tag }) : null);

  // Each sheet as a tree along every term's first parent within the same sheet.
  const tree = (sheet, tagOf) => {
    const kind = SHEET_KIND[sheet];
    const rows = P[sheet];
    const ids = new Set(rows.map((t) => t.id).filter(Boolean));
    const byParent = {};
    rows.forEach((t, i) => {
      const p = t.parent.find((x) => ids.has(x) && x !== t.id);
      (byParent[p || ""] = byParent[p || ""] || []).push(i);
    });
    const isSel = (i) => (kind === "class" ? isClassSelected(i) : sel && sel.kind === kind && sel.index === i);
    const shown = new Set();
    const add = (i, depth, parent, cycle) => {
      const t = rows[i];
      if (match(t)) {
        wrap.append(item(t.id || "(no id)", isSel(i), () => select({ kind, index: i }, true), {
          indent: q ? 0 : depth, bad: cycle || bad.has(`${kind}:${i}`), tag: tagOf ? tagOf(t) : "", deprecated: isDeprecated(t),
          sheet, index: i, shownParent: parent,
        }));
      }
    };
    const walk = (key, depth) => {
      for (const i of byParent[key] || []) {
        if (shown.has(i)) continue;
        shown.add(i);
        add(i, depth, key, false);
        if (rows[i].id) walk(rows[i].id, depth + 1);
      }
    };
    walk("", 0);
    rows.forEach((t, i) => { if (!shown.has(i)) add(i, 0, t.parent.find((x) => ids.has(x)) || "", true); });  // parent cycles
  };

  // SHACL shapes: first in the shapes view, last on the canvas.
  const shapeMatch = (t) => !q || [t.id, t.path, ...Object.entries(t).filter(([k]) => SHAPE_TEXT_RE.test(k)).map(([, v]) => v)]
    .some((v) => v && String(v).toLowerCase().includes(q));
  const shapeLists = () => {
    const head = (title, count, label, onAdd) => h("div", { class: "list-head" }, h("span", { class: "section-title", text: `${title} · ${count}` }),
      h("button", { type: "button", class: "add-btn", "aria-label": label, title: label, onclick: onAdd, text: "+" }));
    wrap.append(head("Node shapes", P.node_shapes.length, "Add node shape", () => addNodeShape()));
    P.node_shapes.forEach((n, i) => {
      if (shapeMatch(n)) wrap.append(item(n.id || "(no id)", sel && sel.kind === "ns" && sel.index === i, () => select({ kind: "ns", index: i }, true),
        { bad: bad.has(`ns:${i}`), tag: String(shapeMembers(i).length), deprecated: /^true$/i.test(n.deactivated) }));
    });
    const shared = P.property_shapes.map((ps, i) => ({ ps, i })).filter(({ ps }) => ps.id || ownerIndex(ps) < 0);
    wrap.append(head("Shared shapes", shared.length, "Add shared property shape", () => addSharedShape()));
    for (const { ps, i } of shared) {
      const uses = shapeUsers(i).length + (ownerIndex(ps) >= 0 ? 1 : 0);
      if (shapeMatch(ps)) wrap.append(item(ps.id || `${ps.path || "(no path)"}`, sel && sel.kind === "ps" && sel.index === i, () => select({ kind: "ps", index: i }, true),
        { bad: bad.has(`ps:${i}`), tag: `${uses} use${uses === 1 ? "" : "s"}` }));
    }
  };
  if (mainView === "shapes") shapeLists();
  wrap.append(section("classes", "Classes", P.classes.length, "Add class", () => addClass()));
  tree("classes");
  for (const n of nodes) {
    if (n.kind === "ext" && match({ id: n.id })) wrap.append(item(n.id, sel && sel.kind === "ext" && sel.id === n.id, () => select({ kind: "ext", id: n.id }, true), { ext: true, tag: "external" }));
  }
  const badges = (t) => t.characteristics.filter((c) => CHAR[c]).map((c) => CHAR[c].badge).join(" ");
  wrap.append(section("object_properties", "Object properties", P.object_properties.length, "Add object property", () => addObjectProperty()));
  tree("object_properties", badges);
  wrap.append(section("data_properties", "Data properties", P.data_properties.length, "Add data property", () => addDataProperty()));
  tree("data_properties", badges);
  wrap.append(section("annotation_properties", "Annotation props", P.annotation_properties.length, "Add annotation property", () => addAnnotationProperty()));
  tree("annotation_properties");
  wrap.append(section("datatypes", "Datatypes", P.datatypes.length, "Add datatype", () => addDatatype()));
  P.datatypes.forEach((t, index) => {
    if (match(t)) wrap.append(item(t.id || "(no id)", sel && sel.kind === "datatype" && sel.index === index,
      () => select({ kind: "datatype", index }, true), { bad: bad.has(`datatype:${index}`), deprecated: isDeprecated(t) }));
  });
  if (mainView !== "shapes") shapeLists();
}

/** Ids below `id` in its sheet's hierarchy (all parents count). */
function descendantsOf(sheet, id) {
  const out = new Set();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    for (const t of P[sheet]) if (t.id && t.parent.includes(cur) && !out.has(t.id)) { out.add(t.id); stack.push(t.id); }
  }
  return out;
}

function sidebarDropTarget(ev) {
  if (!dragTerm) return null;
  const el = ev.target.closest("[data-sheet]");
  if (el && el.dataset.sheet === dragTerm.sheet && +el.dataset.index !== dragTerm.index) return { el, id: P[el.dataset.sheet][+el.dataset.index].id };
  const head = ev.target.closest("[data-drop-root]");
  if (head && head.dataset.dropRoot === dragTerm.sheet) return { el: head, root: true };
  return null;
}

/** Move the dragged term under `target` (replacing the parent it was shown under), or add a parent. */
function reparent(target, addParent) {
  const { sheet, index, shownParent } = dragTerm;
  const t = P[sheet][index];
  const what = sheet === "classes" ? "sub-class" : "sub-property";
  if (!t || !t.id) return;
  if (target.root) {
    if (!shownParent) return;
    mutate(() => { t.parent = t.parent.filter((x) => x !== shownParent); });
    toast(`${t.id} is no longer a ${what} of ${shownParent}.`);
    return;
  }
  const to = target.id;
  if (!to) return;
  if (to === t.id || descendantsOf(sheet, t.id).has(to)) { toast(`${t.id} cannot go under ${to}: that would make a cycle.`, true); return; }
  mutate(() => {
    if (addParent || !shownParent) { if (!t.parent.includes(to)) t.parent.push(to); }
    else t.parent = [...new Set(t.parent.map((x) => (x === shownParent ? to : x)))];
  });
  toast(`${t.id} is now a ${what} of ${to}${addParent && shownParent ? " (parent added)" : ""}.`);
}

function renderStatus() {
  const errors = problems.filter((p) => p.sev === "error").length;
  const warnings = problems.filter((p) => p.sev === "warning").length;
  const infos = problems.filter((p) => p.sev === "info").length;
  $("problems-dot").className = `dot${errors ? " error" : warnings ? " warn" : ""}`;
  $("problems-text").textContent = [
    errors || warnings
      ? [errors && `${errors} error${errors > 1 ? "s" : ""}`, warnings && `${warnings} warning${warnings > 1 ? "s" : ""}`].filter(Boolean).join(" · ")
      : "No problems",
    infos ? `${infos} info` : "",
    importNotes.length ? `${importNotes.length} import note${importNotes.length > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(" · ");
  $("counts").textContent = `${P.classes.length} classes · ${P.object_properties.length} object properties · ${P.data_properties.length} data properties · ${P.datatypes.length} datatypes`
    + (P.node_shapes.length || P.property_shapes.length ? ` · ${P.node_shapes.length} node shape${P.node_shapes.length === 1 ? "" : "s"} · ${P.property_shapes.length} property shape${P.property_shapes.length === 1 ? "" : "s"}` : "");
  const m = P.metadata;
  $("onto-title").textContent = m.title || "Untitled ontology";
  $("onto-sub").textContent = [m.defaultPrefix && `${m.defaultPrefix}:`, m.versionInfo && `v${m.versionInfo}`].filter(Boolean).join(" · ");
  if (!$("problems-panel").hidden) renderProblemsPanel();
}

const SEV_ORDER = { error: 0, warning: 1, info: 2 };

function renderProblemsPanel() {
  const panel = $("problems-panel");
  panel.replaceChildren(
    problems.length ? h("div", { class: "problem-list" }, [...problems].sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev]).map((p) =>
      h("button", { type: "button", class: "problem", onclick: () => { select(p.sel.kind === "meta" ? null : p.sel, true); } },
        h("span", { class: `sev ${p.sev}`, text: p.sev }), h("span", { text: p.msg }))))
      : h("div", { class: "empty", style: "padding:8px", text: "No problems found." }),
    importNotes.length ? h("div", { class: "problem-list import-notes" },
      h("div", { class: "section-title", style: "padding:8px 8px 4px", text: "Not imported from the source file" }),
      importNotes.map((n) => h("div", { class: "problem" }, h("span", { class: "sev info", text: "note" }), h("span", { class: "mono small", text: n }))),
      h("button", { type: "button", class: "link-btn", text: "Dismiss notes", onclick: () => { importNotes = []; $("problems-panel").hidden = true; renderStatus(); } }))
      : "");
}

function renderDatalists() {
  const fill = (id, values) => $(id).replaceChildren(...[...new Set(values)].filter(Boolean).map((v) => h("option", { value: v })));
  const { nodes } = buildNodes();
  const imported = (...kinds) => [...importsView.terms.values()].filter((t) => kinds.includes(t.kind)).map((t) => t.id);
  fill("dl-classes", [...P.classes.map((c) => c.id), ...nodes.filter((n) => n.kind === "ext").map((n) => n.id), ...imported("class"), "owl:Thing"]);
  fill("dl-ops", [...P.object_properties.map((p) => p.id), ...imported("op")]);
  fill("dl-dps", [...P.data_properties.map((p) => p.id), ...imported("dp")]);
  fill("dl-annprops", [...P.annotation_properties.map((p) => p.id), ...imported("ap"), ...COMMON_ANN_PROPS]);
  fill("dl-props", [...P.object_properties.map((p) => p.id), ...P.data_properties.map((p) => p.id), ...imported("op", "dp")]);
  fill("dl-datatypes", [...P.datatypes.map((t) => t.id), ...imported("datatype"), ...DATATYPES]);
  fill("dl-preds", [...P.object_properties.map((p) => p.id), ...P.data_properties.map((p) => p.id), ...P.annotation_properties.map((p) => p.id),
    ...imported("op", "dp", "ap"), "rdfs:label", "rdfs:comment", "skos:prefLabel", "rdf:type"]);
  fill("dl-nodeshapes", P.node_shapes.map((n) => n.id));
  fill("dl-propshapes", P.property_shapes.map((ps) => ps.id));
}

// ---------------------------------------------------------------- inspector

function renderInspector() {
  // Keep focus and caret on the same logical field across re-renders.
  const active = document.activeElement;
  const fkey = active && inspector.contains(active) ? active.dataset.f : null;
  const caret = fkey && "selectionStart" in active ? [active.selectionStart, active.selectionEnd] : null;
  const scroll = inspector.scrollTop;
  inspector.replaceChildren(...inspectorContent());
  inspector.scrollTop = scroll;
  if (fkey) {
    const el = inspector.querySelector(`[data-f="${CSS.escape(fkey)}"]`);
    if (el) { el.focus(); if (caret && el.setSelectionRange) try { el.setSelectionRange(...caret); } catch { /* not a text input */ } }
  }
}

function syncVersionIriPreview() {
  const input = inspector.querySelector('[data-f="m-version-iri"]');
  if (input && document.activeElement !== input && !P.metadata.versionIRI)
    input.value = derivedVersionIri(P.metadata);
}

function focusField(key, selectAll) {
  // Deferred so the triggering click/dblclick finishes its default action first.
  setTimeout(() => {
    const el = inspector.querySelector(`[data-f="${CSS.escape(key)}"]`);
    if (!el) return;
    el.focus();
    if (selectAll && el.select) el.select();
  });
}

function head(kind, title, cls = "") {
  return h("div", { class: "insp-head" }, h("div", { class: `insp-kind ${cls}`, text: kind }), h("div", { class: "insp-title", text: title }));
}

/** A text field bound to obj[key]; live updates while typing, one undo step per edit. */
function textField(label, obj, key, opts = {}) {
  const fid = opts.f || key;
  const id = `f-${fid}`;
  const Tag = opts.textarea ? "textarea" : "input";
  const input = h(Tag, {
    id, "data-f": fid, class: opts.mono ? "mono" : null, placeholder: opts.placeholder, list: opts.list,
    rows: opts.textarea ? 3 : null, spellcheck: opts.mono ? "false" : null, autocomplete: "off",
    value: opts.displayValue ?? obj[key] ?? "",
  });
  const err = h("div", { class: "err", hidden: true });
  input.addEventListener("focus", () => { fieldBefore = snapshot(); });
  if (opts.commit) {
    // Validated fields (ids) only apply on Enter / blur.
    input.addEventListener("change", () => {
      const v = input.value.trim();
      const problem = opts.commit(v);
      if (problem) { input.classList.add("invalid"); err.textContent = problem; err.hidden = false; return; }
      input.classList.remove("invalid"); err.hidden = true;
      afterChange(fieldBefore ?? snapshot(), { keepInspector: true });
      fieldBefore = snapshot();
      setTimeout(renderInspector);
    });
  } else {
    input.addEventListener("input", () => { obj[key] = input.value; setDirty(true); softRender(); });
    input.addEventListener("change", () => {
      obj[key] = input.value.trim();
      afterChange(fieldBefore ?? snapshot(), { keepInspector: true });
      fieldBefore = snapshot();
    });
  }
  input.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && Tag === "input") input.blur(); });
  return h("div", { class: "field" }, h("label", { for: id, text: label }), input, err, opts.help ? h("div", { class: "help", text: opts.help }) : null);
}

/** A list of CURIE chips with an input that adds values (Enter or pick from the list). */
function chipsField(label, obj, key, opts = {}) {
  const fid = opts.f || key;
  const input = h("input", { "data-f": fid, list: opts.list, placeholder: opts.placeholder || "add…", spellcheck: "false", autocomplete: "off", "aria-label": `Add ${label}` });
  const add = () => {
    const vals = opts.quoted ? splitQuoted(input.value) : toList(input.value);
    if (!vals.length) return;
    mutate(() => { obj[key] = [...obj[key], ...vals.filter((v) => !obj[key].includes(v))]; });
  };
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); add(); }
    else if (ev.key === "Backspace" && !input.value && obj[key].length) mutate(() => { obj[key] = obj[key].slice(0, -1); });
  });
  input.addEventListener("change", () => { if (input.value.trim()) add(); });
  const chips = obj[key].map((v, i) => h("span", { class: "chip" },
    h("span", { text: v, title: opts.onChip ? "Select" : v, onclick: opts.onChip ? () => opts.onChip(v) : null }),
    h("button", { type: "button", "aria-label": `Remove ${v}`, text: "×", onclick: () => mutate(() => { obj[key] = obj[key].filter((_, j) => j !== i); }) })));
  return h("div", { class: "field" }, h("span", { class: "flabel", text: label }),
    h("div", { class: "chips", onclick: (ev) => { if (ev.target.classList.contains("chips")) input.focus(); } }, chips, input),
    opts.help ? h("div", { class: "help", text: opts.help }) : null);
}

function idCommit(sheet, index) {
  return (v) => {
    const t = P[sheet][index];
    if (v === t.id) return "";
    if (!v) return "An id is required.";
    const e = refError(v);
    if (e) return e[0].toUpperCase() + e.slice(1) + ".";
    if (allTermIds().has(v)) return `${v} is already used.`;
    renameTerm(sheet, index, v);
    return "";
  };
}

/** Rename a term and update every reference to it, including its canvas position. */
function renameTerm(sheet, index, newId) {
  const old = P[sheet][index].id;
  P[sheet][index].id = newId;
  if (!old) return;
  const ns = knownPrefixes();
  const is = (v) => sameRef(v, old, ns);
  const swap = (list) => list.map((v) => (is(v) ? newId : v));
  for (const c of P.classes) { c.parent = swap(c.parent); c.equivalentTo = swap(c.equivalentTo); c.disjointWith = swap(c.disjointWith); }
  const swapUnion = (v) => (unionParts(v).length > 1 ? swap(unionParts(v)).join("; ") : is(v) ? newId : v);
  for (const r of P.restrictions) {
    for (const k of ["class_id", "property"]) if (is(r[k])) r[k] = newId;
    r.value = restrictionValues(r).length > 1 ? swapUnion(r.value) : is(r.value) ? newId : r.value;
    r.onClass = swapUnion(r.onClass); r.onDataRange = swapUnion(r.onDataRange);
  }
  for (const p of [...P.object_properties, ...P.data_properties]) {
    p.domain = swap(p.domain); p.parent = swap(p.parent);
    p.equivalentTo = swap(p.equivalentTo); p.disjointWith = swap(p.disjointWith);
    if (p.range) p.range = swap(p.range);
    if (p.range_datatype) p.range_datatype = swapUnion(p.range_datatype);
    if (is(p.inverseOf)) p.inverseOf = newId;
    if (p.chains) p.chains = p.chains.map((ch) => chainLinks(ch).map((l) => (is(l) ? newId : l)).join(" o "));
  }
  for (const ap of P.annotation_properties) ap.parent = swap(ap.parent);
  for (const t of [...P.node_shapes, ...P.property_shapes]) {
    for (const c of [...SHAPE_TARGETS, "class", "in"]) if (t[c]) t[c] = swap(t[c]);
    for (const c of ["path", "datatype", "hasValue"]) if (is(t[c])) t[c] = newId;
  }
  for (const t of annotatedRows()) {
    t.seeAlso = swap(t.seeAlso);
    t.annotations = t.annotations.map((e) => {
      const i = e.indexOf("=");
      if (i <= 0) return e;
      const prop = e.slice(0, i).trim(), value = e.slice(i + 1).trim();
      return `${is(prop) ? newId : prop}=${is(value) ? newId : value}`;
    });
  }
  const [from, to] = sheet === "object_properties" ? [`prop:${old}`, `prop:${newId}`] : [old, newId];
  if (sheet !== "data_properties" && P.layout.nodes[from] && !P.layout.nodes[to]) {
    P.layout.nodes[to] = P.layout.nodes[from];
    delete P.layout.nodes[from];
  }
}

function annotationFields(t, kind) {
  return [
    h("div", { class: "row2" }, textField("Label (en)", t, "label_en"), textField("Label (de)", t, "label_de")),
    textField("Definition (en)", t, "definition_en", { textarea: true }),
    textField("Definition (de)", t, "definition_de", { textarea: true }),
  ];
}

/** Rows that carry `seeAlso` and custom `annotations`: every term, and the ontology. */
function annotatedRows() { return [...TERM_SHEETS.flatMap((sheet) => P[sheet]), P.metadata]; }

/** Every annotation of a term except the four quick fields, as editable entries. */
function annotationEntries(t) {
  const out = [];
  for (const [k, v] of Object.entries(t)) {
    const m = k.match(ANN_COL_RE);
    if (!m || LANG_FIELDS.includes(k)) continue;
    for (const value of Array.isArray(v) ? v : [v]) if (value) out.push({ name: m[1], lang: m[2] || "", value });
  }
  for (const value of t.seeAlso) out.push({ name: "seeAlso", lang: "", value });
  for (const e of t.annotations) {
    const i = e.indexOf("=");
    const raw = i > 0 ? e.slice(i + 1).trim() : e;
    const tagged = raw.match(/^("(?:[^"\\]|\\.)*")@([A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*)$/);
    out.push({ name: "custom", prop: i > 0 ? e.slice(0, i).trim() : "",
      value: tagged ? tagged[1] : raw, lang: tagged ? tagged[2] : "" });
  }
  return out;
}

/** Write entries back into the term's columns (keeps the quick fields). */
function writeAnnotationEntries(t, entries) {
  for (const k of Object.keys(t)) if (ANN_COL_RE.test(k) && !LANG_FIELDS.includes(k)) delete t[k];
  t.seeAlso = [];
  t.annotations = [];
  for (const e of entries) {
    if (e.name === "seeAlso") { t.seeAlso.push(e.value); continue; }
    if (e.name === "custom") { t.annotations.push(`${e.prop || ""}=${e.value}${e.lang ? "@" + e.lang : ""}`); continue; }
    const col = e.lang ? `${e.name}_${e.lang}` : e.name;
    if (ANN_MULTI.has(e.name)) t[col] = [...(t[col] || []), e.value];
    else if (!t[col]) t[col] = e.value;
    else t[col] = [...[].concat(t[col]), e.value];  // a second single value: lint reports it
  }
}

// Annotation rows that have no value yet live here, not in the project.
const pendingAnnotations = new WeakMap();

/** The "More annotations" editor of a term, or of the ontology (`onto`: see-also and custom properties only). */
function moreAnnotationsSection(t, onto = false) {
  const names = onto ? ["seeAlso", "custom"] : [...ANN_NAMES, "seeAlso", "custom"];
  const entries = [...annotationEntries(t), ...(pendingAnnotations.get(t) || [])];
  const save = () => {
    pendingAnnotations.set(t, entries.filter((e) => !e.value));
    mutate(() => writeAnnotationEntries(t, entries.filter((e) => e.value)));
  };
  const rows = entries.map((e, i) => {
    const custom = e.name === "custom";
    const noLang = e.name === "seeAlso" || custom && !!e.value && !/^"(?:[^"\\]|\\.)*"$/.test(e.value);
    return h("div", { class: custom ? "ann custom" : "ann" },
      h("select", { "data-f": `ann-n-${i}`, "aria-label": "Annotation", value: e.name,
        onchange: (ev) => { e.name = ev.target.value; if (e.name === "seeAlso" || e.name === "custom") e.lang = ""; save(); } },
        names.map((n) => h("option", { value: n, text: n === "custom" ? "other property…" : n }))),
      custom ? h("input", { "data-f": `ann-p-${i}`, value: e.prop || "", list: "dl-annprops", placeholder: "property", "aria-label": "Annotation property", spellcheck: "false", autocomplete: "off",
        onchange: (ev) => { e.prop = ev.target.value.trim(); save(); } }) : null,
      h("input", { "data-f": `ann-l-${i}`, value: e.lang || "", placeholder: noLang ? "—" : "lang", disabled: noLang, "aria-label": "Language", spellcheck: "false", autocomplete: "off",
        class: e.lang && !LANG_RE.test(e.lang) ? "invalid" : null,
        onchange: (ev) => { e.lang = ev.target.value.trim(); save(); } }),
      h("button", { type: "button", class: "x", "aria-label": "Remove annotation", text: "×", onclick: () => { entries.splice(i, 1); save(); } }),
      h(e.name === "comment" || e.name === "definition" || e.name === "editorialNote" ? "textarea" : "input", {
        "data-f": `ann-v-${i}`, value: e.value, class: "ann-value", rows: 2, "aria-label": "Value", autocomplete: "off",
        placeholder: custom ? '"text", a number, or a CURIE' : e.name === "seeAlso" ? "CURIE or IRI" : "text",
        onchange: (ev) => {
          e.value = ev.target.value.trim();
          if (custom && e.value && !/^"(?:[^"\\]|\\.)*"$/.test(e.value)) e.lang = "";
          save();
        },
      }));
  });
  return h("div", { class: "section" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "More annotations" }),
      h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => {
        const fresh = onto ? { name: "custom", prop: "", lang: "", value: "" } : { name: "comment", lang: "en", value: "" };
        pendingAnnotations.set(t, [...(pendingAnnotations.get(t) || []), fresh]);
        renderInspector();
        focusField(`ann-${onto ? "p" : "v"}-${entries.length}`);
      } })),
    rows.length ? rows : h("div", { class: "empty", text: onto
      ? "See-also links and other annotations of the ontology, e.g. dcterms:issued, owl:priorVersion or a title in another language."
      : "Comments, alternative labels, other languages, see-also links, custom annotation properties." }),
    onto ? null : h("label", { class: "char" }, h("input", { type: "checkbox", "data-f": "deprecated", checked: isDeprecated(t),
      onchange: (ev) => mutate(() => { t.deprecated = ev.target.checked ? "true" : ""; }) }),
      h("span", {}, h("span", { class: "cname", text: "Deprecated" }), h("span", { class: "cdesc", text: "owl:deprecated true — kept for compatibility, not for new use" }))));
}

function chainsField(p) {
  const rows = p.chains.map((ch, i) => {
    const links = chainLinks(ch);
    return h("div", { class: "chain" },
      h("input", { "data-f": `chain-${i}`, value: ch, list: null, placeholder: "ex:locatedIn o ex:partOf", "aria-label": "Property chain", spellcheck: "false", autocomplete: "off",
        onchange: (ev) => mutate(() => { p.chains[i] = ev.target.value.trim().replace(/\s*[∘]\s*/g, " o "); }) }),
      h("button", { type: "button", class: "x", "aria-label": "Remove chain", text: "×", onclick: () => mutate(() => { p.chains.splice(i, 1); }) }),
      links.length >= 2 ? h("div", { class: "help chain-help", text: `${links.map(localName).join(" ∘ ")} ⊑ ${localName(p.id)}` }) : null);
  });
  return h("div", { class: "section" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Property chains" }),
      h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => { mutate(() => { p.chains.push(""); }); focusField(`chain-${p.chains.length - 1}`); } })),
    rows.length ? rows : h("div", { class: "empty", text: "e.g. locatedIn o partOf: located in a part ⇒ located in the whole." }));
}

function selectRef(id) {
  for (const sheet of TERM_SHEETS) {
    const i = findIndex(sheet, id);
    if (i >= 0) return select({ kind: SHEET_KIND[sheet], index: i }, true);
  }
  if (nodeIndex[id]) select({ kind: "ext", id }, true);
}

function inspectorContent() {
  if (!sel) return metadataInspector();
  if (sel.kind === "class") return classInspector(sel.index, null);
  if (sel.kind === "rs") {
    const ci = restrictionClassIndex(sel.r);
    return ci >= 0 ? classInspector(ci, sel.r) : orphanRestrictionInspector(sel.r);
  }
  if (sel.kind === "op") return opInspector(sel.index);
  if (sel.kind === "dp") return dpInspector(sel.index);
  if (sel.kind === "ap") return apInspector(sel.index);
  if (sel.kind === "datatype") return datatypeInspector(sel.index);
  if (sel.kind === "ext") return extInspector(sel.id);
  if (sel.kind === "sub") return subInspector(sel);
  if (sel.kind === "eq") return eqInspector(sel);
  if (sel.kind === "ns") return nsInspector(sel.index);
  if (sel.kind === "ps") return psInspector(sel.index);
  return metadataInspector();
}

function characteristicsField(t, allowed) {
  const has = new Set(t.characteristics);
  return h("div", { class: "section" },
    h("span", { class: "section-title", text: "Characteristics" }),
    CHARS.filter((c) => allowed.includes(c.v)).map((c) => {
      const conflict = CHAR_CONFLICTS.find(([a, b]) => (a === c.v && has.has(b)) || (b === c.v && has.has(a)));
      const on = has.has(c.v);
      const disabled = conflict && !on;
      return h("label", { class: `char${on ? " on" : ""}${conflict ? " conflict" : ""}` },
        h("input", { type: "checkbox", "data-f": `char-${c.v}`, checked: on, disabled,
          onchange: (ev) => mutate(() => { t.characteristics = ev.target.checked ? [...t.characteristics, c.v] : t.characteristics.filter((x) => x !== c.v); }) }),
        h("span", {}, h("span", { class: "cname", text: c.name }),
          h("span", { class: "cdesc", text: conflict ? (conflict[2].startsWith("Contradicts") ? conflict[2] : `${conflict[2]}`) : c.desc })));
    }),
    t.characteristics.filter((c) => !allowed.includes(c)).map((c) => h("div", { class: "err", text: `Unsupported here: ${c}` })));
}

/** One editable restriction row (property, constraint, value, optional qualifier). */
function restrictionRow(ri, focused) {
  const r = P.restrictions[ri];
  const con = CONSTRAINT[r.constraint];
  const dp = isDataProp(r.property);
  const set = (fn) => mutate(fn);
  const valueList = con && con.kind === "class" ? (dp ? "dl-datatypes" : "dl-classes") : null;
  const valueBad = con && con.kind === "number" && r.value && !/^\d+$/.test(r.value);
  const row = h("div", { class: `restr${focused ? " selected" : ""}` },
    h("input", { "data-f": `rs-p-${ri}`, value: r.property, list: "dl-props", placeholder: "property", "aria-label": "Property", spellcheck: "false", autocomplete: "off",
      onchange: (ev) => set(() => {
        r.property = ev.target.value.trim();
        // Keep the qualifier on the side that matches the property type.
        if (isDataProp(r.property) && r.onClass) { r.onDataRange = r.onClass; r.onClass = ""; }
        else if (termKind(r.property) === "op" && r.onDataRange) { r.onClass = r.onDataRange; r.onDataRange = ""; }
      }) }),
    h("select", { "data-f": `rs-c-${ri}`, "aria-label": "Constraint", value: r.constraint,
      onchange: (ev) => set(() => {
        r.constraint = ev.target.value;
        if (!CONSTRAINT[r.constraint] || CONSTRAINT[r.constraint].kind !== "number") { r.onClass = ""; r.onDataRange = ""; }
      }) },
      CONSTRAINTS.map((o) => h("option", { value: o.v, text: o.label })),
      con ? null : h("option", { value: r.constraint, text: r.constraint || "—" })),
    h("input", {
      "data-f": `rs-v-${ri}`, value: r.value, list: valueList, "aria-label": "Value", spellcheck: "false", autocomplete: "off",
      placeholder: con && con.kind === "number" ? "0" : con && con.kind === "value" ? "value" : dp ? "datatype" : "class",
      title: con && con.kind === "class" ? "Several separated by ; mean any of them (owl:unionOf)" : null,
      inputmode: con && con.kind === "number" ? "numeric" : null, class: valueBad ? "invalid" : null,
      onchange: (ev) => set(() => { r.value = ev.target.value.trim(); }),
    }),
    h("button", { type: "button", class: "x", "aria-label": "Remove restriction", text: "×", onclick: () => mutate(() => {
      const ci = restrictionClassIndex(ri);
      P.restrictions.splice(ri, 1);
      sel = ci >= 0 ? { kind: "class", index: ci } : null;
    }) }));
  if (con && con.kind === "number") {
    const q = dp ? "onDataRange" : "onClass";
    row.append(h("label", { class: "q" }, dp ? "of datatype" : "of class",
      h("input", { "data-f": `rs-q-${ri}`, value: r.onClass || r.onDataRange, list: dp ? "dl-datatypes" : "dl-classes",
        placeholder: "any (unqualified)", spellcheck: "false", autocomplete: "off",
        title: "Several separated by ; mean any of them (owl:unionOf)",
        onchange: (ev) => set(() => { r.onClass = ""; r.onDataRange = ""; r[q] = ev.target.value.trim(); }) })));
  }
  return row;
}

function addRestriction(classId, init = {}) {
  let ri;
  mutate(() => {
    P.restrictions.push(normRow({ class_id: classId, constraint: "owl:someValuesFrom", ...init }, "restrictions"));
    ri = P.restrictions.length - 1;
    sel = { kind: "rs", r: ri };
  });
  focusField(`rs-p-${ri}`, true);
}

/** Every place that refers to `id`, as {where, text, sel}. */
function usages(id, exceptOwnRestrictions) {
  const out = [];
  if (!id) return out;
  const is = (v) => sameRef(v, id);
  P.classes.forEach((c, index) => {
    if (c.parent.some(is)) out.push({ where: c.id, text: "sub-class of", sel: { kind: "class", index } });
    if (c.equivalentTo.some(is)) out.push({ where: c.id, text: "equivalent to", sel: { kind: "class", index } });
    if (c.disjointWith.some(is)) out.push({ where: c.id, text: "disjoint with", sel: { kind: "class", index } });
  });
  P.restrictions.forEach((r, ri) => {
    if (exceptOwnRestrictions && is(r.class_id)) return;
    const con = CONSTRAINT[r.constraint];
    const role = is(r.class_id) ? "restricted class" : is(r.property) ? `restriction ${con ? con.sym : ""}`
      : restrictionValues(r).some(is) ? "restriction value" : unionParts(r.onClass).some(is) ? "qualified on class"
      : unionParts(r.onDataRange).some(is) ? "qualified on datatype" : null;
    if (role) out.push({ where: r.class_id || "?", text: role, sel: { kind: "rs", r: ri } });
  });
  for (const [sheet, kind] of [["object_properties", "op"], ["data_properties", "dp"]]) {
    P[sheet].forEach((p, index) => {
      const s = { kind, index };
      if (p.equivalentTo.some(is)) out.push({ where: p.id, text: "equivalent to", sel: s });
      if (p.disjointWith.some(is)) out.push({ where: p.id, text: "disjoint with", sel: s });
      if (kind === "op" && p.chains.some((ch) => chainLinks(ch).some(is))) out.push({ where: p.id, text: "in property chain", sel: s });
      if (p.domain.some(is)) out.push({ where: p.id, text: "domain", sel: s });
      if (kind === "op" && p.range.some(is)) out.push({ where: p.id, text: "range", sel: s });
      if (kind === "dp" && unionParts(p.range_datatype).some(is)) out.push({ where: p.id, text: "range", sel: s });
      if (p.parent.some(is)) out.push({ where: p.id, text: "sub-property of", sel: s });
      if (kind === "op" && is(p.inverseOf)) out.push({ where: p.id, text: "inverse of", sel: s });
    });
  }
  P.annotation_properties.forEach((ap, index) => {
    if (ap.parent.some(is)) out.push({ where: ap.id, text: "sub-property of", sel: { kind: "ap", index } });
  });
  const annotated = (t, where, s) => {
    if (t.seeAlso.some(is)) out.push({ where, text: "see also", sel: s });
    for (const e of t.annotations) {
      const i = e.indexOf("=");
      if (i > 0 && is(e.slice(0, i).trim())) out.push({ where, text: "annotated with", sel: s });
      else if (i > 0 && is(e.slice(i + 1).trim())) out.push({ where, text: "annotation value", sel: s });
    }
  };
  for (const sheet of TERM_SHEETS) P[sheet].forEach((t, index) => annotated(t, t.id, { kind: SHEET_KIND[sheet], index }));
  annotated(P.metadata, "Ontology", null);
  const shapeRoles = [["targetClass", "shape target"], ["targetSubjectsOf", "shape target"], ["targetObjectsOf", "shape target"],
    ["path", "shape path"], ["class", "shape value class"], ["datatype", "shape datatype"]];
  for (const [sheet, kind] of [["node_shapes", "ns"], ["property_shapes", "ps"]]) {
    P[sheet].forEach((t, index) => {
      for (const [c, text] of shapeRoles) {
        if (c in t && [].concat(t[c]).some(is)) out.push({ where: t.id || `${t.shape || "?"} › ${t.path || "?"}`, text, sel: { kind, index } });
      }
    });
  }
  return out;
}

function usageSection(id, exceptOwn) {
  const list = usages(id, exceptOwn);
  return h("div", { class: "section" },
    h("span", { class: "section-title", text: `Used by · ${list.length}` }),
    list.length ? list.map((u) => h("button", { type: "button", class: "usage-item", onclick: () => select(u.sel, true) },
      h("span", { class: "mono", text: u.where }), h("span", { class: "muted", text: u.text })))
      : h("div", { class: "empty", text: "Not referenced anywhere else." }));
}

/** Intersection / union switch for a multi-valued domain or range. */
function modeField(obj, key, values, side, noun = "classes") {
  if (values.length < 2) return null;
  const union = obj[key] === "union";
  return h("div", { class: "mode", role: "group", "aria-label": `${side} mode` },
    h("button", { type: "button", class: union ? "" : "on", "aria-pressed": String(!union), text: "All of (∩)", onclick: () => mutate(() => { obj[key] = ""; }) }),
    h("button", { type: "button", class: union ? "on" : "", "aria-pressed": String(union), text: "Any of (∪)", onclick: () => mutate(() => { obj[key] = "union"; }) }),
    h("span", { class: "help", text: union
      ? `Union: each ${side === "Domain" ? "subject" : "value"} is in at least one of these ${noun}.`
      : `Intersection: each ${side === "Domain" ? "subject" : "value"} is in all of these ${noun} at once.` }));
}

function classInspector(index, focusR) {
  const c = P.classes[index];
  const rows = restrictionsOf(c.id).map(({ i }) => restrictionRow(i, focusR === i));
  const dps = [];
  P.data_properties.forEach((dp, i) => {
    if (c.id && dp.domain.includes(c.id)) {
      dps.push(h("button", { type: "button", class: "dp-item", onclick: () => select({ kind: "dp", index: i }) },
        h("span", {}, dp.id, dp.characteristics.length ? " " : "", dp.characteristics.length ? h("span", { class: "badge soft", text: "F" }) : null),
        h("span", { class: "muted", text: dp.range_datatype })));
    }
  });
  return [
    head("Class", c.id || "(no id)"),
    h("div", { class: "insp-body" },
      textField("ID", c, "id", { mono: true, commit: idCommit("classes", index), help: "prefix:Name, e.g. ex:Room" }),
      annotationFields(c),
      chipsField("Sub-class of", c, "parent", { list: "dl-classes", onChip: selectRef }),
      chipsField("Equivalent to", c, "equivalentTo", { list: "dl-classes", onChip: selectRef, help: "Named classes with exactly the same instances" }),
      chipsField("Disjoint with", c, "disjointWith", { list: "dl-classes", onChip: selectRef }),
      moreAnnotationsSection(c),
      h("div", { class: "section" },
        h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Restrictions" }),
          c.id ? h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => addRestriction(c.id) }) : null),
        rows.length ? rows : h("div", { class: "empty", text: c.id ? "None. Drag this class's handle onto another class and pick Restriction, or add one here." : "Give the class an id first." })),
      h("div", { class: "section" },
        h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Data properties" }),
          h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => addDataProperty(c.id) })),
        dps.length ? dps : h("div", { class: "empty", text: "None." })),
      classShapesSection(c),
      usageSection(c.id, true),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete class", onclick: deleteSelection })),
  ];
}

/** The node shapes that check a class's instances, and a shortcut to add one. */
function classShapesSection(c) {
  const shapes = P.node_shapes.map((n, i) => ({ n, i })).filter(({ n }) => c.id && (n.targetClass.some((v) => sameRef(v, c.id)) || sameRef(n.id, c.id)));
  return h("div", { class: "section" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "SHACL shapes" }),
      c.id ? h("button", { type: "button", class: "link-btn", text: "+ Node shape", onclick: () => addNodeShape(c.id) }) : null),
    shapes.length ? shapes.map(({ n, i }) => h("button", { type: "button", class: "dp-item", onclick: () => select({ kind: "ns", index: i }) },
      h("span", { text: n.id || "(no id)" }), h("span", { class: "muted", text: `${shapeMembers(i).length} constraints` })))
      : h("div", { class: "empty", text: "No shape checks instances of this class yet." }));
}

function orphanRestrictionInspector(ri) {
  return [
    head("Restriction", P.restrictions[ri].class_id || "(no class)", "rs"),
    h("div", { class: "insp-body" },
      h("div", { class: "notice", text: "This restriction's class is not defined in this ontology." }),
      textField("Class", P.restrictions[ri], "class_id", { f: `rs-cls-${ri}`, mono: true, list: "dl-classes" }),
      restrictionRow(ri, true)),
  ];
}

function opInspector(index) {
  const p = P.object_properties[index];
  return [
    head("Object property", p.id || "(no id)"),
    h("div", { class: "insp-body" },
      textField("ID", p, "id", { mono: true, commit: idCommit("object_properties", index), help: "prefix:name, e.g. ex:contains" }),
      h("div", { class: "row2" }, textField("Label (en)", p, "label_en"), textField("Label (de)", p, "label_de")),
      chipsField("Domain", p, "domain", { list: "dl-classes", onChip: selectRef }),
      modeField(p, "domain_mode", p.domain, "Domain"),
      chipsField("Range", p, "range", { list: "dl-classes", onChip: selectRef }),
      modeField(p, "range_mode", p.range, "Range"),
      h("div", { class: "row2" },
        textField("Inverse of", p, "inverseOf", { mono: true, list: "dl-ops", placeholder: "—" }),
        chipsField("Sub-property of", p, "parent", { list: "dl-ops", onChip: selectRef, placeholder: "—" })),
      h("div", { class: "row2" },
        chipsField("Equivalent to", p, "equivalentTo", { list: "dl-ops", onChip: selectRef, placeholder: "—" }),
        chipsField("Disjoint with", p, "disjointWith", { list: "dl-ops", onChip: selectRef, placeholder: "—" })),
      characteristicsField(p, CHARS.map((c) => c.v)),
      chainsField(p),
      textField("Definition (en)", p, "definition_en", { textarea: true }),
      textField("Definition (de)", p, "definition_de", { textarea: true }),
      moreAnnotationsSection(p),
      usageSection(p.id),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete property", onclick: deleteSelection })),
  ];
}

function dpInspector(index) {
  const p = P.data_properties[index];
  return [
    head("Data property", p.id || "(no id)"),
    h("div", { class: "insp-body" },
      textField("ID", p, "id", { mono: true, commit: idCommit("data_properties", index), help: "prefix:name, e.g. ex:area" }),
      h("div", { class: "row2" }, textField("Label (en)", p, "label_en"), textField("Label (de)", p, "label_de")),
      chipsField("Domain", p, "domain", { list: "dl-classes", onChip: selectRef }),
      modeField(p, "domain_mode", p.domain, "Domain"),
      h("div", { class: "row2" },
        textField("Range datatype", p, "range_datatype", { mono: true, list: "dl-datatypes", placeholder: "xsd:string",
          help: "Several: xsd:string; xsd:anyURI", commit: (v) => { p.range_datatype = v; } }),
        chipsField("Sub-property of", p, "parent", { list: "dl-dps", onChip: selectRef, placeholder: "—" })),
      modeField(p, "range_mode", unionParts(p.range_datatype), "Range", "datatypes"),
      h("div", { class: "row2" },
        chipsField("Equivalent to", p, "equivalentTo", { list: "dl-dps", onChip: selectRef, placeholder: "—" }),
        chipsField("Disjoint with", p, "disjointWith", { list: "dl-dps", onChip: selectRef, placeholder: "—" })),
      characteristicsField(p, ["owl:FunctionalProperty"]),
      textField("Definition (en)", p, "definition_en", { textarea: true }),
      textField("Definition (de)", p, "definition_de", { textarea: true }),
      moreAnnotationsSection(p),
      usageSection(p.id),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete property", onclick: deleteSelection })),
  ];
}

function apInspector(index) {
  const p = P.annotation_properties[index];
  return [
    head("Annotation property", p.id || "(no id)"),
    h("div", { class: "insp-body" },
      textField("ID", p, "id", { mono: true, commit: idCommit("annotation_properties", index), help: "prefix:name, e.g. ex:source" }),
      annotationFields(p),
      chipsField("Sub-property of", p, "parent", { list: "dl-annprops", onChip: selectRef, placeholder: "—" }),
      moreAnnotationsSection(p),
      usageSection(p.id),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete property", onclick: deleteSelection })),
  ];
}

function datatypeInspector(index) {
  const t = P.datatypes[index];
  return [
    head("Datatype", t.id || "(no id)"),
    h("div", { class: "insp-body" },
      textField("ID", t, "id", { mono: true, commit: idCommit("datatypes", index), help: "prefix:name, e.g. geo:wktLiteral" }),
      annotationFields(t),
      moreAnnotationsSection(t),
      usageSection(t.id),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete datatype", onclick: deleteSelection })),
  ];
}

function addDatatype() {
  const prefix = creationPrefix();
  if (!prefix) return;
  mutate(() => {
    const id = uniqueId(`${prefix}:newDatatype`);
    P.datatypes.push(normRow({ id }, "datatypes"));
    sel = { kind: "datatype", index: P.datatypes.length - 1 };
  });
  focusField("id", true);
}

function addAnnotationProperty() {
  const prefix = creationPrefix();
  if (!prefix) return;
  mutate(() => {
    const id = uniqueId(`${prefix}:newAnnotation`);
    P.annotation_properties.push(normRow({ id }, "annotation_properties"));
    sel = { kind: "ap", index: P.annotation_properties.length - 1 };
  });
  focusField("id", true);
}

/** Sections to give a class defined elsewhere new data and object properties. */
function extPropertySections(id) {
  const dps = [], ops = [];
  P.data_properties.forEach((dp, i) => {
    if (dp.domain.some((d) => sameRef(d, id))) dps.push(h("button", { type: "button", class: "dp-item", onclick: () => select({ kind: "dp", index: i }) },
      h("span", { text: dp.id }), h("span", { class: "muted", text: dp.range_datatype })));
  });
  P.object_properties.forEach((op, i) => {
    if (op.domain.some((d) => sameRef(d, id))) ops.push(h("button", { type: "button", class: "dp-item", onclick: () => select({ kind: "op", index: i }) },
      h("span", { text: op.id }), h("span", { class: "muted", text: op.range.join(", ") })));
  });
  return [
    h("div", { class: "section" },
      h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Data properties" }),
        h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => addDataProperty(id) })),
      dps.length ? dps : h("div", { class: "empty", text: "None." })),
    h("div", { class: "section" },
      h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Object properties" }),
        h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => addObjectProperty(id) })),
      ops.length ? ops : h("div", { class: "empty", text: "None. Drag this class's handle onto another class to add one." })),
  ];
}

function extInspector(id) {
  const it = importedTerm(id);
  if (it) {
    return [
      head("Imported term", id, "ext"),
      h("div", { class: "insp-body" },
        h("div", { class: "notice" }, `${KIND_NAME[it.kind] || IMPORTED_KIND_NAME[it.kind] || it.kind} from `, h("b", { class: "mono", text: it.from }),
          it.source ? ` (${it.source})` : "", ". It is defined there, not in this ontology."),
        it.label ? h("div", { class: "field" }, h("span", { class: "flabel", text: "Label" }), h("div", { text: it.label })) : null,
        it.parents.length ? h("div", { class: "field" }, h("span", { class: "flabel", text: "Parents" }),
          h("div", { class: "chips" }, it.parents.map((x) => h("span", { class: "chip" }, h("span", { text: x, onclick: () => selectRef(x) }))))) : null,
        it.kind === "class" ? extPropertySections(id) : null,
        usageSection(id)),
    ];
  }
  return [
    head("External term", id, "ext"),
    h("div", { class: "insp-body" },
      h("div", { class: "notice", text: "Referenced here but defined elsewhere (another vocabulary or an import). It is not written as a class of this ontology." }),
      h("button", { type: "button", class: "btn small", style: "align-self:flex-start", text: "Define it as a class here", onclick: () => {
        mutate(() => { P.classes.push(normRow({ id }, "classes")); sel = { kind: "class", index: P.classes.length - 1 }; });
      } }),
      extPropertySections(id),
      usageSection(id)),
  ];
}

function subInspector(s) {
  const c = P.classes[s.index];
  return [
    head("Sub-class relation", `${c.id} ⊑ ${s.parent}`),
    h("div", { class: "insp-body" },
      h("div", { class: "notice" }, "Every ", h("b", { class: "mono", text: c.id }), " is a ", h("b", { class: "mono", text: s.parent }), "."),
      h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
        h("button", { type: "button", class: "btn small", text: `Select ${localName(c.id)}`, onclick: () => select({ kind: "class", index: s.index }) }),
        h("button", { type: "button", class: "btn small", text: `Select ${localName(s.parent)}`, onclick: () => selectRef(s.parent) })),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Remove relation", onclick: deleteSelection })),
  ];
}

function eqInspector(s) {
  const c = P.classes[s.index];
  return [
    head("Equivalent classes", `${c.id} ≡ ${s.other}`),
    h("div", { class: "insp-body" },
      h("div", { class: "notice" }, h("b", { class: "mono", text: c.id }), " and ", h("b", { class: "mono", text: s.other }), " have exactly the same instances."),
      h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" },
        h("button", { type: "button", class: "btn small", text: `Select ${localName(c.id)}`, onclick: () => select({ kind: "class", index: s.index }) }),
        h("button", { type: "button", class: "btn small", text: `Select ${localName(s.other)}`, onclick: () => selectRef(s.other) })),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Remove equivalence", onclick: deleteSelection })),
  ];
}

function importsStatus() {
  if (!P.metadata.importsOnto.length) return null;
  const v = importsView;
  const open = new Set(v.entries.filter((e) => e.status === "open").map((e) => e.iri));
  const allOpen = P.metadata.importsOnto.every((e) => open.has(importIri(e)));
  const note = v.status === "offline" && !allOpen
    ? h("div", { class: "notice small", text: "Imported ontologies' terms need the local server (scripts/gui-server.py --import-map PREFIX=FILE), or open them in another tab." })
    : v.status === "loading" ? h("div", { class: "help", text: "Loading imported ontologies…" })
      : v.status === "error" ? h("div", { class: "err", text: `Could not load imported ontologies: ${v.message}` }) : null;
  const rows = v.entries.length ? h("div", { class: "import-list" }, v.entries.map((e) => h("div", { class: `import-row ${e.status}${e.status === "loaded" && e.message ? " warned" : ""}` },
    h("span", { class: "mono", text: e.prefix ? `${e.prefix}:` : e.iri, title: e.iri }),
    h("span", { class: "import-state", text: e.status === "loaded" || e.status === "open"
      ? `${e.terms.length} terms · ${e.source}${e.via ? " · via " + e.via : ""}${e.message ? " · warning: " + e.message : ""}`
      : e.status === "unmapped" ? `not mapped — start the server with --import-map ${e.prefix || e.iri}=FILE, or open it in another tab` : e.message })))) : null;
  return [rows, note];
}

function versionIriField(metadata) {
  const field = textField("Version IRI", metadata, "versionIRI", {
    f: "m-version-iri", mono: true,
    displayValue: metadata.versionIRI || derivedVersionIri(metadata),
    placeholder: "Calculated from Ontology IRI and Version",
    help: "Calculated automatically. Edit to override; clear to restore the automatic value.",
  });
  field.querySelector("input").addEventListener("blur", () => setTimeout(syncVersionIriPreview));
  return field;
}

function metadataInspector() {
  const m = P.metadata;
  return [
    head("Ontology", m.ontoIRI || "(no IRI)"),
    h("div", { class: "insp-body" },
      h("div", { class: "metadata-text-row" },
        textField("Title", m, "title", { f: "m-title" }),
        textField("Lang", m, "titleLang", { f: "m-title-lang", mono: true, placeholder: "en" })),
      h("div", { class: "metadata-text-row ontology-description" },
        textField("Description", m, "description", { f: "m-description", textarea: true }),
        textField("Lang", m, "descriptionLang", { f: "m-description-lang", mono: true, placeholder: "en" })),
      h("div", { class: "row2" },
        textField("Default term prefix", m, "defaultPrefix", { f: "m-default-prefix", mono: true, placeholder: "ex" }),
        textField("Version", m, "versionInfo", { f: "m-version", mono: true, placeholder: "0.1" })),
      textField("Ontology IRI", m, "ontoIRI", { f: "m-iri", mono: true, placeholder: "https://example.org/ontology/" }),
      chipsField("Prefixes", m, "prefixes", { f: "m-prefixes", help: "Optional explicit bindings. Without one, the default term prefix uses the Ontology IRI plus # (or its trailing # or /)." }),
      chipsField("Imports", m, "importsOnto", { f: "m-imp", help: "ontology IRIs to import; prefixes are set above" }),
      importsStatus(),
      versionIriField(m),
      chipsField("Created by", m, "createdBy", { f: "m-by", help: "A name, or an IRI such as an ORCID" }),
      chipsField("Contributors", m, "contributedBy", { f: "m-contrib", help: "A name, or an IRI" }),
      h("div", { class: "row2" },
        textField("Created on", m, "createdOn", { f: "m-date", placeholder: "YYYY-MM-DD" }),
        textField("License", m, "license", { f: "m-license", placeholder: "IRI or text" })),
      moreAnnotationsSection(m, true),
      h("div", { class: "notice" },
        h("b", { text: "Tips. " }),
        "Double-click the canvas to add a class. Hover a class and drag its blue handle onto another class (or onto empty space) to create an object property, sub-class, restriction or disjointness. Click any line or label to edit it. Drag the background to pan, Ctrl + wheel to zoom.")),
  ];
}

// ---------------------------------------------------------------- SHACL shapes view

let mainView = "canvas";      // "canvas" | "shapes"; shared by every open project
let shaclReport = null;       // the active project's last validation: the server's answer plus {fileName, text, format, key}
let includeOntology = true;   // the validation dialog's last choice
let reportFilter = "all";
const pendingTexts = new WeakMap();   // shape row -> text entries without a value yet
const openParts = new WeakMap();      // shape row -> names of expanded inspector parts
const SHAPE_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v5c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V7z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>';

function setMainView(v) {
  if (mainView === v) return;
  if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();
  mainView = v;
  closeMenu();
  render();
}
/** "sh:Warning" -> "Warning"; "" (the default) -> "". */
const sevName = (v) => (v ? localName(v) : "");
/** The project without its layout: what a validation run depends on. */
const projectKey = () => JSON.stringify(P, (k, v) => (k === "layout" ? undefined : v));
const reportStale = () => !!shaclReport && shaclReport.key !== projectKey();
/** A shape's name/description/message: English, untagged, then any language. */
function shapeText(t, name) {
  if (t[`${name}_en`]) return t[`${name}_en`];
  if (t[name]) return t[name];
  for (const [k, v] of Object.entries(t)) if (k.startsWith(`${name}_`) && v) return v;
  return "";
}
function uniqueShapeId(base) {
  const taken = new Set([...allTermIds().keys(), ...SHAPE_SHEETS.flatMap((sh) => P[sh].map((t) => t.id)).filter(Boolean)]);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(base + n)) return base + n;
}
function partOpen(t, part, hasValues) {
  const set = openParts.get(t);
  return hasValues || !!(set && set.has(part));
}
function togglePart(t, part) {
  const set = openParts.get(t) || new Set();
  set.has(part) ? set.delete(part) : set.add(part);
  openParts.set(t, set);
  renderInspector();
}

/** Validation results per shape row ("ps:3"), by severity. */
function resultsByShape() {
  const out = new Map();
  if (!shaclReport) return out;
  for (const r of shaclReport.results) {
    if (!r.shape) continue;
    const key = `${r.shape.sheet === "node_shapes" ? "ns" : "ps"}:${r.shape.row - 1}`;
    const m = out.get(key) || { Violation: 0, Warning: 0, Info: 0, total: 0 };
    m[r.severity] = (m[r.severity] || 0) + 1;
    m.total++;
    out.set(key, m);
  }
  return out;
}
function countBadge(m) {
  if (!m || !m.total) return null;
  const worst = m.Violation ? "Violation" : m.Warning ? "Warning" : "Info";
  return h("span", { class: `count-badge ${worst}`, title: `${m.Violation} violations · ${m.Warning} warnings · ${m.Info} info`, text: String(m.total) });
}

function countLabel(ps) { return ps.minCount || ps.maxCount ? `${ps.minCount || 0}..${ps.maxCount || "*"}` : "0..*"; }
function countHelp(ps) {
  const lo = +ps.minCount || 0, hi = ps.maxCount === "" ? Infinity : +ps.maxCount;
  if (!isCount(ps.minCount || "0") || (ps.maxCount && !isCount(ps.maxCount))) return "Whole numbers, 0 or more.";
  if (hi === Infinity) return lo ? `${lo}..* — at least ${lo} value${lo > 1 ? "s" : ""}` : "0..* — any number of values";
  if (lo > hi) return `${lo}..${hi} — no value can conform`;
  if (!lo) return `0..${hi} — optional, at most ${hi} value${hi > 1 ? "s" : ""}`;
  return lo === hi ? `${lo}..${hi} — exactly ${lo} value${lo > 1 ? "s" : ""}` : `${lo}..${hi} — ${lo} to ${hi} values`;
}
function valuesLabel(ps) {
  const parts = [];
  if (ps.datatype) parts.push(h("span", { class: "mono", text: ps.datatype }));
  if (ps.class.length) parts.push(h("span", {}, h("span", { class: "muted", text: "class " }), h("span", { class: "mono", text: ps.class.join(", ") })));
  if (ps.nodeKind) parts.push(h("span", { class: "mono", text: (NODE_KINDS.find(([v]) => v === ps.nodeKind) || [, localName(ps.nodeKind)])[1].toLowerCase() }));
  return parts.length ? parts.flatMap((p, i) => (i ? [" · ", p] : [p])) : h("span", { class: "muted", text: "—" });
}
function otherLabel(ps) {
  const parts = SHAPE_RANGES.filter(([c]) => ps[c]).map(([c, , sym]) => `${sym} ${ps[c]}`);
  if (ps.minLength || ps.maxLength) parts.push(`length ${ps.minLength || 0}..${ps.maxLength || "*"}`);
  if (ps.pattern) parts.push(`matches ${ps.pattern}${ps.flags ? ` (${ps.flags})` : ""}`);
  if (ps.in.length) parts.push(`one of ${ps.in.join(", ")}`);
  if (ps.hasValue) parts.push(`has ${ps.hasValue}`);
  return parts.length ? h("span", { class: "mono small", text: parts.join(" · ") }) : h("span", { class: "muted", text: "—" });
}
function targetChips(t) {
  const label = { targetClass: "every", targetNode: "node", targetSubjectsOf: "subjects of", targetObjectsOf: "objects of" };
  const chips = SHAPE_TARGETS.flatMap((c) => t[c].map((v) => h("span", { class: "chip" }, h("span", { class: "muted", text: label[c] + " " }), v)));
  if (t.id && termKind(t.id) === "class") chips.push(h("span", { class: "chip", title: "The shape has the IRI of this class (implicit class target)" }, h("span", { class: "muted", text: "every " }), t.id));
  return chips;
}

function renderShapesView() {
  const view = $("shapes-view");
  const on = mainView === "shapes";
  view.hidden = !on;
  $("view-canvas").setAttribute("aria-pressed", String(!on));
  $("view-shapes").setAttribute("aria-pressed", String(on));
  const count = P.node_shapes.length + P.property_shapes.length;
  const badge = $("shapes-count");
  const failing = shaclReport && !reportStale() && !shaclReport.conforms;
  badge.textContent = count ? String(count) : "";
  badge.className = `view-count${failing ? " bad" : ""}`;
  if (!on) return;
  const bad = problemKeys();
  const counts = resultsByShape();
  const validateBtn = h("button", { type: "button", class: "btn", onclick: () => openValidateDialog() });
  validateBtn.innerHTML = SHAPE_ICON;
  validateBtn.append("Validate data…");
  const headEl = h("div", { class: "shapes-head" },
    h("div", { class: "titles" }, h("h1", { text: "SHACL shapes" }),
      h("div", { class: "help", text: "Shapes check instance data against fixed rules. They are written into the same Turtle file as the ontology." })),
    validateBtn,
    h("button", { type: "button", class: "btn primary", text: "+ Node shape", onclick: () => addNodeShape() }));
  const body = h("div", { class: "shapes-body" });
  if (!count) {
    body.append(h("div", { class: "shapes-empty" },
      h("h2", { text: "No shapes yet" }),
      h("p", { text: "A node shape picks the data to check, for example every ex:Room, and lists property constraints such as “exactly one identifier”." }),
      h("button", { type: "button", class: "btn primary", text: "+ Node shape", onclick: () => addNodeShape() })));
  }
  P.node_shapes.forEach((_, ni) => body.append(shapeCard(ni, bad, counts)));
  const others = P.property_shapes.map((ps, i) => ({ ps, i })).filter(({ ps }) => ownerIndex(ps) < 0);
  if (others.length || P.node_shapes.length) {
    body.append(h("section", { "aria-label": "Shared property shapes" },
      h("div", { class: "section-head" }, h("span", { class: "section-title", text: `Shared property shapes · ${others.length}` }),
        h("button", { type: "button", class: "link-btn", text: "+ Shared shape", onclick: () => addSharedShape() })),
      others.length ? h("div", { class: "shared-list" }, others.map(({ ps, i }) => {
        const users = shapeUsers(i);
        const selected = sel && sel.kind === "ps" && sel.index === i;
        return h("button", { type: "button", class: `shared-row${selected ? " selected" : ""}${bad.has(`ps:${i}`) ? " has-error" : ""}`, onclick: () => select({ kind: "ps", index: i }) },
          h("span", { class: "mono", style: "font-weight:500", text: ps.id || "(no id)" }),
          h("span", { class: "mono help", text: [ps.path || "(no path)", countLabel(ps), ps.datatype || ps.class.join(", ") || ""].filter(Boolean).join(" · ") }),
          h("span", { class: "spacer" }),
          countBadge(counts.get(`ps:${i}`)),
          h("span", { class: "help", text: users.length ? `used by ${users.map(({ n }) => n.id).join(", ")}` : SHAPE_TARGETS.some((c) => ps[c].length) ? "standalone, with its own target" : "not used yet" }));
      })) : h("div", { class: "empty", style: "margin-top:6px", text: "A shared property shape has an id, so several node shapes can list it." })));
  }
  view.replaceChildren(headEl, body, shaclReport && !shaclReport.closed ? reportPanel() : "");
}

function shapeCard(ni, bad, counts) {
  const n = P.node_shapes[ni];
  const selected = sel && sel.kind === "ns" && sel.index === ni;
  const members = shapeMembers(ni);
  const name = shapeText(n, "name"), description = shapeText(n, "description");
  const severity = sevName(n.severity);
  const report = !!shaclReport;
  const rows = members.map((pi) => {
    const ps = P.property_shapes[pi];
    const on = sel && sel.kind === "ps" && sel.index === pi;
    const sev = sevName(ps.severity);
    return h("tr", { class: `${on ? "selected" : ""}${bad.has(`ps:${pi}`) ? " has-error" : ""}`, "data-ps": pi, onclick: () => select({ kind: "ps", index: pi }) },
      h("td", {}, h("span", { class: "mono", text: ps.path || "(no path)" }),
        ps.id ? h("div", {}, h("span", { class: "shared-tag", title: "A shared property shape" }, `shared · ${ps.id}`)) : null),
      h("td", { class: "mono", text: countLabel(ps) }),
      h("td", {}, valuesLabel(ps)),
      h("td", {}, otherLabel(ps)),
      h("td", { class: `sev-cell ${sev && sev !== "Violation" ? sev : "none"}`, text: sev && sev !== "Violation" ? sev : "—" }),
      report ? h("td", {}, countBadge(counts.get(`ps:${pi}`)) || h("span", { class: "muted", text: "—" })) : null);
  });
  const targets = targetChips(n);
  return h("section", { class: `shape-card${selected ? " selected" : ""}${bad.has(`ns:${ni}`) ? " has-error" : ""}${/^true$/i.test(n.deactivated) ? " deactivated" : ""}`, "aria-label": `Node shape ${n.id}` },
    h("button", { type: "button", class: "shape-card-head", onclick: () => select({ kind: "ns", index: ni }) },
      h("span", { class: "titles" },
        h("span", {}, name ? h("span", { class: "shape-name", text: name }) : null, h("span", { class: name ? "mono muted small" : "mono shape-name", text: n.id || "(no id)" })),
        description ? h("div", { class: "shape-desc", text: description }) : null),
      /^true$/i.test(n.deactivated) ? h("span", { class: "pill", text: "Deactivated" }) : null,
      countBadge(counts.get(`ns:${ni}`)),
      h("span", { class: `pill ${severity}`, text: severity || "Violation" })),
    h("div", { class: "shape-targets" }, h("span", { class: "flabel", text: "Targets" }),
      targets.length ? targets : h("span", { class: "help", text: "None yet — add a target class in the inspector." }),
      n.targetClass.length && includeOntology ? h("span", { class: "help", text: "and sub-classes" }) : null),
    rows.length ? h("table", { class: "shape-table" },
      h("thead", {}, h("tr", {}, ["Path", "Count", "Values", "Other constraints", "Severity", ...(report ? ["Results"] : [])].map((t) => h("th", { text: t })))),
      h("tbody", {}, rows)) : null,
    h("div", { class: "shape-card-foot" },
      h("button", { type: "button", class: "link-btn", text: "+ Property constraint", onclick: () => addPropertyShape(ni) }),
      h("button", { type: "button", class: "link-btn", text: "Reuse a shared shape…", onclick: () => reuseDialog(ni) })));
}

function reportPanel() {
  const r = shaclReport;
  const results = r.results.filter((x) => reportFilter === "all" || x.severity === reportFilter);
  const close = () => { r.closed = true; render(); };
  const filters = [["all", "All", r.total], ["Violation", "Violations", r.counts.Violation], ["Warning", "Warnings", r.counts.Warning], ["Info", "Info", r.counts.Info]];
  const shapeLabel = (x) => {
    if (!x.shape) return x.shapeId || "—";
    const row = x.shape.sheet === "node_shapes" ? P.node_shapes[x.shape.row - 1] : P.property_shapes[x.shape.row - 1];
    if (!row) return x.shapeId || "—";
    if (row.id) return row.id;
    const owner = ownerIndex(row);
    return `${owner >= 0 ? P.node_shapes[owner].id : "?"} › ${row.path}`;
  };
  return h("section", { class: "report", "aria-label": "Validation report" },
    h("div", { class: "report-head" },
      h("span", { class: `verdict ${r.conforms ? "ok" : "bad"}`, text: r.conforms ? "✓ Conforms" : "✕ Does not conform" }),
      h("span", { text: `${r.counts.Violation} violation${r.counts.Violation === 1 ? "" : "s"} · ${r.counts.Warning} warning${r.counts.Warning === 1 ? "" : "s"} · ${r.counts.Info} info` }),
      h("span", { class: "help", text: `${r.fileName} · ${r.dataTriples} triples · ${r.includeOntology ? "ontology added" : "data file only"}` }),
      h("span", { class: "spacer" }),
      h("button", { type: "button", class: "btn small", text: "Validate again", onclick: () => runValidation({ name: r.fileName, text: r.text, format: r.format }, r.includeOntology) }),
      h("button", { type: "button", class: "btn small", text: "Other file…", onclick: () => openValidateDialog() }),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Close report", title: "Close", text: "×", onclick: close })),
    reportStale() ? h("div", { class: "report-stale", text: "The project changed after this run. Validate again to update the results." }) : null,
    r.total ? h("div", { class: "report-filters", role: "group", "aria-label": "Filter by severity" }, filters.map(([v, label, n]) =>
      h("button", { type: "button", "aria-pressed": String(reportFilter === v), disabled: !n && v !== "all", text: `${label} ${n}`, onclick: () => { reportFilter = v; render(); } }))) : null,
    h("div", { class: "report-scroll" }, r.total ? h("table", { class: "shape-table report-table" },
      h("thead", {}, h("tr", {}, ["Severity", "Focus node", "Path", "Value", "Message", "Shape"].map((t) => h("th", { text: t })))),
      h("tbody", {}, results.map((x) => {
        const target = x.shape ? { kind: x.shape.sheet === "node_shapes" ? "ns" : "ps", index: x.shape.row - 1 } : null;
        const on = target && sel && sel.kind === target.kind && sel.index === target.index;
        return h("tr", { class: on ? "selected" : "", onclick: () => target && P[x.shape.sheet][target.index] && select(target) },
          h("td", {}, h("span", { class: `sev ${x.severity === "Violation" ? "error" : x.severity === "Warning" ? "warning" : "info"}`, text: x.severity })),
          h("td", { class: "mono", text: x.focusNode }), h("td", { class: "mono", text: x.path || "—" }),
          h("td", { class: "mono", text: x.value || "—" }),
          h("td", {}, x.message, x.constraint ? h("span", { class: "help", text: ` ${x.constraint}` }) : null),
          h("td", { class: "mono", text: shapeLabel(x) }));
      })),
      r.total > r.results.length ? h("tfoot", {}, h("tr", {}, h("td", { colspan: 6, class: "help", text: `Showing the first ${r.results.length} of ${r.total} results.` }))) : null)
      : h("div", { class: "empty", style: "padding:16px", text: "Every focus node conforms to the shapes." })));
}

// ---- shape inspectors

function severityField(t) {
  const current = sevName(t.severity) || "Violation";
  return h("div", { class: "field" }, h("span", { class: "flabel", text: "Severity" }),
    h("div", { class: "mode", role: "group", "aria-label": "Severity" }, ["Violation", "Warning", "Info"].map((v) =>
      h("button", { type: "button", class: current === v ? "on" : "", "aria-pressed": String(current === v), "data-f": `sev-${v}`, text: v,
        onclick: () => mutate(() => { t.severity = v === "Violation" ? "" : `sh:${v}`; }) }))));
}
function deactivatedField(t) {
  return h("label", { class: "char" }, h("input", { type: "checkbox", "data-f": "deactivated", checked: /^true$/i.test(t.deactivated),
    onchange: (ev) => mutate(() => { t.deactivated = ev.target.checked ? "true" : ""; }) }),
  h("span", {}, h("span", { class: "cname", text: "Deactivated" }), h("span", { class: "cdesc", text: "Keep the shape, but skip it during validation (sh:deactivated)." })));
}
/** Name, description and message in several languages: the <name>_<lang> columns of a shape. */
function shapeTextSection(t) {
  const entries = Object.keys(t).filter((k) => SHAPE_TEXT_RE.test(k) && t[k]).map((k) => { const m = k.match(SHAPE_TEXT_RE); return { name: m[1], lang: m[2] || "", value: t[k] }; });
  const all = [...entries, ...(pendingTexts.get(t) || [])];
  const save = () => {
    pendingTexts.set(t, all.filter((e) => !e.value));
    let dropped = 0;
    mutate(() => {
      for (const k of Object.keys(t)) if (SHAPE_TEXT_RE.test(k)) delete t[k];
      for (const e of all.filter((x) => x.value)) {
        const col = e.lang ? `${e.name}_${e.lang}` : e.name;
        if (t[col]) dropped++; else t[col] = e.value;
      }
    });
    if (dropped) toast("Only one name, description and message per language: the extra entry was not kept.", true);
  };
  const rows = all.map((e, i) => h("div", { class: "ann shape-text" },
    h("select", { "data-f": `txt-n-${i}`, "aria-label": "Text", value: e.name, onchange: (ev) => { e.name = ev.target.value; save(); } },
      SHAPE_TEXT_NAMES.map((n) => h("option", { value: n, text: n }))),
    h("input", { "data-f": `txt-l-${i}`, value: e.lang, placeholder: "lang", "aria-label": "Language", spellcheck: "false", autocomplete: "off",
      class: e.lang && !LANG_RE.test(e.lang) ? "invalid" : null, onchange: (ev) => { e.lang = ev.target.value.trim(); save(); } }),
    h("button", { type: "button", class: "x", "aria-label": "Remove text", text: "×", onclick: () => { all.splice(i, 1); save(); } }),
    h(e.name === "description" ? "textarea" : "input", { "data-f": `txt-v-${i}`, class: "ann-value", rows: 2, value: e.value, "aria-label": "Value", autocomplete: "off",
      placeholder: e.name === "message" ? "shown in validation results" : "text", onchange: (ev) => { e.value = ev.target.value.trim(); save(); } })));
  return h("div", { class: "section" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Name, description, message" }),
      h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => {
        const used = new Set(entries.map((e) => e.name));
        const name = SHAPE_TEXT_NAMES.find((n) => !used.has(n)) || "message";
        pendingTexts.set(t, [...(pendingTexts.get(t) || []), { name, lang: "en", value: "" }]);
        renderInspector();
        focusField(`txt-v-${all.length}`);
      } })),
    rows.length ? rows : h("div", { class: "empty", text: "A name and description document the shape; a message replaces the generic text of its validation results." }));
}
function resultsCallout(kind, index) {
  const m = resultsByShape().get(`${kind}:${index}`);
  if (!m || !m.total) return null;
  const sheet = kind === "ns" ? "node_shapes" : "property_shapes";
  const first = shaclReport.results.find((r) => r.shape && r.shape.sheet === sheet && r.shape.row - 1 === index);
  const parts = [m.Violation && `${m.Violation} violation${m.Violation > 1 ? "s" : ""}`, m.Warning && `${m.Warning} warning${m.Warning > 1 ? "s" : ""}`, m.Info && `${m.Info} info`].filter(Boolean);
  return h("div", { class: "callout bad" }, h("b", { text: `${parts.join(", ")} in the last run${reportStale() ? " (before your latest changes)" : ""}` }),
    first ? h("span", {}, h("span", { class: "mono", text: first.focusNode }), `: ${first.message || first.constraint}`) : null);
}
function targetsSection(t, always) {
  const more = ["targetNode", "targetSubjectsOf", "targetObjectsOf"];
  const open = partOpen(t, "targets", more.some((c) => t[c].length));
  return h("div", { class: "section" }, h("span", { class: "section-title", text: "Targets" }),
    always || t.targetClass.length ? chipsField("Instances of classes", t, "targetClass", { f: "t-class", list: "dl-classes", onChip: selectRef, placeholder: "add class…",
      help: "Instances of sub-classes count too when the ontology is added to the data." }) : null,
    open ? [
      chipsField("Specific nodes", t, "targetNode", { f: "t-node", quoted: true, placeholder: "CURIE, <IRI> or \"literal\"" }),
      chipsField("Subjects of property", t, "targetSubjectsOf", { f: "t-subj", list: "dl-preds", onChip: selectRef, placeholder: "add property…" }),
      chipsField("Objects of property", t, "targetObjectsOf", { f: "t-obj", list: "dl-preds", onChip: selectRef, placeholder: "add property…" }),
    ] : h("button", { type: "button", class: "link-btn wrap", text: always || t.targetClass.length
      ? "+ More targets: nodes, subjects or objects of a property" : "+ Add a target (standalone use)", onclick: () => togglePart(t, "targets") }));
}

function nsInspector(index) {
  const n = P.node_shapes[index];
  const members = shapeMembers(index);
  return [
    head("Node shape", n.id || "(no id)", "sh"),
    h("div", { class: "insp-body" },
      resultsCallout("ns", index),
      textField("ID", n, "id", { mono: true, commit: shapeIdCommit("node_shapes", index), help: "prefix:Name, e.g. ex:RoomShape" }),
      n.id && termKind(n.id) === "class" ? h("div", { class: "notice small" }, "This shape has the IRI of the class ", h("b", { class: "mono", text: n.id }), ", so it also checks every instance of it.") : null,
      shapeTextSection(n),
      targetsSection(n, true),
      severityField(n),
      deactivatedField(n),
      h("div", { class: "section" },
        h("div", { class: "section-head" }, h("span", { class: "section-title", text: `Property constraints · ${members.length}` }),
          h("button", { type: "button", class: "link-btn", text: "+ Add", onclick: () => addPropertyShape(index) })),
        members.length ? members.map((pi) => {
          const ps = P.property_shapes[pi];
          return h("button", { type: "button", class: "dp-item", onclick: () => select({ kind: "ps", index: pi }) },
            h("span", { text: ps.path || "(no path)" }), h("span", { class: "muted", text: [countLabel(ps), ps.id ? "shared" : ps.datatype || ps.class.join(", ")].filter(Boolean).join(" · ") }));
        }) : h("div", { class: "empty", text: "None yet. Each one checks the values of one property." }),
        h("button", { type: "button", class: "link-btn wrap", text: "Reuse a shared shape…", onclick: () => reuseDialog(index) })),
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: "Delete node shape", onclick: deleteSelection })),
  ];
}

function psInspector(index) {
  const ps = P.property_shapes[index];
  const owner = ownerIndex(ps);
  const users = shapeUsers(index);
  const shared = !!ps.id;
  const text = ["pattern", "flags", "minLength", "maxLength", "hasValue"].some((c) => ps[c]) || ps.in.length;
  const field = (label, key, opts = {}) => textField(label, ps, key, { mono: true, placeholder: "—", ...opts });
  const sub = owner >= 0 ? h("div", { class: "insp-sub" }, "in ", h("button", { type: "button", class: "link-btn", text: P.node_shapes[owner].id, onclick: () => select({ kind: "ns", index: owner }) }), shared ? " · shared" : " · not shared")
    : users.length ? h("div", { class: "insp-sub" }, "used by ", users.flatMap(({ n, i }, k) => [k ? ", " : "", h("button", { type: "button", class: "link-btn", text: n.id, onclick: () => select({ kind: "ns", index: i }) })]))
      : h("div", { class: "insp-sub", text: shared ? "not used by a node shape yet" : "" });
  return [
    h("div", { class: "insp-head" }, h("div", { class: "insp-kind sh", text: shared ? "Shared property shape" : "Property constraint" }),
      h("div", { class: "insp-title", text: shared ? ps.id : ps.path || "(no path)" }), sub),
    h("div", { class: "insp-body" },
      resultsCallout("ps", index),
      shared ? textField("ID", ps, "id", { mono: true, commit: shapeIdCommit("property_shapes", index), help: "Node shapes list it by this id." }) : null,
      owner < 0 && (!shared || ps.shape) ? textField("Node shape", ps, "shape", { mono: true, list: "dl-nodeshapes", help: owner < 0 ? "The node shape this constraint belongs to." : null }) : null,
      field("Path", "path", { list: "dl-preds", placeholder: "ex:property", help: "The property whose values are checked." }),
      h("div", { class: "field" }, h("span", { class: "flabel", text: "How many values" }),
        // Committed on Enter / blur, so the summary below is rebuilt with the new counts.
        h("div", { class: "row2" }, field("Min count", "minCount", { f: "ps-min", placeholder: "0", commit: (v) => { ps.minCount = v; return ""; } }),
          field("Max count", "maxCount", { f: "ps-max", placeholder: "no limit", commit: (v) => { ps.maxCount = v; return ""; } })),
        h("div", { class: "help", text: countHelp(ps) })),
      h("div", { class: "section" }, h("span", { class: "section-title", text: "Values must be" }),
        field("Datatype", "datatype", { list: "dl-datatypes", placeholder: "e.g. xsd:string" }),
        chipsField("Instances of class", ps, "class", { f: "ps-class", list: "dl-classes", onChip: selectRef, placeholder: "add class…" }),
        h("div", { class: "field" }, h("label", { for: "f-ps-kind", text: "Node kind" }),
          h("select", { id: "f-ps-kind", "data-f": "ps-kind", value: ps.nodeKind, onchange: (ev) => mutate(() => { ps.nodeKind = ev.target.value; }) },
            h("option", { value: "", text: "any" }), NODE_KINDS.map(([v, label]) => h("option", { value: v, text: label })),
            ps.nodeKind && !NODE_KINDS.some(([v]) => v === ps.nodeKind) ? h("option", { value: ps.nodeKind, text: ps.nodeKind }) : null))),
      h("div", { class: "section" }, h("span", { class: "section-title", text: "Range" }),
        h("div", { class: "row2" }, SHAPE_RANGES.map(([c, label]) => field(label, c, { help: `sh:${c}` })))),
      partOpen(ps, "text", text) ? h("div", { class: "section" }, h("span", { class: "section-title", text: "Text and allowed values" }),
        h("div", { class: "row2" }, field("Pattern (regex)", "pattern", { placeholder: "^[A-Z]" }), field("Flags", "flags", { placeholder: "i" })),
        h("div", { class: "row2" }, field("Min length", "minLength", { placeholder: "0" }), field("Max length", "maxLength", { placeholder: "no limit" })),
        chipsField("Allowed values (sh:in)", ps, "in", { f: "ps-in", quoted: true, placeholder: "ex:red, \"text\", 3…", help: "Quote text: \"red\". Unquoted values are CURIEs or numbers." }),
        field("Required value (sh:hasValue)", "hasValue", { placeholder: "ex:value or \"text\"" }))
        : h("button", { type: "button", class: "disclosure", "aria-expanded": "false", onclick: () => togglePart(ps, "text") }, "Text, allowed values, required value", h("span", { "aria-hidden": "true", text: "▸" })),
      severityField(ps),
      deactivatedField(ps),
      shapeTextSection(ps),
      shared ? targetsSection(ps, false) : null,
      !shared ? h("div", { class: "callout" },
        h("span", {}, owner >= 0 ? ["Only ", h("b", { class: "mono", text: P.node_shapes[owner].id }), " uses this constraint."] : "This constraint has no node shape yet."),
        owner >= 0 ? h("button", { type: "button", class: "btn small", text: "Make shareable…", onclick: () => shareDialog(index) }) : null,
        owner >= 0 ? h("span", { class: "help", text: "Give it an id, then other node shapes can reuse it." }) : null) : null,
      h("button", { type: "button", class: "btn small danger", style: "align-self:flex-start", text: shared ? "Delete shared shape" : "Delete constraint", onclick: deleteSelection })),
  ];
}

function shapeIdError(v, sheet, index) {
  if (!v) return "An id is required.";
  const e = refError(v);
  if (e) return e[0].toUpperCase() + e.slice(1) + ".";
  const term = termKind(v);
  if (term && term !== "class") return `${v} is already used by a ${KIND_NAME[term]}.`;
  for (const sh of SHAPE_SHEETS) if (P[sh].some((t, i) => (sh !== sheet || i !== index) && t.id && sameRef(t.id, v))) return `${v} is already used by another shape.`;
  return "";
}
function shapeIdCommit(sheet, index) {
  return (v) => {
    const t = P[sheet][index];
    if (v === t.id) return "";
    const problem = shapeIdError(v, sheet, index);
    if (problem) return problem;
    renameShape(sheet, index, v);
    return "";
  };
}
/** Rename a shape and the references to it: inline constraints' `shape`, node shapes' `property` lists. */
function renameShape(sheet, index, newId) {
  const old = P[sheet][index].id;
  P[sheet][index].id = newId;
  if (!old) return;
  if (sheet === "node_shapes") { for (const ps of P.property_shapes) if (sameRef(ps.shape, old)) ps.shape = newId; }
  else for (const n of P.node_shapes) n.property = n.property.map((r) => (sameRef(r, old) ? newId : r));
}

function addNodeShape(targetClass) {
  const prefix = creationPrefix();
  if (!prefix) return;
  mutate(() => {
    const id = uniqueShapeId(`${prefix}:${targetClass ? pascal(localName(targetClass)) : "New"}Shape`);
    P.node_shapes.push(normRow({ id, targetClass: targetClass ? [targetClass] : [] }, "node_shapes"));
    sel = { kind: "ns", index: P.node_shapes.length - 1 };
    mainView = "shapes";
  });
  focusField("id", true);
}
function addPropertyShape(ni) {
  const n = P.node_shapes[ni];
  if (!n.id) { toast("Give the node shape an id first."); return; }
  mutate(() => {
    P.property_shapes.push(normRow({ shape: n.id }, "property_shapes"));
    sel = { kind: "ps", index: P.property_shapes.length - 1 };
    mainView = "shapes";
  });
  focusField("path");
}
function addSharedShape() {
  const prefix = creationPrefix();
  if (!prefix) return;
  mutate(() => {
    P.property_shapes.push(normRow({ id: uniqueShapeId(`${prefix}:NewPropertyShape`) }, "property_shapes"));
    sel = { kind: "ps", index: P.property_shapes.length - 1 };
    mainView = "shapes";
  });
  focusField("id", true);
}

/** A small modal form; onSubmit returns an error text to keep it open. */
function formDialog(title, fields, submitLabel, onSubmit) {
  const error = h("div", { class: "err", role: "alert", hidden: true });
  const dialog = h("dialog", { class: "property-dialog", "aria-label": title });
  const form = h("form", { onsubmit: (ev) => {
    ev.preventDefault();
    const problem = onSubmit();
    if (problem) { error.textContent = problem; error.hidden = false; return; }
    dialog.close();
  } }, h("h2", { text: title }), fields, error,
  h("div", { class: "property-dialog-actions" },
    h("button", { type: "button", class: "btn", text: "Cancel", onclick: () => dialog.close() }),
    h("button", { type: "submit", class: "btn primary", text: submitLabel })));
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

function shareDialog(pi) {
  const ps = P.property_shapes[pi];
  const prefix = defaultPrefix();
  const input = h("input", { id: "share-id", class: "mono", autocomplete: "off", spellcheck: "false",
    value: prefix ? uniqueShapeId(`${prefix}:${pascal(localName(ps.path) || "Property")}Shape`) : "" });
  formDialog("Make the constraint shareable", [
    h("div", { class: "field" }, h("label", { for: "share-id", text: "Property shape ID" }), input,
      h("div", { class: "help", text: "The constraint becomes a named sh:PropertyShape. Its node shape lists it by this id, and other node shapes can reuse it." })),
  ], "Make shareable", () => {
    const id = input.value.trim();
    const problem = shapeIdError(id, "property_shapes", pi);
    if (problem) return problem;
    const owner = ownerIndex(ps);
    mutate(() => {
      ps.id = id;
      if (owner >= 0 && !P.node_shapes[owner].property.some((r) => sameRef(r, id))) P.node_shapes[owner].property.push(id);
      ps.shape = "";
    });
    return "";
  });
  input.focus(); input.select();
}

function reuseDialog(ni) {
  const n = P.node_shapes[ni];
  if (!n.id) { toast("Give the node shape an id first."); return; }
  const members = new Set(shapeMembers(ni));
  const options = P.property_shapes.map((ps, i) => ({ ps, i })).filter(({ ps, i }) => ps.id && !members.has(i));
  if (!options.length) {
    toast(P.property_shapes.some((ps) => ps.id) ? `${n.id} already uses every shared property shape.`
      : "No shared property shapes yet. Select a constraint and use Make shareable…, or add one under Shared property shapes.");
    return;
  }
  const choice = h("select", { id: "reuse-id", class: "mono" }, options.map(({ ps }) => h("option", { value: ps.id, text: `${ps.id} — ${ps.path || "no path"} · ${countLabel(ps)}` })));
  formDialog(`Reuse a shared shape in ${n.id}`, [
    h("div", { class: "field" }, h("label", { for: "reuse-id", text: "Shared property shape" }), choice,
      h("div", { class: "help", text: "The node shape lists it in its property column; edits to the shared shape apply everywhere it is used." })),
  ], "Reuse", () => {
    mutate(() => { n.property.push(choice.value); sel = { kind: "ns", index: ni }; });
    return "";
  });
  choice.focus();
}

// ---- validation (POST /api/validate-shacl)

function openValidateDialog() {
  if (location.protocol === "file:") {
    toast("Validating data needs the local server:\n  uv run python scripts/gui-server.py", true);
    return;
  }
  if (!P.node_shapes.length && !P.property_shapes.length) { toast("Add a node shape first: there are no shapes to validate with.", true); return; }
  let chosen = shaclReport && shaclReport.text ? { name: shaclReport.fileName, text: shaclReport.text, format: shaclReport.format } : null;
  const fileInput = h("input", { type: "file", id: "validate-file", hidden: true, accept: ".ttl,.nt,.n3,.jsonld,.rdf,.owl,.xml" });
  const fileRow = h("div");
  const error = h("div", { class: "err", role: "alert", hidden: true });
  const showFile = () => {
    fileRow.replaceChildren(chosen ? h("div", { class: "file-row" }, h("span", { text: chosen.name }), h("span", { class: "help", text: chosen.format }),
      h("button", { type: "button", class: "x", "aria-label": "Remove file", text: "×", onclick: () => { chosen = null; showFile(); } })) : "");
  };
  const take = async (file) => {
    error.hidden = true;
    if (!file) return;
    if (!RDF_EXT.test(file.name)) { error.textContent = `${file.name} is not an RDF file (.ttl, .nt, .n3, .jsonld, .rdf, .owl, .xml).`; error.hidden = false; return; }
    if (file.size > 9.5 * 1024 * 1024) { error.textContent = `${file.name} is larger than the 10 MB the local server accepts.`; error.hidden = false; return; }
    chosen = { name: file.name, text: await file.text(), format: file.name.split(".").pop().toLowerCase() };
    showFile();
  };
  fileInput.addEventListener("change", () => take(fileInput.files[0]));
  const zone = h("label", { for: "validate-file", class: "drop-zone" },
    h("span", { text: "Drop a data file here, or " }, h("span", { class: "link-text", text: "choose a file" })),
    h("span", { class: "help", text: ".ttl · .nt · .n3 · .jsonld · .rdf · .owl · .xml — up to 10 MB" }), fileInput);
  zone.addEventListener("dragover", (ev) => { ev.preventDefault(); ev.stopPropagation(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (ev) => { ev.preventDefault(); ev.stopPropagation(); zone.classList.remove("over"); take(ev.dataTransfer.files[0]); });
  const include = h("input", { type: "checkbox", id: "validate-include", checked: includeOntology });
  const shapes = `${P.node_shapes.length} node shape${P.node_shapes.length === 1 ? "" : "s"} and ${P.property_shapes.length} property shape${P.property_shapes.length === 1 ? "" : "s"}`;
  const dialog = formDialog("Validate data with SHACL", [
    h("div", { class: "help", style: "font-size:13px", text: `Check an instance data file against the ${shapes} of this ontology.` }),
    zone, fileRow,
    h("label", { class: "char" }, include, h("span", {}, h("span", { class: "cname", text: "Add this ontology to the data" }),
      h("span", { class: "cdesc", text: "Recommended. Its sub-class axioms let a target class also reach instances of its sub-classes. Turn it off to check the file alone." }))),
    h("div", { class: "privacy", text: "The file goes only to the local server on this computer and is not saved in the project." }), error,
  ], "Validate", () => {
    if (!chosen) return "Choose a data file first.";
    includeOntology = include.checked;
    runValidation(chosen, include.checked);
    return "";
  });
  dialog.id = "validate-dialog";
  showFile();
}

async function runValidation(file, include) {
  const errors = problems.filter((p) => p.sev === "error");
  if (errors.length) {
    toast(`Fix ${errors.length} error${errors.length > 1 ? "s" : ""} first:\n${errors.slice(0, 3).map((e) => "• " + e.msg).join("\n")}`, true);
    $("problems-panel").hidden = false; renderProblemsPanel();
    return false;
  }
  const doc = docs[active], id = docId, key = projectKey();
  let data = {};
  try {
    const res = await fetch("api/validate-shacl", {
      method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS },
      body: JSON.stringify({ project: serialize(), data: file.text, format: file.format, includeOntology: include }),
    });
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      if (doc === docs[active] && docId === id) selectFromServerError(data.error || "");
      toast(`Validation failed: ${data.error || `HTTP ${res.status}`}`, true);
      return false;
    }
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}). Start it with: uv run python scripts/gui-server.py`, true);
    return false;
  }
  const report = { ...data, fileName: file.name, text: file.text, format: file.format, key, closed: false };
  if (doc === docs[active] && docId === id) {
    shaclReport = report;
    reportFilter = "all";
    mainView = "shapes";
    render();
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    toast(report.conforms ? `${file.name} conforms to the shapes.`
      : `${file.name}: ${plural(report.counts.Violation, "violation")}, ${plural(report.counts.Warning, "warning")}, ${report.counts.Info} info.`, !report.conforms);
  } else if (docs.includes(doc) && doc.docId === id) {
    doc.shaclReport = report;
  }
  return true;
}

// ---------------------------------------------------------------- selection & commands

function select(s, reveal) {
  sel = s;
  if (s && (s.kind === "ns" || s.kind === "ps")) mainView = "shapes";
  closeMenu();
  render();
  if (reveal) revealSelection();
}

function revealSelection() {
  let key = selectionKey();
  if (!key || !pos(key)) return;
  if (!visibleKeys.has(key)) {
    // Follow the selection with the focus; other filters are the user's choice.
    if (focus) { focus = { key, hops: focus.hops }; render(); }
    if (!visibleKeys.has(key)) { toast(`${nodeIndex[key] ? nodeIndex[key].id : key} is hidden by the view filters (Show all in the bar above).`); return; }
  }
  const b = boxOf(key);
  const r = canvas.getBoundingClientRect();
  const v = P.layout.viewport;
  const sx = b.cx * v.zoom + v.x, sy = b.cy * v.zoom + v.y;
  if (sx < 60 || sy < 60 || sx > r.width - 60 || sy > r.height - 60) {
    v.x = r.width / 2 - b.cx * v.zoom; v.y = r.height / 2 - b.cy * v.zoom;
    applyViewport();
  }
}

function addClass(at, opts = {}) {
  const prefix = creationPrefix();
  if (!prefix) return -1;
  const base = `${prefix}:${opts.name || "NewClass"}`;
  let index;
  mutate(() => {
    const id = uniqueId(base);
    P.classes.push(normRow({ id }, "classes"));
    index = P.classes.length - 1;
    const p = freeSpotNear(at || viewCenterWorld());
    P.layout.nodes[id] = { x: p.x - NODE_W / 2, y: p.y - 30 };
    sel = { kind: "class", index };
  });
  if (!opts.noFocus) focusField("id", true);
  return index;
}

function addObjectProperty(domain, range) {
  const prefix = creationPrefix();
  if (!prefix) return;
  mutate(() => {
    const id = uniqueId(`${prefix}:${range ? "has" + pascal(localName(range)) : "newProperty"}`);
    P.object_properties.push(normRow({ id, domain: domain ? [domain] : [], range: range ? [range] : [] }, "object_properties"));
    sel = { kind: "op", index: P.object_properties.length - 1 };
  });
  focusField("id", true);
}

function addDataProperty(domain) {
  const prefix = defaultPrefix();
  const action = h("select", { id: "dp-action" },
    h("option", { value: "create", text: "Create new" }),
    h("option", { value: "reuse", text: "Reuse existing" }));
  const input = h("input", { id: "dp-id", class: "mono", list: "dp-existing", autocomplete: "off",
    value: prefix ? uniqueId(`${prefix}:newAttribute`) : "", placeholder: "prefix:name or full URI" });
  const mode = h("select", { id: "dp-domain-mode" },
    h("option", { value: "union", text: "Union — any of these classes" }),
    h("option", { value: "intersection", text: "Intersection — all of these classes" }));
  const modeField = h("div", { class: "field", hidden: true },
    h("label", { for: "dp-domain-mode", text: "Domain combination" }), mode,
    h("div", { class: "help", text: "Applies to all domains of this shared property." }));
  const notice = h("div", { class: "help", role: "status" });
  const error = h("div", { class: "err", role: "alert", hidden: true });
  const existing = () => P.data_properties.findIndex((p) => sameRef(p.id, input.value.trim()));
  let lastMatch;
  const refresh = () => {
    const index = existing();
    const p = P.data_properties[index];
    const attaching = p && domain && !p.domain.some((d) => sameRef(d, domain));
    modeField.hidden = !(attaching && p.domain.length);
    if (lastMatch !== index) {
      // Preserve an existing multi-domain choice; otherwise offer a union for reuse.
      mode.value = p && p.domain.length > 1 ? p.domain_mode || "intersection" : "union";
      lastMatch = index;
    }
    notice.textContent = p ? `Reuse ${p.id}; its existing settings are preserved.`
      : action.value === "reuse" ? "Choose an existing data property from this project."
      : "An existing data-property URI will be reused automatically.";
    error.hidden = true;
  };
  input.addEventListener("input", refresh);
  action.addEventListener("change", () => {
    if (action.value === "reuse") input.value = "";
    refresh(); input.focus();
  });
  const dialog = h("dialog", { class: "property-dialog", "aria-labelledby": "dp-dialog-title" });
  const form = h("form", { onsubmit: (ev) => {
    ev.preventDefault();
    const id = input.value.trim();
    let problem = refError(id);
    let index = existing();
    if (!problem && index < 0) {
      if (TERM_SHEETS.some((sheet) => P[sheet].some((t) => sameRef(t.id, id)))) problem = `${id} is already used by another term.`;
      else if (action.value === "reuse") problem = "Choose an existing data property from this project.";
    }
    if (problem) { error.textContent = problem; error.hidden = false; return; }
    dialog.close();
    mutate(() => {
      if (index < 0) {
        P.data_properties.push(normRow({ id, domain: domain ? [domain] : [], range_datatype: "xsd:string" }, "data_properties"));
        index = P.data_properties.length - 1;
      } else {
        const p = P.data_properties[index];
        if (domain && !p.domain.some((d) => sameRef(d, domain))) {
          if (p.domain.length) p.domain_mode = mode.value;
          p.domain.push(domain);
        }
      }
      sel = { kind: "dp", index };
    });
    focusField("id", false);
  } },
  h("h2", { id: "dp-dialog-title", text: "Add data property" }),
  h("div", { class: "field" }, h("label", { for: "dp-action", text: "Action" }), action),
  h("div", { class: "field" }, h("label", { for: "dp-id", text: "Property ID" }), input),
  h("datalist", { id: "dp-existing" }, P.data_properties.map((p) => h("option", { value: p.id }))),
  notice, modeField, error,
  h("div", { class: "property-dialog-actions" },
    h("button", { type: "button", class: "btn", text: "Cancel", onclick: () => dialog.close() }),
    h("button", { type: "submit", class: "btn", text: "Add property" })));
  dialog.append(form);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  refresh();
  dialog.showModal();
  input.focus(); input.select();
}

function deleteSelection() {
  if (!sel || sel.kind === "ext") return;
  const s = sel;
  let removed = 0, label = "", shapeDeleted = false;
  mutate(() => {
    if (s.kind === "class" || s.kind === "op" || s.kind === "dp" || s.kind === "ap" || s.kind === "datatype") {
      const sheet = KIND_SHEET[s.kind];
      const id = P[sheet][s.index].id;
      label = id || "term";
      P[sheet].splice(s.index, 1);
      if (id && !P[sheet].some((t) => t.id === id)) {
        // Drop references so the term does not linger as an external node or a dangling id.
        removed = usages(id).length;
        const is = (v) => sameRef(v, id);
        const drop = (list) => list.filter((v) => !is(v));
        for (const c of P.classes) { c.parent = drop(c.parent); c.equivalentTo = drop(c.equivalentTo); c.disjointWith = drop(c.disjointWith); }
        // A deleted union member leaves the rest of the union; a restriction left without a value goes.
        const dropUnion = (v) => drop(unionParts(v)).join("; ");
        for (const r of P.restrictions) {
          if (restrictionValues(r).length > 1) r.value = dropUnion(r.value);
          if (unionParts(r.onClass).length > 1) r.onClass = dropUnion(r.onClass);
          r.onDataRange = dropUnion(r.onDataRange);
        }
        P.restrictions = P.restrictions.filter((r) => ![r.class_id, r.property, r.value, r.onClass].some(is));
        for (const p of [...P.object_properties, ...P.data_properties]) {
          p.domain = drop(p.domain); p.parent = drop(p.parent);
          p.equivalentTo = drop(p.equivalentTo); p.disjointWith = drop(p.disjointWith);
          if (p.range) p.range = drop(p.range);
          if (p.range_datatype) p.range_datatype = dropUnion(p.range_datatype);
          if (is(p.inverseOf)) p.inverseOf = "";
          if (p.chains) p.chains = p.chains.filter((ch) => !chainLinks(ch).some(is));
        }
        for (const ap of P.annotation_properties) ap.parent = drop(ap.parent);
        for (const t of [...P.node_shapes, ...P.property_shapes]) {
          for (const c of ["targetClass", "targetSubjectsOf", "targetObjectsOf"]) t[c] = drop(t[c]);
          if (t.class) t.class = drop(t.class);
          if (is(t.datatype)) t.datatype = "";
        }
        for (const t of annotatedRows()) {
          t.seeAlso = drop(t.seeAlso);
          t.annotations = t.annotations.filter((e) => { const i = e.indexOf("="); return !(i > 0 && (is(e.slice(0, i).trim()) || is(e.slice(i + 1).trim()))); });
        }
        delete P.layout.nodes[s.kind === "op" ? `prop:${id}` : id];
      }
      sel = null;
    } else if (s.kind === "sub") {
      const c = P.classes[s.index];
      c.parent = c.parent.filter((v) => v !== s.parent);
      sel = { kind: "class", index: s.index };
    } else if (s.kind === "eq") {
      // Equivalence is symmetric: drop it from both classes.
      const c = P.classes[s.index];
      c.equivalentTo = c.equivalentTo.filter((v) => v !== s.other);
      const o = P.classes[classIndexOf(s.other)];
      if (o) o.equivalentTo = o.equivalentTo.filter((v) => v !== c.id);
      sel = { kind: "class", index: s.index };
    } else if (s.kind === "rs") {
      const ci = restrictionClassIndex(s.r);
      P.restrictions.splice(s.r, 1);
      sel = ci >= 0 ? { kind: "class", index: ci } : null;
    } else if (s.kind === "ns") {
      const n = P.node_shapes[s.index];
      label = n.id || "the node shape";
      P.node_shapes.splice(s.index, 1);
      // Its inline constraints go with it; shared ones stay for other node shapes.
      if (n.id && !P.node_shapes.some((o) => sameRef(o.id, n.id))) {
        const before = P.property_shapes.length;
        P.property_shapes = P.property_shapes.filter((ps) => !(ps.shape && sameRef(ps.shape, n.id) && !ps.id));
        removed = before - P.property_shapes.length;
        for (const ps of P.property_shapes) if (ps.shape && sameRef(ps.shape, n.id)) ps.shape = "";
      }
      shapeDeleted = true;
      sel = null;
    } else if (s.kind === "ps") {
      const ps = P.property_shapes[s.index];
      const owner = ownerIndex(ps);
      P.property_shapes.splice(s.index, 1);
      if (ps.id && !P.property_shapes.some((o) => sameRef(o.id, ps.id))) {
        for (const n of P.node_shapes) n.property = n.property.filter((r) => !sameRef(r, ps.id));
      }
      sel = owner >= 0 ? { kind: "ns", index: owner } : null;
    }
  });
  if (shapeDeleted && removed) toast(`Deleted ${label} and its ${removed} property constraint${removed > 1 ? "s" : ""}. Ctrl+Z to undo.`);
  else if (removed) toast(`Deleted ${label} and ${removed} reference${removed > 1 ? "s" : ""} to it. Ctrl+Z to undo.`);
}

// ---------------------------------------------------------------- connect menu

function openConnectMenu(fromKey, toKey, clientX, clientY, dropWorld) {
  const from = nodeIndex[fromKey];
  const target = toKey ? nodeIndex[toKey] : null;
  const r = canvas.getBoundingClientRect();
  const fromName = localName(from.id) || "(no id)";
  const toName = target ? localName(target.id) : "new class";
  const fromTerm = from.kind === "ext" && importedTerm(from.id);
  const extClass = !fromTerm || fromTerm.kind === "class";
  if (!extClass) { toast(`${from.id} is an imported ${IMPORTED_KIND_NAME[fromTerm.kind] || KIND_NAME[fromTerm.kind] || "term"}, not a class.`); return; }
  const run = (action) => {
    closeMenu();
    if (from.kind === "ext" && action !== "op") { toast("Only new object properties can start from a class defined elsewhere."); return; }
    if (from.kind !== "class" && from.kind !== "ext") { toast("Connections start from a class defined in this ontology."); return; }
    let toId = target && target.id;
    if (!target) {
      // Dropped on empty canvas: create the target class first.
      const idx = addClass({ x: dropWorld.x + NODE_W / 2, y: dropWorld.y + 30 }, { noFocus: true });
      if (idx < 0) return;
      toId = P.classes[idx].id;
    }
    if (action === "op") { addObjectProperty(from.id, toId); return; }
    const c = P.classes[from.index];
    if (action === "sub") {
      if (toId === c.id) { toast("A class cannot be a sub-class of itself."); return; }
      mutate(() => { if (!c.parent.includes(toId)) c.parent.push(toId); sel = { kind: "sub", index: from.index, parent: toId }; });
    } else if (action === "rs") {
      const guess = P.object_properties.find((p) => p.domain.includes(c.id) && p.range.includes(toId));
      addRestriction(c.id, { property: guess ? guess.id : "", value: toId });
    } else if (action === "eq") {
      if (toId === c.id) { toast("A class is always equivalent to itself."); return; }
      mutate(() => { if (!c.equivalentTo.includes(toId)) c.equivalentTo.push(toId); sel = { kind: "eq", index: from.index, other: toId }; });
    } else if (action === "dj") {
      if (toId === c.id) { toast("A class cannot be disjoint with itself."); return; }
      mutate(() => { if (!c.disjointWith.includes(toId)) c.disjointWith.push(toId); sel = { kind: "class", index: from.index }; });
    }
  };
  const items = [
    ["op", "New object property", "P", '<path d="M0 4h15" class="lg-op"/><path d="M14 0l7 4-7 4z" class="mk-op"/>'],
    ["sub", "Sub-class of", "S", '<path d="M0 4h15" class="lg-sub"/><path d="M14 0.5l7 3.5-7 3.5z" class="mk-sub"/>'],
    ["rs", "Restriction…", "R", '<path d="M0 4h15" class="lg-rs"/><path d="M14 0l7 4-7 4z" class="mk-rs"/>'],
    ["eq", "Equivalent to", "E", '<path d="M0 2.5h21M0 5.5h21" class="lg-eq"/>'],
    ["dj", "Disjoint with", "D", '<path d="M0 4h20" stroke="#8A94A0" stroke-width="1.4"/><path d="M8 0l-4 8M16 0l-4 8" stroke="#8A94A0"/>'],
  ].filter(([a]) => !(toKey === fromKey && (a === "sub" || a === "dj" || a === "eq")) && (from.kind !== "ext" || a === "op"));
  menuEl.replaceChildren(h("div", { class: "menu-head", text: `${fromName} → ${toName}` }),
    ...items.map(([a, label, key, icon]) => {
      const b = h("button", { type: "button", class: "menu-item", role: "menuitem", "data-key": key.toLowerCase(), onclick: () => run(a) });
      b.innerHTML = `<svg width="22" height="8" aria-hidden="true">${icon}</svg>`;
      b.append(label, h("kbd", { text: key }));
      return b;
    }));
  menuEl.hidden = false;
  const x = Math.min(clientX - r.left + 12, r.width - 250), y = Math.min(clientY - r.top + 4, r.height - 210);
  menuEl.style.left = `${Math.max(8, x)}px`;
  menuEl.style.top = `${Math.max(8, y)}px`;
  menuEl.querySelector(".menu-item").focus();
}
function closeMenu() { menuEl.hidden = true; }
menuEl.addEventListener("keydown", (ev) => {
  const b = menuEl.querySelector(`[data-key="${ev.key.toLowerCase()}"]`);
  if (b) { ev.preventDefault(); b.click(); }
  else if (ev.key === "Escape") { closeMenu(); canvas.focus(); }
  else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    ev.preventDefault();
    const items = [...menuEl.querySelectorAll(".menu-item")];
    const i = items.indexOf(document.activeElement);
    items[(i + (ev.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
  }
});

// ---------------------------------------------------------------- canvas pointer interaction

canvas.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0 || menuEl.contains(ev.target) || ev.target.closest(".toolbar, .zoombar, .legend, .viewbar, .metrics")) return;
  const collapse = ev.target.closest("[data-collapse]");
  if (collapse) {
    const key = collapse.dataset.collapse;
    setView((v) => { v.collapsed = v.collapsed.includes(key) ? v.collapsed.filter((k) => k !== key) : [...v.collapsed, key]; });
    return;
  }
  closeMenu();
  const handle = ev.target.closest("[data-handle]");
  const edge = ev.target.closest("[data-edge]");
  const row = ev.target.closest("[data-select]");
  const addDp = ev.target.closest("[data-add-dp]");
  const node = ev.target.closest("[data-node]");
  canvas.focus({ preventScroll: true });
  if (handle) {
    drag = { type: "connect", from: handle.dataset.handle };
  } else if (edge) {
    select(JSON.parse(edge.dataset.edge));
    return;
  } else if (addDp) {
    addDataProperty(addDp.dataset.addDp);
    return;
  } else if (row) {
    const [kind, a] = row.dataset.select.split(":");
    select(kind === "dp" ? { kind, index: +a } : { kind: "rs", r: +a });
    return;
  } else if (node) {
    const key = node.dataset.node;
    const n = nodeIndex[key];
    const s = n.kind === "ext" ? { kind: "ext", id: n.id } : n.kind === "hub" ? { kind: "op", index: n.index } : { kind: "class", index: n.index };
    const p = pos(key);
    drag = { type: "node", key, sx: ev.clientX, sy: ev.clientY, ox: p.x, oy: p.y, before: snapshot(), moved: false, sel: s };
    if (!nodeSelected(n)) select(s);
  } else {
    const v = P.layout.viewport;
    drag = { type: "pan", sx: ev.clientX, sy: ev.clientY, ox: v.x, oy: v.y, moved: false };
  }
  canvas.setPointerCapture(ev.pointerId);
});

canvas.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  const v = P.layout.viewport;
  if (drag.type === "pan") {
    const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    canvas.classList.add("panning");
    v.x = drag.ox + dx; v.y = drag.oy + dy;
    applyViewport();
  } else if (drag.type === "node") {
    const dx = (ev.clientX - drag.sx) / v.zoom, dy = (ev.clientY - drag.sy) / v.zoom;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    P.layout.nodes[drag.key] = { x: drag.ox + dx, y: drag.oy + dy };
    const el = nodesEl.querySelector(`[data-node="${CSS.escape(drag.key)}"]`);
    if (el) { el.style.left = `${drag.ox + dx}px`; el.style.top = `${drag.oy + dy}px`; }
    renderEdges();
  } else if (drag.type === "connect") {
    const a = boxOf(drag.from);
    const p = toWorld(ev.clientX, ev.clientY);
    tempEdge.setAttribute("d", `M${a.x + a.w} ${a.y + 30} L${p.x} ${p.y}`);
    const over = document.elementFromPoint(ev.clientX, ev.clientY);
    const target = over && over.closest("[data-node]:not(.hub)");
    for (const el of nodesEl.querySelectorAll(".drop-target")) el.classList.remove("drop-target");
    if (target) target.classList.add("drop-target");
    drag.to = target ? target.dataset.node : null;
    drag.at = p;
  }
});

function endDrag(ev) {
  if (!drag) return;
  const d = drag;
  drag = null;
  canvas.classList.remove("panning");
  if (d.type === "pan") {
    if (d.moved) setDirty(true); else if (sel) select(null);
  } else if (d.type === "node") {
    if (d.moved) afterChange(d.before);
  } else if (d.type === "connect") {
    tempEdge.setAttribute("d", "");
    for (const el of nodesEl.querySelectorAll(".drop-target")) el.classList.remove("drop-target");
    if (ev.type === "pointerup" && d.at) openConnectMenu(d.from, d.to, ev.clientX, ev.clientY, d.at);
  }
}
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);

canvas.addEventListener("dblclick", (ev) => {
  ev.preventDefault();
  if (ev.target.closest("[data-node], [data-edge], .toolbar, .zoombar, .menu, .legend, .viewbar, .metrics")) {
    if (ev.target.closest("[data-node]")) focusField(sel && sel.kind === "class" ? "label_en" : "id", true);
    return;
  }
  addClass(toWorld(ev.clientX, ev.clientY));
});

canvas.addEventListener("wheel", (ev) => {
  if (ev.target.closest(".metrics")) return;  // let the open metrics card scroll
  ev.preventDefault();
  const v = P.layout.viewport;
  if (ev.ctrlKey || ev.metaKey) {
    const r = canvas.getBoundingClientRect();
    zoomAt(v.zoom * Math.exp(-ev.deltaY * 0.0025), ev.clientX - r.left, ev.clientY - r.top);
  } else {
    v.x -= ev.deltaX; v.y -= ev.deltaY;
    applyViewport();
  }
}, { passive: false });

function zoomAt(z, sx, sy) {
  const v = P.layout.viewport;
  z = Math.min(2.5, Math.max(0.15, z));
  v.x = sx - ((sx - v.x) * z) / v.zoom;
  v.y = sy - ((sy - v.y) * z) / v.zoom;
  v.zoom = z;
  applyViewport();
}
function zoomBy(f) { const r = canvas.getBoundingClientRect(); zoomAt(P.layout.viewport.zoom * f, r.width / 2, r.height / 2); }

function fit() {
  const keys = [...visibleKeys].filter((k) => nodeIndex[k]);
  if (!keys.length) return;
  const boxes = keys.map(boxOf);
  const x0 = Math.min(...boxes.map((b) => b.x)) - 60, y0 = Math.min(...boxes.map((b) => b.y)) - 100;
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 60, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 80;
  const r = canvas.getBoundingClientRect();
  const z = Math.min(1.2, Math.max(0.15, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
  P.layout.viewport = { zoom: z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: (r.height - (y1 - y0) * z) / 2 - y0 * z };
  applyViewport();
}

// ---------------------------------------------------------------- files

/** Replace the active project (its draft is dropped with it). */
function loadProject(raw, name, handle) {
  const p = normalize(raw);
  if (docId) removeDraft(docId);
  docId = newId();  // pending saves and requests check it, so they ignore the replaced project
  P = p;
  sel = null; focus = null; undoStack = []; redoStack = []; importNotes = []; fieldBefore = null; shaclReport = null;
  fileName = name || ""; fileHandle = handle || null;
  dirty = false; savedLabel = name ? `Opened ${name}` : "";
  imports = { key: null, status: "idle", entries: [], terms: new Map(), message: "" };
  resetViewCaches();
  const hadLayout = Object.keys(p.layout.nodes).length > 0;
  render();
  if (!hadLayout) { autoLayout(buildNodes().nodes); render(); fit(); }
}

// ---------------------------------------------------------------- open projects (tabs)

/** The per-project variables, to keep while another project is shown. */
function captureDoc() {
  return { docId, P, sel, focus, undoStack, redoStack, dirty, edits, fileHandle, fileName, savedLabel, importNotes, imports, importsGen, shaclReport };
}
function resetViewCaches() {
  nodeSizes = {}; nodeIndex = {}; visibleKeys = new Set(); nsCache = { key: null, ns: null }; drag = null;
}
/** Store the active project before another one is shown. */
function leaveDoc() {
  if (active < 0) return;
  if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();  // commits the field
  flushDraft();
  closeMenu();
  clearTimeout(importsTimer);
  // A request not sent yet is cancelled: ask again when the project is shown.
  if (imports.status === "loading") imports = { ...imports, key: null };
  Object.assign(docs[active], captureDoc());
}
function enterDoc(i) {
  active = i;
  ({ docId, P, sel, focus, undoStack, redoStack, dirty, edits, fileHandle, fileName, savedLabel, importNotes, imports, importsGen } = docs[i]);
  shaclReport = docs[i].shaclReport || null;
  reportFilter = "all";
  fieldBefore = null;
  resetViewCaches();
  render();
}
function switchTo(i) {
  if (i === active || !docs[i]) return;
  leaveDoc();
  enterDoc(i);
}
function docAt(i) { return i === active ? captureDoc() : docs[i]; }
function isBlankDoc(d) {
  const p = d.P;
  return !d.dirty && !d.fileName && !d.undoStack.length && !d.importNotes.length &&
    TERM_SHEETS.every((s) => !p[s].length) && !p.restrictions.length && SHAPE_SHEETS.every((s) => !p[s].length);
}
function docLabel(d) { return d.fileName || d.P.metadata.title || "Untitled"; }

/**
 * Open a project in a new tab (or in place of an empty, unchanged "Untitled"
 * tab). restored: a draft {docId, ...} to continue, which stays unsaved.
 */
function openDoc(raw, name, handle, restored) {
  normalize(raw);  // throws before any tab changes when the project is invalid
  if (active >= 0) leaveDoc();
  if (active >= 0 && isBlankDoc(docs[active])) docs[active] = {};  // a new object: work pending for the blank tab is dropped
  else { docs.push({}); active = docs.length - 1; }
  docId = null;  // loading gives a new id and must not remove another project's draft
  loadProject(raw, name, handle);
  if (restored) { docId = restored.docId; setDirty(true); }
}
function closeDoc(i) {
  const d = docAt(i);
  if (!d) return;
  if (d.dirty && !confirm(`Close ${docLabel(d)} and discard its unsaved changes?`)) return;
  removeDraft(d.docId);
  if (i !== active) {
    docs.splice(i, 1);
    if (i < active) active--;
    renderTabs();
    return;
  }
  clearTimeout(importsTimer);
  docs.splice(i, 1);
  active = -1;
  docId = null;
  if (docs.length) enterDoc(Math.min(i, docs.length - 1));
  else openDoc(emptyProject(), "");
}
/** The tab already showing this file, if the browser can tell (file handles only). */
async function tabOfHandle(handle) {
  for (let i = 0; i < docs.length; i++) {
    const other = docAt(i).fileHandle;
    try { if (other && await other.isSameEntry(handle)) return i; } catch { /* not comparable */ }
  }
  return -1;
}

function renderTabs() {
  const strip = $("tabs");
  if (!strip || active < 0) return;
  strip.replaceChildren(...docs.map((_, i) => {
    const d = docAt(i);
    return h("div", { class: `tab${i === active ? " active" : ""}`, role: "tab", "aria-selected": String(i === active), "data-tab": i,
      title: d.fileName || "Not saved yet", onclick: () => switchTo(i) },
    h("span", { class: "tab-name", text: docLabel(d) }),
    d.dirty ? h("span", { class: "tab-dirty", "aria-label": "unsaved changes", title: "Unsaved changes" }) : null,
    h("button", { type: "button", class: "tab-close", "aria-label": `Close ${docLabel(d)}`, title: "Close",
      onclick: (ev) => { ev.stopPropagation(); closeDoc(i); } }, "×"));
  }), h("button", { type: "button", class: "tab-add", id: "tab-add", "aria-label": "New tab", title: "New ontology or open a file",
    onclick: (ev) => toggleTabMenu(ev.currentTarget) }, "+"));
}
function toggleTabMenu(anchor) {
  const old = $("tab-menu");
  if (old) { old.remove(); return; }
  const item = (label, fn) => h("button", { type: "button", onclick: () => { menu.remove(); fn(); } }, label);
  const menu = h("div", { id: "tab-menu", class: "tab-menu", role: "menu" },
    item("New ontology", () => openDoc(emptyProject(), "")), item("Open file…", openFile));
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${r.left}px`;
  menu.style.top = `${r.bottom + 4}px`;
  document.body.append(menu);
}
document.addEventListener("pointerdown", (ev) => {
  const menu = $("tab-menu");
  if (menu && !menu.contains(ev.target) && ev.target.id !== "tab-add") menu.remove();
});

async function openFile() {
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: [
        { description: "Ontology JSON", accept: { "application/json": [".json"] } },
        { description: "RDF / OWL (import)", accept: { "text/turtle": [".ttl", ".owl", ".rdf", ".xml", ".nt", ".n3", ".jsonld"] } },
      ] });
      const open = await tabOfHandle(handle);
      if (open >= 0) { switchTo(open); toast(`${handle.name} is already open.`); return; }
      const file = await handle.getFile();
      readFile(file, handle);
    } catch (e) { if (e.name !== "AbortError") toast(e.message, true); }
  } else {
    $("file-input").click();
  }
}
const RDF_EXT = /\.(ttl|owl|rdf|xml|nt|n3|jsonld)$/i;
let importNotes = [];   // triples the server could not map when importing TTL/OWL

function readFile(file, handle) {
  if (RDF_EXT.test(file.name)) { importRdf(file); return; }
  file.text().then((text) => {
    if (!handle && docs.some((_, i) => docAt(i).fileName === file.name)) toast(`Another tab also has ${file.name} open.`);
    try { openDoc(JSON.parse(text), file.name, handle); toast(`Opened ${file.name}`); }
    catch (e) { toast(`Could not open ${file.name}: ${e.message}`, true); }
  });
}

/** TTL/OWL is converted to a project by the generator's importer on the local server. */
async function importRdf(file) {
  if (location.protocol === "file:") {
    toast("Importing TTL/OWL needs the local server:\n  uv run python scripts/gui-server.py\nor convert it with the generator CLI to .json first.", true);
    return;
  }
  const ext = file.name.split(".").pop().toLowerCase();
  try {
    const res = await fetch(`api/import?format=${encodeURIComponent(ext)}`, {
      method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8", ...API_HEADERS }, body: await file.text(),
    });
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) { toast(`Could not import ${file.name}: ${data.error || "HTTP " + res.status}`, true); return; }
    // Saving must not overwrite the RDF source: start a new JSON file.
    openDoc(data.project, file.name.replace(RDF_EXT, ".json"), null);
    importNotes = data.warnings || [];
    setDirty(true);
    render();
    toast(importNotes.length
      ? `Imported ${file.name}. ${importNotes.length} note${importNotes.length > 1 ? "s" : ""} about triples that were not imported — see the status bar.`
      : `Imported ${file.name}.`, importNotes.length > 0);
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}).`, true);
  }
}

async function saveFile(saveAs) {
  const text = JSON.stringify(serialize(), null, 2) + "\n";
  const suggested = fileName || `${P.metadata.defaultPrefix || "ontology"}.json`;
  const doc = docs[active], id = docId, before = edits;
  let handle = fileHandle, name;
  try {
    if (window.showSaveFilePicker) {
      if (!handle || saveAs) {
        handle = await window.showSaveFilePicker({ suggestedName: suggested, types: [{ description: "Ontology JSON", accept: { "application/json": [".json"] } }] });
      }
      const w = await handle.createWritable();
      await w.write(text); await w.close();
      name = handle.name;
    } else {
      download(text, suggested, "application/json");
      name = suggested;
    }
    const saved = { fileHandle: handle, fileName: name,
      savedLabel: `Saved ${name} ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` };
    if (doc === docs[active] && docId === id) {
      ({ fileHandle, fileName, savedLabel } = saved);
      // Changes made while the file was written are not in it: they stay unsaved, with their draft.
      if (edits === before) { dirty = false; removeDraft(id); } else scheduleDraft();
      renderSaveStatus();
    } else if (docs.includes(doc) && doc.docId === id) {
      Object.assign(doc, saved);
      if (doc.edits === before) { doc.dirty = false; removeDraft(id); }
      renderTabs();
    }
  } catch (e) {
    if (e.name !== "AbortError") toast(`Save failed: ${e.message}`, true);
  }
}

function download(content, name, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportTtl() {
  const errors = problems.filter((p) => p.sev === "error");
  if (errors.length) {
    toast(`Fix ${errors.length} error${errors.length > 1 ? "s" : ""} first:\n${errors.slice(0, 3).map((e) => "• " + e.msg).join("\n")}`, true);
    $("problems-panel").hidden = false; renderProblemsPanel();
    return;
  }
  if (location.protocol === "file:") {
    toast("Export TTL needs the local server:\n  uv run python scripts/gui-server.py\nthen open http://127.0.0.1:8765 — or save the JSON and run the generator CLI on it.", true);
    return;
  }
  const doc = docs[active], id = docId, name = `${(fileName || P.metadata.defaultPrefix || "ontology").replace(/\.json$/i, "")}.ttl`;
  try {
    const res = await fetch("api/ttl", { method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS }, body: JSON.stringify(serialize()) });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      if (doc === docs[active] && docId === id) selectFromServerError(msg);  // the row is in that project
      toast(`Generator error: ${msg}`, true);
      return;
    }
    const ttl = await res.text();
    download(ttl, name, "text/turtle");
    let warnings = [];
    try { warnings = JSON.parse(res.headers.get("X-Ontology-Warnings") || "[]"); } catch { /* header missing */ }
    toast(warnings.length
      ? `Exported Turtle with ${warnings.length} OWL 2 DL warning${warnings.length > 1 ? "s" : ""}:\n${warnings.slice(0, 3).map((w) => "• " + w).join("\n")}`
      : "Exported Turtle.");
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}). Start it with: uv run python scripts/gui-server.py`, true);
  }
}

/** Export all non-empty open projects and their local import catalog as one ZIP. */
async function exportBundle() {
  if (location.protocol === "file:") {
    toast("Export bundle needs the local server: uv run python scripts/gui-server.py", true);
    return;
  }
  if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();
  const projects = docs.map((_, i) => docAt(i)).filter((doc) => !isBlankDoc(doc))
    .map((doc) => ({ name: doc.fileName || `${doc.P.metadata.defaultPrefix || "ontology"}.json`, project: serialize(doc.P) }));
  if (projects.length < 2) {
    toast("Open at least two non-empty ontology tabs to export a bundle.", true);
    return;
  }
  try {
    const res = await fetch("api/bundle", {
      method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS },
      body: JSON.stringify({ projects }),
    });
    if (!res.ok) {
      let data = {};
      try { data = await res.json(); } catch { /* not JSON */ }
      toast(`Bundle export failed: ${data.error || `HTTP ${res.status}`}`, true);
      return;
    }
    download(await res.blob(), "ontology-bundle.zip", "application/zip");
    let warnings = [];
    try { warnings = JSON.parse(res.headers.get("X-Ontology-Warnings") || "[]"); } catch { /* header missing */ }
    toast(warnings.length ? `Exported ${projects.length} ontologies with ${warnings.length} warning${warnings.length === 1 ? "" : "s"}:\n${warnings.slice(0, 3).join("\n")}`
      : `Exported ${projects.length} ontologies and their local import catalog.`);
  } catch (e) {
    toast(`Could not export ontology bundle: ${e.message}`, true);
  }
}

/** Server errors look like "classes row 3: ..."; jump to that row. */
function selectFromServerError(msg) {
  const m = msg.match(/^(classes|object_properties|data_properties|restrictions|node_shapes|property_shapes) row (\d+)/);
  if (m && m[1] === "restrictions") { const ri = restrictionIndexOfRow(+m[2]); if (ri >= 0) select({ kind: "rs", r: ri }, true); }
  else if (m && SHAPE_SHEETS.includes(m[1])) { if (P[m[1]][+m[2] - 1]) select({ kind: m[1] === "node_shapes" ? "ns" : "ps", index: +m[2] - 1 }); }
  else if (m && P[m[1]][+m[2] - 1]) select({ kind: SHEET_KIND[m[1]], index: +m[2] - 1 }, true);
  else if (/^metadata/.test(msg)) select(null);
}

let toastTimer = null;
function toast(msg, isError) {
  const t = $("toast");
  t.textContent = msg;
  t.className = `toast${isError ? " error" : ""}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 7000 : 2600);
}

// ---------------------------------------------------------------- wiring

$("undo-btn").onclick = undo;
$("redo-btn").onclick = redo;
$("open-btn").onclick = openFile;
$("save-btn").onclick = (ev) => saveFile(ev.shiftKey);
$("ttl-btn").onclick = exportTtl;
$("bundle-btn").onclick = exportBundle;
$("new-btn").onclick = () => openDoc(emptyProject(), "");
$("ontology-btn").onclick = () => select(null);
$("view-canvas").onclick = () => setMainView("canvas");
$("view-shapes").onclick = () => setMainView("shapes");
$("file-input").onchange = (ev) => { const f = ev.target.files[0]; if (f) readFile(f, null); ev.target.value = ""; };
$("search").oninput = () => renderSidebar(buildNodes().nodes);
{
  const lists = $("term-lists");
  const clearMarks = () => { for (const el of lists.querySelectorAll(".drop-into")) el.classList.remove("drop-into"); };
  lists.addEventListener("dragstart", (ev) => {
    const el = ev.target.closest("[data-sheet]");
    if (!el) return;
    dragTerm = { sheet: el.dataset.sheet, index: +el.dataset.index, shownParent: el.dataset.shownParent || "" };
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", P[dragTerm.sheet][dragTerm.index].id || "");
  });
  lists.addEventListener("dragover", (ev) => {
    const t = sidebarDropTarget(ev);
    clearMarks();
    if (!t) return;
    ev.preventDefault();
    t.el.classList.add("drop-into");
  });
  lists.addEventListener("drop", (ev) => {
    const t = sidebarDropTarget(ev);
    clearMarks();
    if (!t) return;
    ev.preventDefault();
    reparent(t, ev.altKey || ev.ctrlKey || ev.metaKey);
    dragTerm = null;
  });
  lists.addEventListener("dragend", () => { dragTerm = null; clearMarks(); });
}
$("tool-add").onclick = () => addClass();
$("tool-op").onclick = () => addObjectProperty();
$("tool-focus").onclick = toggleFocus;
$("tool-layout").onclick = () => { mutate(() => autoLayout(buildNodes().nodes)); fit(); };
$("zoom-in").onclick = () => zoomBy(1.2);
$("zoom-out").onclick = () => zoomBy(1 / 1.2);
$("zoom-fit").onclick = fit;
$("problems-btn").onclick = () => { const p = $("problems-panel"); p.hidden = !p.hidden; if (!p.hidden) renderProblemsPanel(); };

document.addEventListener("pointerdown", (ev) => {
  const p = $("problems-panel");
  if (!p.hidden && !p.contains(ev.target) && !$("problems-btn").contains(ev.target)) p.hidden = true;
});

document.addEventListener("keydown", (ev) => {
  if (ev.target.closest && ev.target.closest("dialog")) return;
  const mod = ev.ctrlKey || ev.metaKey;
  const typing = ev.target.closest && ev.target.closest("input, textarea, select");
  if (mod && ev.key.toLowerCase() === "s") { ev.preventDefault(); saveFile(ev.shiftKey); return; }
  if (mod && ev.key.toLowerCase() === "o") { ev.preventDefault(); openFile(); return; }
  // Alt+PageDown / Alt+PageUp: the browser keeps Ctrl+PageDown for its own tabs.
  if (ev.altKey && !mod && (ev.key === "PageDown" || ev.key === "PageUp") && docs.length > 1) {
    ev.preventDefault();
    switchTo((active + (ev.key === "PageDown" ? 1 : docs.length - 1)) % docs.length);
    return;
  }
  if (typing) {
    if (ev.key === "Escape") ev.target.blur();
    return;
  }
  if (mod && ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
  if (mod && ev.key.toLowerCase() === "y") { ev.preventDefault(); redo(); return; }
  if (mod) return;
  if (ev.key === "Escape") { closeMenu(); $("problems-panel").hidden = true; if (sel) select(null); }
  else if (ev.key === "Delete" || ev.key === "Backspace") { if (sel && !menuEl.contains(ev.target)) { ev.preventDefault(); deleteSelection(); } }
  else if (!menuEl.contains(ev.target) && mainView === "canvas") {
    if (ev.key === "a" || ev.key === "A") addClass();
    else if (ev.key === ".") toggleFocus();
    else if (ev.key === "f" || ev.key === "F") fit();
    else if (ev.key === "l" || ev.key === "L") { mutate(() => autoLayout(buildNodes().nodes)); fit(); }
    else if (ev.key === "+" || ev.key === "=") zoomBy(1.2);
    else if (ev.key === "-") zoomBy(1 / 1.2);
  }
});

window.addEventListener("dragover", (ev) => ev.preventDefault());
window.addEventListener("drop", (ev) => {
  ev.preventDefault();
  const f = ev.dataTransfer.files[0];
  if (!f) return;
  readFile(f, null);
});
window.addEventListener("beforeunload", (ev) => {
  flushDraft();
  if (docs.some((_, i) => docAt(i).dirty)) { ev.preventDefault(); ev.returnValue = ""; }
});
window.addEventListener("resize", () => applyViewport());

// ---------------------------------------------------------------- start

// Drafts in storage: [{docId, owner, savedAt, fileName, project}], newest first.
function storedDrafts() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key.startsWith(DRAFT_PREFIX)) continue;
      try {
        const d = JSON.parse(localStorage.getItem(key));
        if (d && d.project && d.docId === key.slice(DRAFT_PREFIX.length)) out.push(d);
      } catch { /* unreadable draft */ }
    }
  } catch { /* storage unavailable */ }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}
function pageAlive(owner) {
  try { return Date.now() - Number(localStorage.getItem(PAGE_PREFIX + owner) || 0) < PAGE_ALIVE_MS; } catch { return false; }
}
function heartbeat() {
  try {
    localStorage.setItem(PAGE_PREFIX + pageId, String(Date.now()));
    // Heartbeats of pages closed long ago.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key.startsWith(PAGE_PREFIX) && Date.now() - Number(localStorage.getItem(key)) > 86400000) localStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}
/** Turn the single draft of earlier versions into an orphaned per-project draft. */
function migrateLegacyDraft() {
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_DRAFT_KEY) || "null");
    if (old && old.project) {
      // The same id in every page that migrates at once, so the draft is claimed only once.
      const id = `legacy-${old.savedAt || 0}`;
      if (!localStorage.getItem(DRAFT_PREFIX + id)) {
        localStorage.setItem(DRAFT_PREFIX + id, JSON.stringify({ ...old, docId: id, owner: null }));
      }
    }
    localStorage.removeItem(LEGACY_DRAFT_KEY);
  } catch { /* storage unavailable or unreadable */ }
}
function restoreDrafts(list) {
  let n = 0;
  for (const d of list) {
    try { openDoc(d.project, d.fileName, null, d); n++; } catch { /* not a valid project any more */ }
  }
  return n;
}

(function start() {
  heartbeat();
  setInterval(heartbeat, 10000);
  window.addEventListener("pagehide", () => {
    flushDraft();
    try { localStorage.removeItem(PAGE_PREFIX + pageId); } catch { /* ignore */ }
  });
  migrateLegacyDraft();
  const drafts = storedDrafts();
  // This page's own drafts (a reload), oldest first so the newest ends up active.
  const restored = restoreDrafts(drafts.filter((d) => d.owner === pageId).reverse());
  if (!docs.length) openDoc(emptyProject(), "");
  // Drafts of closed or crashed pages: claim them, then keep those no other page claimed meanwhile.
  const orphans = drafts.filter((d) => d.owner !== pageId && !pageAlive(d.owner));
  for (const d of orphans) {
    try { localStorage.setItem(DRAFT_PREFIX + d.docId, JSON.stringify({ ...d, owner: pageId })); } catch { /* ignore */ }
  }
  const report = (n) => {
    if (n) toast(`Restored ${n} unsaved draft${n > 1 ? "s" : ""}.`);
  };
  if (!orphans.length) { report(restored); return; }
  setTimeout(() => {
    const mine = storedDrafts().filter((d) => d.owner === pageId && orphans.some((o) => o.docId === d.docId));
    report(restored + restoreDrafts(mine.reverse()));
  }, 100);
})();

// Exposed for automated tests.
window.__ontologyCanvas = {
  get project() { return serialize(); }, load: (raw) => loadProject(raw, "test.json"), lint: () => lint(), metrics: () => ontologyMetrics(),
  docs: () => docs.map((_, i) => { const d = docAt(i); return { docId: d.docId, fileName: d.fileName, dirty: d.dirty, active: i === active, ontoIRI: d.P.metadata.ontoIRI }; }),
  open: (raw, name) => openDoc(raw, name || "", null), activate: (i) => switchTo(i), close: (i) => closeDoc(i), pageId,
  view: () => mainView, setView: (v) => setMainView(v), report: () => shaclReport,
};

})();

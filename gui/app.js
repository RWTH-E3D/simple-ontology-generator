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
  classes: ["id", ...LANG_FIELDS, "parent", "equivalentTo", "equivalentClassExpression", "disjointWith", ...EXTRA_ANN],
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
let dirty = false;       // changed since the project was last written to a file (JSON or Turtle)
let unsaved = false;     // changed since the last Save (which keeps the project in the browser)
let keptLabel = "";      // "Saved in browser 14:05"
let keepFailed = false;  // the last write to browser storage failed: leaving the page may lose work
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
// The view this tab showed before a reload, read before the first render replaces it.
const viewBeforeReload = (() => { try { return sessionStorage.getItem("ontology-canvas:view"); } catch { return null; } })();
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
    // New projects export their shapes to a file of their own (#24). A project
    // file without this key was written before and keeps them in the ontology file.
    shapes_export: "separate",
    layout: { nodes: {}, viewport: { x: 80, y: 80, zoom: 1 }, view: emptyView() },
  };
}

function normRow(raw, sheet) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${sheet}: rows must be objects`);
  // Known columns first, in sheet order, then any extra keys untouched.
  const row = {};
  for (const col of COLUMNS[sheet]) {
    if (sheet === "classes" && col === "equivalentClassExpression" && Array.isArray(raw[col])) {
      if (!raw[col].every((v) => typeof v === "string")) throw new Error(`${col}: expected a list of strings`);
      row[col] = raw[col].join(";\n").trim();
      continue;
    }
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
  p.shapes_export = raw.shapes_export === "separate" ? "separate" : "ontology";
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
  for (const c of out.classes) {
    const expressions = classExpressionValues(c.equivalentClassExpression);
    c.equivalentClassExpression = cell(expressions, expressions[0] || "");
  }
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

const EXPRESSION_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*:[^\s()<>{}\[\]"'\\^`|,;]+$/;
const EXPRESSION_IRI = /^<[^\s<>]+>$/;
const EXPRESSION_TOKEN = /<[^<>]*>|[^\s(){}\[\]<>;,]+|[^\s]/gu;
const EXPRESSION_UNSUPPORTED = new Set(["Self", "inverse", "that", "[", "]"]);
const EXPRESSION_VALUES = new Set(["some", "only", "value"]);
const EXPRESSION_CARDINALITIES = new Set(["min", "max", "exactly"]);
const EXPRESSION_BUILTINS = new Map([
  [BUILTIN_PREFIXES.owl + "Thing", "class"], [BUILTIN_PREFIXES.owl + "Nothing", "class"],
  [BUILTIN_PREFIXES.owl + "topObjectProperty", "op"], [BUILTIN_PREFIXES.owl + "bottomObjectProperty", "op"],
  [BUILTIN_PREFIXES.owl + "topDataProperty", "dp"], [BUILTIN_PREFIXES.owl + "bottomDataProperty", "dp"],
]);
const EXPRESSION_DATATYPES = new Set([...DATATYPE_IDS].map((id) => resolveIri(id, BUILTIN_PREFIXES)));
const isExpressionName = (token) => EXPRESSION_NAME.test(token) || EXPRESSION_IRI.test(token);

/** Split independent definitions, leaving semicolons inside bracketed IRIs intact. */
function classExpressionValues(source) {
  if (!source.trim()) return [];
  const expressions = [];
  let start = 0;
  for (const token of source.matchAll(EXPRESSION_TOKEN)) {
    if (token[0] === ";") {
      expressions.push(source.slice(start, token.index).trim());
      start = token.index + 1;
    }
  }
  expressions.push(source.slice(start).trim());
  return expressions;
}

/** Match the generator's Manchester grammar and return the references and their roles. */
function classExpressionReferences(source) {
  const tokens = [...source.matchAll(EXPRESSION_TOKEN)];
  const refs = [];
  let i = 0;
  const peek = () => tokens[i]?.[0] || "";
  const fail = (message) => {
    if (EXPRESSION_UNSUPPORTED.has(peek())) message = `unsupported construct "${peek()}" in a class definition`;
    throw new Error(`character ${(tokens[i]?.index ?? source.length) + 1}: ${message}`);
  };
  function individual() {
    const name = peek();
    if (!isExpressionName(name)) fail("expected a prefixed name or full IRI for a named individual");
    const position = tokens[i++].index + 1;
    refs.push({ name, position, kind: "individual" });
  }
  function primary(depth, allowNot = true) {
    if (depth >= 128) fail("expression nesting exceeds 128 levels");
    if (peek() === "not" && allowNot) {
      i++;
      primary(depth + 1, false);
      return false;
    }
    if (peek() === "(") {
      i++;
      const named = description(depth + 1);
      if (peek() !== ")") fail("expected ')' to close the group");
      i++;
      return named;
    }
    if (peek() === "{") {
      i++;
      individual();
      while (peek() === ",") { i++; individual(); }
      if (peek() !== "}") fail("expected ',' or '}' in the individual enumeration");
      i++;
      return false;
    }
    const name = peek();
    if (!isExpressionName(name)) {
      fail(name ? `expected a class expression; got "${name}"` : "expected a class expression at the end of the field");
    }
    const position = tokens[i++].index + 1;
    if (EXPRESSION_UNSUPPORTED.has(peek())) fail("");
    const op = peek(), cardinality = EXPRESSION_CARDINALITIES.has(op);
    if (!cardinality && !EXPRESSION_VALUES.has(op)) {
      refs.push({ name, position, kind: "class" });
      return true;
    }
    refs.push({ name, position, kind: "op", cardinality });
    i++;
    if (cardinality) {
      if (!/^[0-9]+$/.test(peek())) fail("expected a non-negative integer cardinality");
      i++;
      if (isExpressionName(peek()) || ["(", "{", "not"].includes(peek())) primary(depth + 1);
    } else if (op === "value") individual();
    else primary(depth + 1);
    return false;
  }
  function connective(op, operand, depth) {
    let named = operand(depth);
    while (peek() === op) {
      i++;
      operand(depth);
      named = false;
    }
    return named;
  }
  const conjunction = (depth) => connective("and", primary, depth);
  const description = (depth) => connective("or", conjunction, depth);
  const named = description(0);
  if (peek()) fail(`expected 'and', 'or', or the end of the expression; got "${peek()}"`);
  return { refs, named };
}

function lintClassExpression(expression, id, ns, kindMap, checkCardinality) {
  try {
    const { refs, named } = classExpressionReferences(expression.trim());
    for (const { name, position, kind } of refs) {
      const iri = resolveIri(name, ns);
      const actual = EXPRESSION_BUILTINS.get(iri) || kindMap.get(iri);
      const prefix = name.split(":")[0];
      let problem = "";
      if (name.startsWith("<")) {
        if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(iri) || /[<>"{}|\\^`]/.test(iri)) problem = `invalid absolute IRI "${name}"`;
      } else if (!Object.hasOwn(ns, prefix)) problem = `unknown prefix "${prefix}" in "${name}"`;
      if (!problem && kind === "individual") {
        if (actual || ["rdf", "rdfs", "owl", "xsd"].some((prefix) => iri.startsWith(BUILTIN_PREFIXES[prefix]))) {
          problem = `"${name}" must be a named individual`;
        }
      } else if (!problem) {
        if ((actual && actual !== kind) || iri.startsWith(BUILTIN_PREFIXES.xsd) || EXPRESSION_DATATYPES.has(iri)) {
          problem = `"${name}" must be a declared ${KIND_NAME[kind]}`;
        } else if (!actual) problem = `unknown ${KIND_NAME[kind]} "${name}"; declare it in the project`;
      }
      if (problem) return `character ${position}: ${problem}`;
    }
    if (named && sameRef(refs[0].name, id, ns)) return "a class cannot be equivalent to itself";
    for (const { name, cardinality } of refs) if (cardinality) checkCardinality(name);
    return "";
  } catch (e) {
    return e.message;
  }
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
  const nonSimpleIris = new Set([...nonSimple].map((id) => resolveIri(id, ns)));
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
        const expressions = classExpressionValues(t.equivalentClassExpression);
        expressions.forEach((expression, i) => {
          const position = expressions.length > 1 ? ` ${i + 1}` : "";
          const problem = lintClassExpression(expression, t.id, ns, kindMap, (property) => {
            if (nonSimpleIris.has(resolveIri(property, ns))) {
              warn(`${name}: equivalent class definition${position}: non-simple property ${property} used in a cardinality restriction`, s);
            }
          });
          if (problem) err(`${name}: equivalent class definition${position}: ${problem}`, s);
        });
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

// One history per project tab, shared by TBox edits (project snapshots) and
// edits of its bound datasets (forward/inverse triple deltas), in the order
// they were applied. Only the latest HISTORY_LIMIT entries can be undone; an
// evicted entry keeps its applied data.
const HISTORY_LIMIT = 20;

function pushHistory(entry) {
  undoStack.push(entry);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack = [];
}

function afterChange(before, opts = {}) {
  if (before !== snapshot()) {
    pushHistory({ kind: "tbox", before });
    setDirty(true);
    tboxImpact(before);
  }
  render(opts);
}

/**
 * Tell the user what an ontology change (an edit, its undo or redo) means for
 * the bound datasets (issue #26): rules that changed make a report out of date,
 * and terms the data uses may no longer be defined. Nothing is blocked: data
 * may use terms the TBox does not define.
 */
function tboxImpact(before) {
  if (!datasets.length) return;
  const now = P;
  let rulesBefore, kindsBefore;
  try {
    P = JSON.parse(before);
    rulesBefore = rulesState();
    kindsBefore = tboxTermKinds();
  } finally {
    P = now;
  }
  const notes = [];
  const changed = rulesChanges(rulesBefore, rulesState());
  const reported = datasets.filter((ds) => ds.report && ds.report.key === `${JSON.stringify(rulesBefore)}\u0003${ds.id}:${ds.revision}`);
  if (changed.length && reported.length) {
    notes.push(`Rules changed (${namesText(changed)}): the report of ${namesText(reported.map((ds) => ds.name), 2)} is out of date. Validate again.`);
  }
  const kindsNow = tboxTermKinds();
  const gone = new Map();  // term -> uses in the datasets
  for (const ds of datasets) {
    const a = datasetAlignment(ds);
    for (const [iri, n] of [...a.classesUndefined, ...a.predsUndefined]) {
      if (kindsBefore.has(iri) && kindsBefore.get(iri) !== kindsNow.get(iri)) gone.set(iri, (gone.get(iri) || 0) + n);
    }
  }
  if (gone.size) {
    const ds = currentDataset() || datasets[0];
    const terms = [...gone].map(([iri, n]) => `${compactIri(iri, ds)} (${plural(n, "use")})`);
    notes.push(`No longer defined in the TBox, but used by instance data: ${namesText(terms)}. See Problems.`);
  }
  if (notes.length) toast(notes.join("\n"));
}
function mutate(fn, opts) { const before = snapshot(); fn(); afterChange(before, opts); }

function undo() { stepGuarded(true); }
function redo() { stepGuarded(false); }
function stepHistory(from, to, backwards) {
  const entry = from.pop();
  if (!entry) return;
  const before = snapshot();
  to.push({ kind: "tbox", before });
  P = JSON.parse(entry.before);
  fixSelection(); setDirty(true); tboxImpact(before); render();
}
function historyLabel(entry) { return entry.kind === "abox" ? entry.label : "ontology edit"; }
function fixSelection() {
  if (!sel) return;
  if (sel.kind === "rs") { if (!P.restrictions[sel.r]) sel = null; return; }
  if (sel.kind === "ns" || sel.kind === "ps") { if (!P[sel.kind === "ns" ? "node_shapes" : "property_shapes"][sel.index]) sel = null; return; }
  const sheet = KIND_SHEET[sel.kind] || (sel.kind === "sub" || sel.kind === "eq" ? "classes" : null);
  if (sheet && !P[sheet][sel.index]) sel = null;
}

function setDirty(d) {
  dirty = d;
  if (d) { edits++; unsaved = true; scheduleDraft(); }
  renderSaveStatus();
}
/** Instance data of the active project changed: unsaved until the next Save. */
function markUnsaved() {
  if (unsaved) return;
  unsaved = true;
  scheduleDraft();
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
// Every open project that is not an empty "Untitled" is kept in the browser
// (its datasets in IndexedDB, see below) until its tab is closed, so a reload
// or a closed page loses nothing. Writes are automatic; Save writes at once
// and marks the state the user chose to keep.
function writeDraft() {
  if (isBlankDoc(captureDoc())) return true;
  return writeDraftOf(captureDoc());
}
/** Write a project's draft; false when browser storage refused it. */
function writeDraftOf(d) {
  const draft = { docId: d.docId, owner: pageId, savedAt: Date.now(), fileName: d.fileName, project: serialize(d.P),
    dirty: Boolean(d.dirty), unconfirmed: Boolean(d.unconfirmed), unsaved: Boolean(d.unsaved),
    keptLabel: d.keptLabel || "", savedLabel: d.savedLabel || "" };
  try { localStorage.setItem(DRAFT_PREFIX + d.docId, JSON.stringify(draft)); } catch (e) { return keepFailedWith(e); }
  return true;
}
function keepFailedWith(e) {
  const full = e?.name === "QuotaExceededError";
  if (!keepFailed) {
    console.warn("Could not keep the project in the browser:", e);
    toast(full ? "Browser storage is full: changes are no longer kept in the browser. Export them to a file."
      : "Could not keep changes in the browser. Export them to a file.", true);
  }
  keepFailed = full ? "full" : "failed";
  renderSaveStatus();
  return false;
}
/** Forget a project: its draft and its stored datasets. */
function removeDraft(id) {
  if (id === docId) { clearTimeout(draftTimer); draftTimer = null; clearTimeout(aboxTimer); aboxTimer = null; }
  try { localStorage.removeItem(DRAFT_PREFIX + id); } catch { /* ignore */ }
  forgetAbox(id);
}

// ---- bound datasets in IndexedDB (localStorage is too small for instance data)
//
// A project's datasets are split into records, so that an edit writes only
// what it changed (issue #23):
//   docs      docId                    { docId, savedAt, datasetIndex, datasets: [dsId] }
//   datasets  [docId, dsId]            everything but the graph, the file and the log:
//                                      name, prefixes, drafts, net changes, view state
//   files     [docId, dsId]            the original File, written once
//   nodes     [docId, dsId, bucket]    { nodes }: up to NODE_BUCKET nodes with their
//                                      statements and incoming links, and `seq`, each
//                                      node's place in the order (bucket = seq / NODE_BUCKET)
//   log       [docId, dsId, n]         the n-th change-log entry (#33), appended
//   rules     [docId, ruleId]          { id, text }: a bound SHACL rule file's original
//                                      text (#25); the project lists it in bound_rules
// A write of the active project is one transaction. Buckets rather than one
// record per node: at 80,000 triples, 20,000 puts take ten times as long as
// cloning the whole project, while rewriting a bucket still costs about 1 ms. The triple keys and label
// counts are rebuilt from the nodes on restore. The undo history is not kept,
// as for the TBox. Version 1 kept one record per project in `docs`; opening
// the database splits such records.
const ABOX_DB = "ontology-canvas-abox";
const ABOX_STORES = ["docs", "datasets", "files", "nodes", "log", "rules"];
const NODE_BUCKET = 512;
let aboxDbPromise = null;
let aboxTimer = null;
function aboxDb() {
  if (!window.indexedDB) return Promise.reject(new Error("IndexedDB unavailable"));
  return aboxDbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(ABOX_DB, 3);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      for (const s of ABOX_STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      if (ev.oldVersion === 1) migrateAboxV1(req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      // A newer page asks to upgrade: let it, and open again when needed.
      db.onversionchange = () => { db.close(); aboxDbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { aboxDbPromise = null; reject(req.error); };
  });
}
/** Run fn(tx) in one transaction over all stores; resolves when it has completed. */
function idbTx(mode, fn) {
  return aboxDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(ABOX_STORES, mode);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    // A put that throws (a value that cannot be cloned, storage refused) writes nothing.
    try { fn(tx); } catch (e) { try { tx.abort(); } catch { /* already finished */ } reject(e); }
  }));
}
/** The keys that start with `prefix` (an array key), for getAll and delete. */
const keysUnder = (prefix) => IDBKeyRange.bound(prefix, [...prefix, []]);

/** Split the one-record-per-project layout of version 1 (inside the upgrade). */
function migrateAboxV1(tx) {
  tx.objectStore("docs").openCursor().onsuccess = (e) => {
    const c = e.target.result;
    if (!c) return;
    const rec = c.value;
    if (Array.isArray(rec?.datasets) && rec.datasets.every((ds) => ds && typeof ds === "object")) {
      for (const ds of rec.datasets) putDataset(tx, rec.docId, ds, true);
      c.update({ docId: rec.docId, savedAt: rec.savedAt, datasetIndex: rec.datasetIndex, datasets: rec.datasets.map((ds) => ds.id) });
    }
    c.continue();
  };
}

// Kept elsewhere or rebuilt on restore; fields starting with "_" are never stored.
const NOT_DATASET_META = new Set(["nodes", "order", "labelCounts", "keys", "file", "log", "newInstance"]);
const datasetMeta = (ds) => Object.fromEntries(Object.entries(ds).filter(([k]) => !NOT_DATASET_META.has(k) && !k.startsWith("_")));
// Pending hash promises cannot be cloned; such an entry is written again once hashed.
const logRecord = ({ pending, ...e }) => e;

/**
 * Mark a node of a dataset as changed: its bucket is written next time.
 * Before the first write nothing is tracked, as everything is written.
 */
function touchNode(ds, id) {
  const seq = ds._seq?.get(id);
  if (seq !== undefined) (ds._touched ||= new Set()).add(Math.floor(seq / NODE_BUCKET));
}
/** Each node's place in the order, kept with the node so that the order needs no record of its own. */
function ensureSeq(ds) {
  if (ds._seq) return;
  ds._seq = new Map(ds.order.map((id, i) => [id, i]));
  ds.nextSeq = ds.order.length;
}
/** The nodes of each bucket, in order. */
function nodeBuckets(ds, only) {
  const buckets = new Map([...(only || [])].map((b) => [b, []]));
  for (const id of ds.order) {
    const seq = ds._seq.get(id), b = Math.floor(seq / NODE_BUCKET);
    if (only && !only.has(b)) continue;
    if (!buckets.has(b)) buckets.set(b, []);
    buckets.get(b).push({ ...ds.nodes.get(id), seq });
  }
  return buckets;
}
/**
 * Put one dataset's records: all of them (`full`, when it is not stored under
 * this project yet) or those changed since the last write.
 */
function putDataset(tx, doc, ds, full) {
  const key = [doc, ds.id];
  ensureSeq(ds);
  const nodes = tx.objectStore("nodes"), log = tx.objectStore("log");
  const putBuckets = (buckets) => {
    for (const [b, list] of buckets) {
      if (list.length) nodes.put({ nodes: list }, [doc, ds.id, b]);
      else nodes.delete([doc, ds.id, b]);
    }
  };
  const entries = ds.log || [];
  if (full) {
    nodes.delete(keysUnder(key));
    log.delete(keysUnder(key));
    if (ds.file) tx.objectStore("files").put(ds.file, key);
    putBuckets(nodeBuckets(ds));
    entries.forEach((e, i) => log.put(logRecord(e), [doc, ds.id, i]));
  } else {
    // Only the touched buckets are visited: an edit costs one pass over the order, no more.
    if (ds._touched?.size) putBuckets(nodeBuckets(ds, ds._touched));
    const redo = new Set(ds._logRedo);
    for (let i = ds._logStored ?? 0; i < entries.length; i++) redo.add(i);
    for (const i of redo) if (entries[i]) log.put(logRecord(entries[i]), [doc, ds.id, i]);
  }
  tx.objectStore("datasets").put(datasetMeta(ds), key);
  ds._touched = new Set();
  ds._logRedo = new Set();
  ds._logStored = entries.length;
}
function forgetDataset(tx, doc, dsId) {
  for (const s of ["datasets", "files", "nodes", "log"]) tx.objectStore(s).delete(keysUnder([doc, dsId]));
}
/** Remove a project's datasets from the store; `withRules`: its rule files too (the project is closed). */
function forgetAbox(doc, withRules = true) {
  return idbTx("readwrite", (tx) => {
    tx.objectStore("docs").delete(doc);
    for (const s of ["datasets", "files", "nodes", "log", ...(withRules ? ["rules"] : [])]) tx.objectStore(s).delete(keysUnder([doc]));
  }).catch(() => {});
}
/** Keep a bound rule file's text with its project; false when browser storage refused it. */
function putRuleText(doc, id, text) {
  return idbTx("readwrite", (tx) => tx.objectStore("rules").put({ id, text }, [doc, id])).then(() => true, keepFailedWith);
}
function deleteRuleText(doc, id) {
  return idbTx("readwrite", (tx) => tx.objectStore("rules").delete([doc, id])).catch(() => {});
}
/** The rule files kept for a project: id → text. */
function readRuleTexts(doc) {
  const out = new Map();
  return idbTx("readonly", (tx) => {
    tx.objectStore("rules").getAll(keysUnder([doc])).onsuccess = (e) => { for (const r of e.target.result) out.set(r.id, r.text); };
  }).then(() => out, () => out);
}

/** Keep the active project's datasets soon (after edits, binding, closing or view changes). */
function scheduleAboxSave() {
  clearTimeout(aboxTimer);
  aboxTimer = setTimeout(() => { aboxTimer = null; writeAbox(); }, 500);
}
function flushAbox() {
  if (!aboxTimer) return;
  clearTimeout(aboxTimer);
  aboxTimer = null;
  writeAbox();
}
/** Write the active project's datasets; resolves false when browser storage refused them. */
async function writeAbox() {
  if (!docId) return true;
  if (!datasets.length) { await forgetAbox(docId, false); return true; }
  writeDraft();  // the project comes back with its datasets
  const doc = docId, list = datasets.slice(), index = datasetIndex;
  const t0 = performance.now();
  let records = 0;
  return idbTx("readwrite", (tx) => {
    // The records are cloned when put: the data is read here, in one go.
    for (const ds of list) {
      const full = ds._storedIn !== doc;
      records += full ? Math.ceil(ds.order.length / NODE_BUCKET) : (ds._touched?.size || 0);
      putDataset(tx, doc, ds, full);
      ds._storedIn = doc;
    }
    const docsStore = tx.objectStore("docs");
    docsStore.get(doc).onsuccess = (e) => {
      for (const id of e.target.result?.datasets || []) if (!list.some((ds) => ds.id === id)) forgetDataset(tx, doc, id);
      docsStore.put({ docId: doc, savedAt: Date.now(), datasetIndex: index, datasets: list.map((ds) => ds.id) }, doc);
    };
  }).then(() => {
    performance.measure("abox-store-write", { start: t0, detail: { buckets: records } });
    return true;
  }, (e) => {
    // Nothing of the transaction was written: write everything again next time.
    for (const ds of list) ds._storedIn = null;
    return keepFailedWith(e);
  });
}
/** Read a project's stored datasets, or null. */
function readAbox(doc) {
  let out = null;
  return idbTx("readonly", (tx) => {
    tx.objectStore("docs").get(doc).onsuccess = (e) => {
      const head = e.target.result;
      if (!head?.datasets?.length) return;
      out = { datasetIndex: head.datasetIndex, datasets: head.datasets.map(() => ({})) };
      head.datasets.forEach((dsId, i) => {
        const key = [doc, dsId], slot = out.datasets[i];
        tx.objectStore("datasets").get(key).onsuccess = (ev) => { slot.meta = ev.target.result; };
        tx.objectStore("files").get(key).onsuccess = (ev) => { slot.file = ev.target.result; };
        tx.objectStore("nodes").getAll(keysUnder(key)).onsuccess = (ev) => { slot.nodes = ev.target.result; };
        tx.objectStore("log").getAll(keysUnder(key)).onsuccess = (ev) => { slot.log = ev.target.result; };
      });
    };
  }).then(() => out, (e) => { console.warn("Could not read the datasets kept in the browser:", e); return null; });
}
/** Rebuild a dataset from its records: node order, triple keys and label counts. */
function datasetFromStore(doc, { meta, file, nodes, log }) {
  if (!meta) return null;
  const ds = { ...meta, file: file ?? null, log: log || [], nodes: new Map(), order: [], keys: new Set(), _seq: new Map() };
  for (const { seq, ...n } of (nodes || []).flatMap((b) => b.nodes).sort((a, b) => a.seq - b.seq)) {
    ds.nodes.set(n.id, n);
    ds.order.push(n.id);
    ds._seq.set(n.id, seq);
    for (const t of n.types) ds.keys.add(tripleKey(n.id, RDF_TYPE, t));
    for (const [p, o] of [...n.literals, ...n.links]) ds.keys.add(tripleKey(n.id, p, o));
  }
  if (ds.nextSeq == null) ds.nextSeq = ds.order.length;
  countLabels(ds);
  Object.assign(ds, { _storedIn: doc, _logStored: ds.log.length });
  return ds;
}
/** Bind a restored project's stored datasets again. */
async function restoreDatasets(id) {
  const t0 = performance.now();
  const rec = await readAbox(id);
  const restored = (rec?.datasets || []).map((slot) => datasetFromStore(id, slot)).filter(Boolean);
  if (!restored.length) return;
  performance.measure("abox-store-restore", { start: t0, detail: { datasets: restored.length } });
  const i = docs.findIndex((d, k) => (k === active ? docId : d.docId) === id);
  if (i < 0) return;
  // Data bound while the store was read stays, after the restored datasets, and active.
  const merge = (now, nowIndex) => ({
    datasets: [...restored, ...now],
    datasetIndex: now.length ? restored.length + nowIndex : Math.min(Math.max(rec.datasetIndex ?? 0, 0), restored.length - 1),
  });
  if (i === active) {
    ({ datasets, datasetIndex } = merge(datasets, datasetIndex));
    render();
  } else {
    Object.assign(docs[i], merge(docs[i].datasets || [], docs[i].datasetIndex ?? -1));
    renderTabs();
  }
  toast(`Restored ${restored.length} instance ${restored.length === 1 ? "dataset" : "datasets"} of ${docLabel(docAt(i))}`);
}
let savedLabel = "";  // the last file written or opened: "Exported tbox.json 14:05"
// An export that fell back to a browser download: the page cannot know whether
// the file was kept or the browser's dialog was cancelled, so closing the tab
// still asks.
let unconfirmed = false;
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** The status bar: changed since the last Save, then changed since the last file export. */
function saveStatusText() {
  const kept = keepFailed ? `Not kept: browser storage ${keepFailed === "full" ? "is full" : "failed"}, export to a file`
    : unsaved ? "Unsaved changes" : keptLabel;
  const file = dirty ? (fileName ? `changed since ${fileName}` : "not exported to a file")
    : unconfirmed ? `${savedLabel} · download not confirmed` : savedLabel;
  return [kept, file].filter(Boolean).join(" · ");
}
function renderSaveStatus() {
  $("save-status").textContent = saveStatusText();
  $("undo-btn").disabled = !undoStack.length;
  $("redo-btn").disabled = !redoStack.length;
  $("history-btn").disabled = !undoStack.some((e) => e.kind === "abox");
  $("undo-btn").title = `Undo${undoStack.length ? `: ${historyLabel(undoStack.at(-1))}` : ""} (Ctrl+Z) · ${undoStack.length}/${HISTORY_LIMIT}`;
  $("redo-btn").title = `Redo${redoStack.length ? `: ${historyLabel(redoStack.at(-1))}` : ""} (Ctrl+Shift+Z)`;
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
  problems = [...lint(), ...alignmentProblems()];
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
  renderInstancesView();
  if (datasets.length || aboxTimer) scheduleAboxSave();
  try { sessionStorage.setItem("ontology-canvas:view", mainView); } catch { /* storage unavailable */ }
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
    EquivalentClasses: sum(P.classes, (c) => c.equivalentTo.length + classExpressionValues(c.equivalentClassExpression).length),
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
      h("button", { type: "button", class: "problem", onclick: () => {
        if (p.sel.kind === "dataset") showAlignment(p.sel.dsId);
        else select(p.sel.kind === "meta" ? null : p.sel, true);
      } },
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
  const expressionId = EXPRESSION_NAME.test(newId) && Object.hasOwn(ns, newId.split(":")[0])
    ? newId : `<${resolveIri(newId, ns)}>`;
  for (const c of P.classes) {
    c.parent = swap(c.parent); c.equivalentTo = swap(c.equivalentTo); c.disjointWith = swap(c.disjointWith);
    c.equivalentClassExpression = c.equivalentClassExpression.replace(EXPRESSION_TOKEN, (token) =>
      isExpressionName(token) && is(token) ? expressionId : token);
  }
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
    if ([...c.equivalentClassExpression.matchAll(EXPRESSION_TOKEN)].some(([v]) => isExpressionName(v) && is(v))) {
      out.push({ where: c.id, text: "equivalent class definition", sel: { kind: "class", index } });
    }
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
      classInstancesSection(c),
      textField("ID", c, "id", { mono: true, commit: idCommit("classes", index), help: "prefix:Name, e.g. ex:Room" }),
      annotationFields(c),
      chipsField("Sub-class of", c, "parent", { list: "dl-classes", onChip: selectRef }),
      chipsField("Equivalent to", c, "equivalentTo", { list: "dl-classes", onChip: selectRef, help: "Named classes with exactly the same instances" }),
      textField("Equivalent class definition", c, "equivalentClassExpression", { textarea: true, mono: true,
        placeholder: "ex:Person and (ex:hasChild some ex:Person)",
        help: "Use Manchester syntax. Separate independent definitions with a semicolon (;)." }),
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

let mainView = "canvas";      // "canvas" | "shapes" | "instances"; shared by every open project
let ruleTexts = new Map();   // the active project's bound rule files (P.bound_rules): id → original text
let shaclReport = null;       // the active project's last validation: the server's answer plus {fileName, text, format, key}
let includeOntology = true;   // the validation dialog's last choice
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
const reportStaleFor = (r) => !!r && r.key !== reportKeyNow(r);
const reportStale = () => reportStaleFor(shaclReport);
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
  $("view-canvas").setAttribute("aria-pressed", String(mainView === "canvas"));
  $("view-shapes").setAttribute("aria-pressed", String(on));
  $("view-instances").setAttribute("aria-pressed", String(mainView === "instances"));
  const count = P.node_shapes.length + P.property_shapes.length;
  const badge = $("shapes-count");
  const failing = shaclReport && !reportStale() && !shaclReport.conforms;
  badge.textContent = count ? String(count) : "";
  badge.className = `view-count${failing ? " bad" : ""}`;
  if (!on) return;
  const bad = problemKeys();
  const counts = resultsByShape();
  const validateBtn = h("button", { type: "button", class: "btn", id: "shapes-validate", disabled: Boolean(validating), onclick: () => openValidateDialog() });
  validateBtn.innerHTML = SHAPE_ICON;
  validateBtn.append("Validate data…");
  const headEl = h("div", { class: "shapes-head" },
    h("div", { class: "titles" }, h("h1", { text: "SHACL shapes" }),
      h("div", { class: "help", text: `Shapes check instance data against fixed rules. They are exported ${P.shapes_export === "separate" ? "to a Turtle file of their own" : "in the ontology's Turtle file"}.` })),
    validatingEl("shapes"),
    h("button", { type: "button", class: "btn", id: "shapes-check", disabled: Boolean(validating), text: "Check ontology",
      title: "Check the ontology's own classes and properties against the shapes and bound rule files", onclick: () => runOntologyValidation() }),
    validateBtn,
    h("button", { type: "button", class: "btn primary", text: "+ Node shape", onclick: () => addNodeShape() }));
  const body = h("div", { class: "shapes-body" });
  body.append(rulesSection());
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
  view.replaceChildren(headEl, body, shaclReport && !shaclReport.closed ? reportPanel(shaclReport) : "");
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

/** The report of a validation run: a file or the ontology (Shapes view), or a bound dataset (ABox view). */
function reportPanel(r) {
  const filter = r.filter || "all";
  const results = r.results.filter((x) => filter === "all" || x.severity === filter);
  const close = () => { r.closed = true; render(); };
  const filters = [["all", "All", r.total], ["Violation", "Violations", r.counts.Violation], ["Warning", "Warnings", r.counts.Warning], ["Info", "Info", r.counts.Info]];
  const shapeLabel = (x) => {
    // A rule file's blank-node shape is named by its owner and path ("ex:RoomShape › ex:area").
    if (!x.shape) return x.shapeId || (x.shapeKey || "").split(" > ").map((k) => (/^[a-z][\w+.-]*:\/\//i.test(k) ? compactIri(k) : k)).join(" › ") || "—";
    const row = x.shape.sheet === "node_shapes" ? P.node_shapes[x.shape.row - 1] : P.property_shapes[x.shape.row - 1];
    if (!row) return x.shapeId || "—";
    if (row.id) return row.id;
    const owner = ownerIndex(row);
    return `${owner >= 0 ? P.node_shapes[owner].id : "?"} › ${row.path}`;
  };
  // A dataset's report (issue #25) names each rule source; a result jumps to its instance.
  const dataset = r.kind === "dataset" ? datasets.find((d) => d.id === r.dsId) : null;
  const sources = new Map((r.sources || []).map((x) => [x.id, x]));
  const incomplete = r.complete === false;
  const again = () => {
    if (r.kind === "ontology") { runOntologyValidation(); return; }
    if (r.kind !== "dataset") { runValidation({ name: r.fileName, text: r.text, format: r.format }, r.includeOntology); return; }
    const i = datasets.findIndex((d) => d.id === r.dsId);
    if (i < 0) { toast(`${r.fileName} is no longer bound to this project.`, true); return; }
    datasetIndex = i;
    runDatasetValidation(datasets[i], { inShapes: r === shaclReport });
  };
  const reveal = (x) => {
    if (!dataset || !x.focusId || !dataset.nodes.has(x.focusId)) return false;
    datasetIndex = datasets.indexOf(dataset);
    showInstance(x.focusId);
    return true;
  };
  return h("section", { class: "report", "aria-label": "Validation report" },
    h("div", { class: "report-head" },
      h("span", { class: `verdict ${r.conforms ? "ok" : "bad"}`, text: incomplete ? "! Incomplete check" : r.conforms ? "✓ Conforms" : "✕ Does not conform" }),
      h("span", { text: `${r.counts.Violation} violation${r.counts.Violation === 1 ? "" : "s"} · ${r.counts.Warning} warning${r.counts.Warning === 1 ? "" : "s"} · ${r.counts.Info} info` }),
      h("span", { class: "help", text: r.kind === "dataset" ? `Dataset ${r.fileName} · ${r.dataTriples} triples · ${r.includeOntology ? "ontology added" : "data only"}`
        : r.kind === "ontology" ? `The ontology's own ${r.dataTriples} triples, shapes left out`
          : `${r.fileName} · ${r.dataTriples} triples · ${r.includeOntology ? "ontology added" : "data file only"}` }),
      h("span", { class: "spacer" }),
      h("button", { type: "button", class: "btn small report-again", text: "Validate again", disabled: Boolean(validating), onclick: again }),
      r.kind !== "file" ? null : h("button", { type: "button", class: "btn small", text: "Other file…", onclick: () => openValidateDialog() }),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Close report", title: "Close", text: "×", onclick: close })),
    sources.size ? h("div", { class: "report-sources", "aria-label": "Rule sources" }, [...sources.values()].map((x) =>
      h("span", { class: x.status === "ok" ? "" : "bad", title: x.message || "" },
        x.status === "ok" ? `${x.name}: ${x.total} result${x.total === 1 ? "" : "s"}` : `${x.name}: ${x.status === "missing" ? "not available" : "could not run"}`))) : null,
    reportStaleFor(r) ? h("div", { class: "report-stale", text: r.kind === "dataset" ? datasetStaleText(r)
      : "The project changed after this run. Validate again to update the results." }) : null,
    r.total ? h("div", { class: "report-filters", role: "group", "aria-label": "Filter by severity" }, filters.map(([v, label, n]) =>
      h("button", { type: "button", "aria-pressed": String(filter === v), disabled: !n && v !== "all", text: `${label} ${n}`, onclick: () => { r.filter = v; render(); } }))) : null,
    h("div", { class: "report-scroll" }, r.total ? h("table", { class: "shape-table report-table" },
      h("thead", {}, h("tr", {}, ["Severity", "Focus node", "Path", "Value", "Message", "Shape", ...(sources.size ? ["Rules"] : [])].map((t) => h("th", { text: t })))),
      h("tbody", {}, results.map((x) => {
        const target = x.shape ? { kind: x.shape.sheet === "node_shapes" ? "ns" : "ps", index: x.shape.row - 1 } : null;
        const on = target && sel && sel.kind === target.kind && sel.index === target.index;
        return h("tr", { class: on ? "selected" : "", onclick: () => reveal(x) || (target && P[x.shape.sheet][target.index] && select(target)) },
          h("td", {}, h("span", { class: `sev ${x.severity === "Violation" ? "error" : x.severity === "Warning" ? "warning" : "info"}`, text: x.severity })),
          h("td", { class: "mono", text: x.focusNode }), h("td", { class: "mono", text: x.path || "—" }),
          h("td", { class: "mono", text: x.value || "—" }),
          h("td", {}, x.message, x.constraint ? h("span", { class: "help", text: ` ${x.constraint}` }) : null),
          h("td", { class: "mono", text: shapeLabel(x) }),
          sources.size ? h("td", { class: "mono", text: sources.get(x.source)?.name || "" }) : null);
      })),
      r.total > r.results.length ? h("tfoot", {}, h("tr", {}, h("td", { colspan: sources.size ? 7 : 6, class: "help", text: `Showing the first ${r.results.length} of ${r.total} results.` }))) : null)
      : h("div", { class: "empty", style: "padding:16px", text: incomplete ? "No results from the rules that ran, but not every rule source could run (see above)." : "Every focus node conforms to the shapes." })));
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

// ---- bound rule files (issue #25)
//
// A project can bind SHACL files that are maintained elsewhere. They run as
// written, never edited or rebuilt here. The project lists them in bound_rules
// ({id, name, format, sha256}, saved in its JSON); their text is kept with the
// project in the browser (IndexedDB), not in the JSON. A project opened from a
// JSON file on another machine names its rule files and asks for them again.

const RULE_MAX = 9.5 * 1024 * 1024;
const boundRules = () => (Array.isArray(P.bound_rules) ? P.bound_rules.filter((r) => r && r.id && r.name) : []);
let ruleTarget = null;  // the rule file the next pick replaces (a missing one bound again)
function pickRuleFile(replaceId) {
  ruleTarget = replaceId || null;
  $("rules-file-input").click();
}
async function bindRuleFile(file, replaceId) {
  if (!RDF_EXT.test(file.name)) { toast(`${file.name} is not an RDF file (.ttl, .nt, .n3, .jsonld, .rdf, .owl, .xml).`, true); return; }
  if (file.size > RULE_MAX) { toast(`${file.name} is larger than the 10 MB the local server accepts.`, true); return; }
  const doc = docId;
  const text = await file.text();
  const sha256 = await sha256Hex(text);
  if (doc !== docId) return;  // the project was switched meanwhile
  const list = boundRules();
  const same = replaceId ? list.find((r) => r.id === replaceId) : list.find((r) => r.name === file.name);
  const differs = same && same.sha256 && same.sha256 !== sha256;
  const id = same ? same.id : newId();
  ruleTexts.set(id, text);
  mutate(() => {
    if (!Array.isArray(P.bound_rules)) P.bound_rules = [];
    const entry = { id, name: file.name, format: file.name.split(".").pop().toLowerCase(), sha256 };
    const i = P.bound_rules.findIndex((r) => r.id === id);
    if (i >= 0) P.bound_rules[i] = entry; else P.bound_rules.push(entry);
  });
  putRuleText(doc, id, text);
  toast(differs ? `Bound ${file.name}. It differs from the version this project recorded (${same.sha256.slice(0, 8)}…), so results may change.`
    : `Bound ${file.name} as read-only rules.`, Boolean(differs));
}
/** Unbind a rule file. Its text stays in the browser until the project is closed, so Undo brings it back whole. */
function unbindRule(id) {
  const r = boundRules().find((x) => x.id === id);
  if (!r) return;
  mutate(() => { P.bound_rules = P.bound_rules.filter((x) => x.id !== id); });
  toast(`Unbound ${r.name}`);
}
/** Load a restored project's rule files from the browser. */
async function restoreRules(id) {
  const texts = await readRuleTexts(id);
  if (!texts.size) return;
  const i = docs.findIndex((d, k) => (k === active ? docId : d.docId) === id);
  if (i < 0) return;
  if (i === active) { for (const [k, v] of texts) if (!ruleTexts.has(k)) ruleTexts.set(k, v); render(); }
  else { const m = docs[i].ruleTexts || (docs[i].ruleTexts = new Map()); for (const [k, v] of texts) if (!m.has(k)) m.set(k, v); }
}
function rulesSection() {
  const list = boundRules();
  return h("section", { class: "rules-section", "aria-label": "Rule files" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: `Rule files · ${list.length}` }),
      h("button", { type: "button", class: "link-btn", text: "+ Rule file…", onclick: () => pickRuleFile() })),
    list.length ? h("div", { class: "shared-list" }, list.map((r) => {
      const kept = ruleTexts.has(r.id);
      return h("div", { class: `rule-row${kept ? "" : " missing"}` },
        h("span", { class: "mono", style: "font-weight:500", text: r.name }),
        h("span", { class: "help", text: kept ? `read-only · runs as written · ${(r.sha256 || "").slice(0, 8)}` : "not in this browser: bind the file again to use it" }),
        h("span", { class: "spacer" }),
        kept ? null : h("button", { type: "button", class: "btn small", text: "Bind file…", onclick: () => pickRuleFile(r.id) }),
        h("button", { type: "button", class: "icon-btn", "aria-label": `Unbind ${r.name}`, title: "Unbind this rule file", text: "×", onclick: () => unbindRule(r.id) }));
    })) : h("div", { class: "empty", style: "margin-top:6px", text: "Bind a SHACL file that is maintained elsewhere. It runs as written and is never edited here; it needs no ontology header." }));
}

// ---- validating a bound dataset (POST /api/validate-rules)

/** The dataset as the server takes it: [s, p, o], blank nodes as "_:label", literals exact.
 *  With ops ({op: "add" | "remove", s, p, o}): the dataset as it would be after them, the dataset itself unchanged. */
function datasetTriples(ds, ops = []) {
  const out = [];
  const removed = new Set(ops.filter((x) => x.op === "remove").map((x) => tripleKey(x.s, x.p, x.o)));
  const wire = (o) => (typeof o === "string" ? o : { lexical: o.lexical, datatype: o.datatype || "", lang: o.lang || "" });
  const put = (s, p, o) => { if (!removed.size || !removed.has(tripleKey(s, p, o))) out.push([s, p, wire(o)]); };
  for (const id of ds.order) {
    const n = ds.nodes.get(id);
    for (const t of n.types) put(id, RDF_TYPE, t);
    for (const [p, o] of n.literals) put(id, p, o);
    for (const [p, o] of n.links) put(id, p, o);
  }
  for (const x of ops) if (x.op === "add") out.push([x.s, x.p, wire(x.o)]);
  return out;
}
/** Validate the dataset's triples (or a candidate version of them) on the server; throws with the reason. */
async function validateTriples(ds, triples) {
  const res = await fetch("api/validate-rules", { method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS },
    body: JSON.stringify({ target: "dataset", project: serialize(), includeOntology, dataset: { id: ds.id, name: ds.name, triples }, ruleSets: ruleSetsBody() }) });
  let data = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
const datasetReport = (ds, data, key, closed = false) =>
  indexReport({ ...data, kind: "dataset", dsId: ds.id, fileName: ds.name, key, rules: rulesState(), closed, filter: "all" });

// ---- what a dataset's validation depends on (issue #26)
//
// The rules: the shapes, the bound rule files, and the ontology's axioms and
// namespaces (the ontology is added to the data). Labels, definitions and
// other annotations, and the layout, do not change a result.
const isAnnotationColumn = (k) => ANN_COL_RE.test(k) || EXTRA_ANN.includes(k);
/** The rules as named parts: what changed can then be said by name. */
function rulesState(project = P) {
  const parts = {};
  const m = project.metadata;
  parts["namespaces"] = JSON.stringify([m.ontoIRI, m.defaultPrefix, m.prefixes]);
  for (const sheet of TERM_SHEETS) for (const t of project[sheet]) {
    const axioms = Object.fromEntries(Object.entries(t).filter(([k]) => !isAnnotationColumn(k)));
    parts[`axioms of ${t.id}`] = JSON.stringify(axioms);
  }
  for (const r of project.restrictions) {
    const k = `axioms of ${r.class_id}`;
    parts[k] = (parts[k] || "") + JSON.stringify(r);
  }
  project.node_shapes.forEach((t, i) => { parts[t.id || `node shape ${i + 1}`] = JSON.stringify(t); });
  project.property_shapes.forEach((t, i) => { parts[t.id || `${t.shape || "?"} › ${t.path || i + 1}`] = JSON.stringify(t); });
  for (const r of Array.isArray(project.bound_rules) ? project.bound_rules : []) if (r && r.name) parts[r.name] = `${r.id}:${r.sha256 || ""}`;
  return parts;
}
const rulesKey = () => JSON.stringify(rulesState());
/** The parts of the rules that differ: added, removed or changed. */
function rulesChanges(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
}
const namesText = (names, max = 3) => names.slice(0, max).join(", ") + (names.length > max ? ` and ${names.length - max} more` : "");
/** Why a dataset's report is out of date: the rules, by name, or the data. */
function datasetStaleText(r) {
  // A report kept from before #26 does not know its rules.
  if (!r.rules) return "The data or the rules changed after this run. Validate again to update the results.";
  const changed = rulesChanges(r.rules, rulesState());
  return changed.length ? `The rules changed after this run: ${namesText(changed)}. Validate again to update the results.`
    : "The data changed after this run. Validate again to update the results.";
}
/** What a dataset's validation depends on: the rules and the data's revision. */
const datasetValidationKey = (ds) => (ds ? `${rulesKey()}\u0003${ds.id}:${ds.revision}` : "");
const reportKeyNow = (r) => (r.kind === "dataset" ? datasetValidationKey(datasets.find((d) => d.id === r.dsId)) : projectKey());

// A validation in progress: a spinner, the step and the seconds so far, so a long check never looks like a hang.
let validating = null;
function validatingText() {
  if (!validating) return "";
  const secs = Math.floor((performance.now() - validating.started) / 1000);
  return `${validating.step}${secs ? ` · ${secs} s` : ""}`;
}
function showValidating() {
  for (const where of ["instance", "shapes", "gate", "history"]) {
    const el = document.getElementById(`${where}-validating`);
    if (!el) continue;
    el.hidden = !validating;
    el.querySelector(".validating-text").textContent = validatingText();
  }
  for (const b of document.querySelectorAll("#instance-validate, #shapes-check, #shapes-validate, .report-again, .editor-apply")) b.disabled = Boolean(validating);
}
const validatingEl = (where) => h("span", { id: `${where}-validating`, class: "validating", role: "status", hidden: !validating },
  h("span", { class: "spinner", "aria-hidden": "true" }), h("span", { class: "validating-text", text: validatingText() }));
function startValidating(step) {
  validating = { started: performance.now(), step, timer: setInterval(showValidating, 500) };
  showValidating();
}
function stepValidating(step) { if (validating) { validating.step = step; showValidating(); } }
function stopValidating() {
  if (validating) clearInterval(validating.timer);
  validating = null;
  showValidating();
}
/** Wait for the spinner to paint before the work that blocks the page. */
const paintFirst = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const reportSummary = (r) => `${plural(r.counts.Violation, "violation")}, ${plural(r.counts.Warning, "warning")}, ${r.counts.Info} info`;
const incompleteNote = (r) => `Incomplete check: ${r.sources.filter((x) => x.status !== "ok").map((x) => `${x.name} (${x.status === "missing" ? "not available" : "could not run"})`).join(", ")}`;
const ruleSetsBody = () => boundRules().map((r) => ({ id: r.id, name: r.name, format: r.format, text: ruleTexts.get(r.id) || "" }));
const hasRules = () => boundRules().length || P.node_shapes.length || P.property_shapes.length;

/**
 * Validate a bound dataset with the project's shapes and bound rule files. The
 * report belongs to the dataset (ABox view); inShapes also shows it in the
 * Shapes view. quiet leaves the summary to the caller. Returns the report.
 */
async function runDatasetValidation(ds = currentDataset(), { inShapes = false, quiet = false } = {}) {
  if (!ds || validating) return null;
  if (location.protocol === "file:") { toast("Validating needs the local server:\n  uv run python scripts/gui-server.py", true); return; }
  if (!hasRules()) {
    toast("There are no rules to validate with: add a shape or bind a rule file in the Shapes view.", true);
    return;
  }
  const key = datasetValidationKey(ds);
  startValidating(`Validating ${ds.name}: preparing the data`);
  try {
    await paintFirst();
    const triples = datasetTriples(ds);
    stepValidating(`Validating ${ds.name}: running the rules`);
    let data;
    try { data = await validateTriples(ds, triples); } catch (e) {
      if (e instanceof TypeError) throw e;
      toast(`Validation failed: ${e.message}`, true);
      return null;
    }
    // The report belongs to the dataset: it follows it across tabs and is shown in the ABox view.
    ds.report = datasetReport(ds, data, key);
    // The Shapes view shows its own copy, so closing it there keeps the ABox marks.
    if (inShapes && datasets.includes(ds)) shaclReport = datasetReport(ds, data, key);
    if (datasets.includes(ds)) render();
    if (!quiet) toast(datasetVerdict(ds), !ds.report.conforms);
    return ds.report;
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}). Start it with: uv run python scripts/gui-server.py`, true);
    return null;
  } finally {
    stopValidating();
  }
}
const datasetVerdict = (ds) => (ds.report.complete === false ? `${ds.name}: ${incompleteNote(ds.report)}.`
  : ds.report.conforms ? `${ds.name} conforms to the rules.` : `${ds.name}: ${reportSummary(ds.report)}.`);

/** Validate several bound datasets in turn; the Shapes view shows the first that does not conform. */
async function runDatasetsValidation(list) {
  const reports = [];
  for (const ds of list) {
    const r = await runDatasetValidation(ds, { quiet: true });
    if (!r) return;
    reports.push([ds, r]);
  }
  const [first] = reports.find(([, r]) => !r.conforms || r.complete === false) || reports;
  shaclReport = datasetReport(first, first.report, first.report.key);
  mainView = "shapes";
  render();
  const ok = reports.every(([, r]) => r.conforms && r.complete !== false);
  toast(reports.map(([ds]) => datasetVerdict(ds)).join("\n"), !ok);
}

/** Results by focus node, for the list badges, the cards and the inspector. */
function indexReport(r) {
  const byFocus = new Map();
  for (const x of r.results) {
    const m = byFocus.get(x.focusId) || { Violation: 0, Warning: 0, Info: 0, total: 0, results: [] };
    m[x.severity] = (m[x.severity] || 0) + 1;
    m.total++;
    m.results.push(x);
    byFocus.set(x.focusId, m);
  }
  Object.defineProperty(r, "byFocus", { value: byFocus, enumerable: false });
  return r;
}
/** A dataset's current results by focus node: none when it has no report, or the data or rules changed since. */
function datasetMarks(ds) {
  const r = ds && ds.report;
  return r && !reportStaleFor(r) ? r.byFocus : null;
}

/** Check the ontology itself (target "ontology"): the project's terms are the data, with its shapes and bound rule files. */
async function runOntologyValidation() {
  if (validating) return;
  if (location.protocol === "file:") { toast("Validating needs the local server:\n  uv run python scripts/gui-server.py", true); return; }
  if (!hasRules()) { toast("There are no rules to check the ontology with: add a shape or bind a rule file.", true); return; }
  const doc = docs[active], id = docId, key = projectKey();
  startValidating("Checking the ontology: running the rules");
  try {
    await paintFirst();
    let data = {};
    const res = await fetch("api/validate-rules", { method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS },
      body: JSON.stringify({ target: "ontology", project: serialize(), ruleSets: ruleSetsBody() }) });
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) { toast(`Validation failed: ${data.error || `HTTP ${res.status}`}`, true); return; }
    const report = { ...data, kind: "ontology", fileName: "Ontology", key, closed: false, filter: "all" };
    if (doc === docs[active] && docId === id) { shaclReport = report; render(); }
    else if (docs.includes(doc) && doc.docId === id) doc.shaclReport = report;
    toast(report.complete === false ? `Ontology: ${incompleteNote(report)}.` : report.conforms ? "The ontology conforms to the rules." : `Ontology: ${reportSummary(report)}.`, !report.conforms);
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}). Start it with: uv run python scripts/gui-server.py`, true);
  } finally {
    stopValidating();
  }
}

// ---- validation (POST /api/validate-shacl)

function openValidateDialog() {
  if (location.protocol === "file:") {
    toast("Validating data needs the local server:\n  uv run python scripts/gui-server.py", true);
    return;
  }
  if (!hasRules()) { toast("There are no rules to validate with: add a node shape or bind a rule file.", true); return; }
  // What to check: a bound dataset (the active one by default), all of them, or a file.
  const current = currentDataset();
  let source = current ? `ds:${current.id}` : "file";
  const pick = (value, name, sub) => h("label", { class: "char" },
    h("input", { type: "radio", name: "validate-source", value, checked: source === value,
      onchange: () => { source = value; zone.hidden = fileRow.hidden = privacy.hidden = value !== "file"; } }),
    h("span", {}, h("span", { class: "cname", text: name }), sub ? h("span", { class: "cdesc", text: sub }) : ""));
  const sourceRows = datasets.length ? h("fieldset", { class: "validate-source" }, h("legend", { text: "Data to check" }),
    datasets.map((ds) => pick(`ds:${ds.id}`, ds.name, `${plural(ds.triples, "triple")} · bound dataset${ds === current ? ", active" : ""}`)),
    datasets.length > 1 ? pick("all", `All ${datasets.length} bound datasets`, "Each dataset gets its own report.") : "",
    pick("file", "A data file", "Not bound to the project and not saved")) : "";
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
  const rules = boundRules().length ? ` and ${plural(boundRules().length, "bound rule file")}` : "";
  const privacy = h("div", { class: "privacy", text: "The file goes only to the local server on this computer and is not saved in the project." });
  const dialog = formDialog("Validate data with SHACL", [
    h("div", { class: "help", style: "font-size:13px", text: datasets.length
      ? `Check instance data against the ${shapes}${rules} of this ontology.`
      : `Check an instance data file against the ${shapes} of this ontology.` }),
    sourceRows, zone, fileRow,
    h("label", { class: "char" }, include, h("span", {}, h("span", { class: "cname", text: "Add this ontology to the data" }),
      h("span", { class: "cdesc", text: "Recommended. Its sub-class axioms let a target class also reach instances of its sub-classes. Turn it off to check the data alone." }))),
    privacy, error,
  ], "Validate", () => {
    includeOntology = include.checked;
    if (source === "all") { runDatasetsValidation([...datasets]); return ""; }
    if (source.startsWith("ds:")) {
      const ds = datasets.find((d) => `ds:${d.id}` === source);
      runDatasetValidation(ds, { inShapes: true }).then((r) => { if (r) { mainView = "shapes"; render(); } });
      return "";
    }
    if (!chosen) return "Choose a data file first.";
    if (!P.node_shapes.length && !P.property_shapes.length) return "A data file is checked with the project's own shapes, and it has none: add a node shape, or check a bound dataset.";
    runValidation(chosen, include.checked);
    return "";
  });
  dialog.id = "validate-dialog";
  zone.hidden = fileRow.hidden = privacy.hidden = source !== "file";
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
  startValidating(`Validating ${file.name}`);
  try {
    await paintFirst();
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
  } finally {
    stopValidating();
  }
  const report = { ...data, kind: "file", fileName: file.name, text: file.text, format: file.format, key, closed: false, filter: "all" };
  if (doc === docs[active] && docId === id) {
    shaclReport = report;
    mainView = "shapes";
    render();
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
  let removed = 0, definitions = 0, label = "", shapeDeleted = false;
  mutate(() => {
    if (s.kind === "class" || s.kind === "op" || s.kind === "dp" || s.kind === "ap" || s.kind === "datatype") {
      const sheet = KIND_SHEET[s.kind];
      const id = P[sheet][s.index].id;
      label = id || "term";
      P[sheet].splice(s.index, 1);
      if (id && !P[sheet].some((t) => t.id === id)) {
        // Keep Manchester text for the author to repair because dropping a single term could change its meaning.
        const references = usages(id);
        definitions = references.filter((usage) => usage.text === "equivalent class definition").length;
        removed = references.length - definitions;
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
  else if (definitions) toast(`Deleted ${label}. Update the ${definitions} equivalent class definition${definitions > 1 ? "s" : ""} that referenced it.`, true);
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
  sel = null; focus = null; undoStack = []; redoStack = []; importNotes = []; fieldBefore = null; shaclReport = null; ruleTexts = new Map();
  datasets = []; datasetIndex = -1;
  fileName = name || ""; fileHandle = handle || null;
  dirty = false; unconfirmed = false; unsaved = false; keptLabel = ""; savedLabel = name ? `Opened ${name}` : "";
  imports = { key: null, status: "idle", entries: [], terms: new Map(), message: "" };
  resetViewCaches();
  const hadLayout = Object.keys(p.layout.nodes).length > 0;
  render();
  if (!hadLayout) { autoLayout(buildNodes().nodes); render(); fit(); }
}

// ---------------------------------------------------------------- open projects (tabs)

/** The per-project variables, to keep while another project is shown. */
function captureDoc() {
  return { docId, P, sel, focus, undoStack, redoStack, dirty, unconfirmed, unsaved, keptLabel, edits, fileHandle, fileName, savedLabel, importNotes, imports, importsGen, shaclReport,
    datasets, datasetIndex, ruleTexts };
}
function resetViewCaches() {
  nodeSizes = {}; nodeIndex = {}; visibleKeys = new Set(); nsCache = { key: null, ns: null }; drag = null;
}
/** Store the active project before another one is shown. */
function leaveDoc() {
  if (active < 0) return;
  if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();  // commits the field
  flushDraft();
  flushAbox();
  closeMenu();
  clearTimeout(importsTimer);
  // A request not sent yet is cancelled: ask again when the project is shown.
  if (imports.status === "loading") imports = { ...imports, key: null };
  Object.assign(docs[active], captureDoc());
}
function enterDoc(i) {
  active = i;
  ({ docId, P, sel, focus, undoStack, redoStack, dirty, edits, fileHandle, fileName, savedLabel, importNotes, imports, importsGen } = docs[i]);
  unconfirmed = Boolean(docs[i].unconfirmed);
  unsaved = Boolean(docs[i].unsaved);
  keptLabel = docs[i].keptLabel || "";
  datasets = docs[i].datasets || [];
  datasetIndex = docs[i].datasetIndex ?? -1;
  shaclReport = docs[i].shaclReport || null;
  ruleTexts = docs[i].ruleTexts || new Map();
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
  if (d.datasets?.length) return false;
  const p = d.P;
  return !d.dirty && !d.fileName && !d.undoStack.length && !d.importNotes.length &&
    TERM_SHEETS.every((s) => !p[s].length) && !p.restrictions.length && SHAPE_SHEETS.every((s) => !p[s].length);
}
/** A tab's name: the file name without its extension, which tells the user nothing new. */
/** Work in a tab that is in no file: its project, or a bound dataset edited since its last export. */
function docDirty(d) { return d.dirty || d.unconfirmed || Boolean(d.datasets?.some((ds) => ds.dirty || ds.unconfirmed || draftSummary(ds).pending > 0)); }
function docLabel(d) {
  const file = d.fileName || d.datasets?.[0]?.name;
  return (d.fileName ? stem(d.fileName) : "") || d.P.metadata.title || (file ? stem(file) : "") || "Untitled";
}
function stem(name) { return name.replace(/\.[^./\\]+$/, "") || name; }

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
  if (restored) {
    docId = restored.docId;
    dirty = restored.dirty !== false;
    unconfirmed = Boolean(restored.unconfirmed);
    unsaved = restored.unsaved ?? dirty;  // drafts of earlier versions say only "dirty"
    keptLabel = restored.keptLabel || "";
    if (restored.savedLabel) savedLabel = restored.savedLabel;
    renderSaveStatus();
    restoreDatasets(docId);
    restoreRules(docId);
  }
  scheduleDraft();  // kept in the browser until its tab is closed
}
function closeDoc(i) {
  const d = docAt(i);
  if (!d) return;
  // Closing also removes the project from the browser: ask when a file does not hold it.
  if (docDirty(d) && !confirm(d.dirty || d.datasets?.some((ds) => ds.dirty || draftSummary(ds).pending > 0)
    ? `Close ${docLabel(d)} and discard its changes? They are not exported to a file, and closing also removes them from the browser.`
    : `${docLabel(d)} was downloaded, but the browser cannot confirm that the file was saved. Close it anyway?`)) return;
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
    tabMark(d),
    h("button", { type: "button", class: "tab-close", "aria-label": `Close ${docLabel(d)}`, title: "Close",
      onclick: (ev) => { ev.stopPropagation(); closeDoc(i); } }, "×"));
  }), h("button", { type: "button", class: "tab-add", id: "tab-add", "aria-label": "New tab", title: "New ontology or open a file",
    onclick: (ev) => toggleTabMenu(ev.currentTarget) }, "+"));
}
/** A filled dot: unsaved changes; a ring: saved in the browser, but in no file. */
function tabMark(d) {
  if (d.unsaved) return h("span", { class: "tab-dirty", "aria-label": "unsaved changes", title: "Unsaved changes (Save keeps them in the browser)" });
  if (!docDirty(d)) return null;
  const changed = d.dirty || d.datasets?.some((ds) => ds.dirty || draftSummary(ds).pending > 0);
  return h("span", { class: `tab-dirty ${changed ? "unexported" : "unconfirmed"}`, "aria-label": changed ? "not exported" : "download not confirmed",
    title: d.dirty ? "Saved in the browser, not exported to a file"
      : changed ? "Instance data edited since the last export, or edits not applied"
        : "Downloaded, but the browser cannot confirm that the file was saved" });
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

/**
 * TTL/OWL is converted by the generator's importer on the local server. A file
 * may mix ontology, SHACL shapes and instance data (#24): the server assigns
 * each statement to the project, to a dataset or to none, and a preview shows
 * the parts before anything opens.
 */
async function importRdf(file) {
  if (location.protocol === "file:") {
    toast("Importing TTL/OWL needs the local server:\n  uv run python scripts/gui-server.py\nor convert it with the generator CLI to .json first.", true);
    return;
  }
  const ext = file.name.split(".").pop().toLowerCase();
  let data = {};
  try {
    const res = await fetch(`api/import?format=${encodeURIComponent(ext)}`, {
      method: "POST", headers: { "Content-Type": "text/plain; charset=utf-8", ...API_HEADERS }, body: await file.text(),
    });
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      const hint = /owl:Ontology; found 0/.test(data.error || "")
        ? "\nA file without an ontology header opens with Open ▸ Open instance data, or Bind SHACL rules." : "";
      toast(`Could not import ${file.name}: ${data.error || "HTTP " + res.status}${hint}`, true);
      return;
    }
  } catch (e) {
    toast(`Could not reach the generator server (${e.message}).`, true);
    return;
  }
  const counts = data.counts || {};
  if (counts.instances || counts.unassigned || counts.loss) importPreview(file.name, data);
  else finishImport(file.name, data, false);
}

const instancesName = (name) => name.replace(RDF_EXT, "") + ".instances.ttl";

/** Show what a mixed RDF file contains and where each part goes. */
function importPreview(name, data) {
  const c = data.counts;
  const withInstances = h("input", { type: "checkbox", id: "import-instances", checked: c.instances > 0, disabled: !c.instances });
  const row = (label, n, where, control) => h("tr", {},
    h("th", { scope: "row" }, control ? h("label", { class: "import-part" }, control, h("span", { text: label })) : label),
    h("td", { class: "num", text: n.toLocaleString() }), h("td", { text: where }));
  const listed = (title, lines, total, help) => total ? h("details", { class: "import-list" },
    h("summary", { text: `${title} (${total.toLocaleString()})` }), h("div", { class: "help", text: help }),
    h("pre", { class: "mono small", text: lines.join("\n") + (total > lines.length ? `\n… and ${(total - lines.length).toLocaleString()} more` : "") })) : "";
  const lost = c.unassigned + c.loss;
  const dialog = formDialog(`Import ${name}`, [
    h("table", { class: "import-parts" },
      h("thead", {}, h("tr", {}, h("th", { text: "Part" }), h("th", { class: "num", text: "Statements" }), h("th", { text: "Goes to" }))),
      h("tbody", {},
        row("Ontology · TBox", c.ontology, `a new project, ${name.replace(RDF_EXT, ".json")}`),
        row("Shapes · SHACL", c.shapes, c.shapes ? "the project's Shapes view, editable" : "—"),
        row("Instance data · ABox", c.instances, c.instances ? `a dataset of the project, ${instancesName(name)}` : "—", withInstances),
        row("Unassigned", c.unassigned, c.unassigned ? "not imported" : "—"))),
    lost ? h("div", { class: "notice import-loss", role: "note", text: `Possible export loss: ${plural(lost, "statement")} of this file will not be in any export` +
      (c.loss ? `, ${c.loss.toLocaleString()} of them because the project writes them differently.` : ".") }) : "",
    listed("Unassigned statements", data.unassigned, c.unassigned,
      "Neither the project nor the instance data can hold these statements: they are not imported."),
    listed("Imported, but written differently", data.loss, c.loss,
      "The project holds these statements, but its export does not reproduce them as written."),
    h("div", { class: "help", text: "Ontology, shapes and instance data are exported to separate files; Export ▸ Combined writes them to one." }),
  ], "Import", () => { finishImport(name, data, withInstances.checked); return ""; });
  dialog.id = "import-preview";
}

async function finishImport(name, data, withInstances) {
  // Saving must not overwrite the RDF source: start a new JSON file.
  openDoc({ ...data.project, shapes_export: "separate" }, name.replace(RDF_EXT, ".json"), null);
  importNotes = [...(data.warnings || []),
    ...(data.unassigned || []).map((t) => `not imported: ${t}`),
    ...(data.loss || []).map((t) => `written differently on export: ${t}`)];
  const more = (data.counts?.unassigned || 0) + (data.counts?.loss || 0) - (data.unassigned?.length || 0) - (data.loss?.length || 0);
  if (more > 0) importNotes.push(`… and ${plural(more, "more statement")}`);
  if (!withInstances && data.counts?.instances) importNotes.push(`${plural(data.counts.instances, "instance statement")} not opened: Instance data · ABox was cleared`);
  setDirty(true);
  render();
  const opened = withInstances && data.instances && await openInstanceData(new File([data.instances], instancesName(name), { type: "text/turtle" }));
  const parts = opened ? ` with ${plural(data.counts.instances, "instance statement")} in ${instancesName(name)}` : "";
  toast(importNotes.length
    ? `Imported ${name}${parts}. ${plural(importNotes.length, "note")} about statements that were not imported — see the status bar.`
    : `Imported ${name}${parts}.`, importNotes.length > 0);
}

// ---------------------------------------------------------------- instance datasets (ABox)
//
// Datasets are bound to the active project and shown in the ABox view, a
// peer of the TBox canvas and the Shapes view. Each dataset keeps its own
// focus, selection and viewport, so switching views or datasets restores them.
// Viewing never changes a dataset's content revision.

const SUBJECTS_PER_PAGE = 100;
const NEIGHBOR_PAGE = 8;           // neighbours shown per node before "+N more"
const INODE_W = 190;
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const XSD_NS = "http://www.w3.org/2001/XMLSchema#";

let datasets = [];       // the active project's bound datasets
let datasetIndex = -1;   // the active target among them
let reasoning = null;    // the current run or result, scoped to the active inputs

function currentDataset() { return datasets[datasetIndex]; }
const inferredFor = (ds) => reasoning?.ds === ds ? reasoning : null;

function clearStaleReasoning(ds) {
  if (reasoning && (reasoning.ds !== ds || reasoning.revision !== ds.revision || reasoning.key !== projectKey())) {
    reasoning = null;
  }
}

function renderReasoningStatus(ds) {
  $("run-reasoning").disabled = !ds?.triples || Boolean(reasoning?.pending);
  const status = $("reasoning-status");
  const message = reasoning?.message || "";
  if (status.textContent !== message) status.textContent = message;
  status.classList.toggle("err", Boolean(reasoning?.error));
}

async function runReasoning() {
  const ds = currentDataset();
  if (!ds?.triples || reasoning?.pending) return;
  const run = { ds, revision: ds.revision, key: projectKey(), pending: true, message: "Running OWL 2 RL reasoning…" };
  reasoning = run;
  renderReasoningStatus(ds);
  renderInferredStatements(ds);
  renderInstanceGraph(ds);
  try {
    if (location.protocol === "file:") {
      throw new Error("Start the local server with uv run python scripts/gui-server.py.");
    }
    const project = serialize();
    delete project.layout;
    const projectJson = new Blob([JSON.stringify(project)]);
    // Older saved datasets with blank nodes used IDs that the parser cannot
    // reproduce from the original file. Keep their explicit editor IDs.
    const useSource = ds.file && !ds.edited && (ds.sourceBlankIds || !ds.order.some((id) => id.startsWith("_:")));
    const turtle = useSource ? ds.file : datasetTurtle(ds, { forReasoning: true });
    const res = await fetch("api/reason", {
      method: "POST", headers: {
        ...API_HEADERS, "X-Ontology-Project-Bytes": String(projectJson.size),
        "X-Ontology-Blank-Nodes": useSource ? "source" : "labels",
      },
      body: new Blob([projectJson, turtle], { type: "application/octet-stream" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const links = new Map();
    const at = (id) => {
      if (!links.has(id)) links.set(id, { links: [], incoming: [] });
      return links.get(id);
    };
    for (const [s, p, o] of data.links) {
      at(s).links.push([p, o]);
      at(o).incoming.push([s, p]);
    }
    run.links = links;
    run.types = new Map(Object.entries(data.types));
    const count = [...run.types.values()].reduce((total, types) => total + types.length, 0);
    const summaries = [];
    if (count) summaries.push(`${count} inferred type ${count === 1 ? "assignment" : "assignments"}`);
    if (data.links.length) summaries.push(`${data.links.length} inferred ${data.links.length === 1 ? "link" : "links"}`);
    run.message = summaries.join(" · ") || "No new types or links inferred.";
  } catch (e) {
    run.error = true;
    run.message = `Reasoning failed. ${e.message}`;
  }
  clearStaleReasoning(currentDataset());
  if (reasoning !== run) return;
  run.pending = false;
  if (mainView === "instances") {
    renderReasoningStatus(ds);
    renderInferredStatements(ds);
    renderInstanceGraph(ds);
  }
}

/** Split an RDFLib n3() literal into lexical form, datatype IRI and language. */
function parseLiteral(n3) {
  let rest = n3, datatype = "", lang = "";
  const dt = rest.match(/\^\^<([^>]*)>$/);
  if (dt) { datatype = dt[1]; rest = rest.slice(0, -dt[0].length); }
  else {
    const lg = rest.match(/@([A-Za-z0-9-]+)$/);
    if (lg && /["']$/.test(rest.slice(0, -lg[0].length))) { lang = lg[1]; rest = rest.slice(0, -lg[0].length); }
  }
  const q = rest.startsWith('"""') || rest.startsWith("'''") ? 3 : 1;
  const body = rest.slice(q, rest.length - q);
  const lexical = body.replace(/\\(.)/g, (_, c) => ({ n: "\n", t: "\t", r: "\r" }[c] ?? c));
  return { lexical, datatype, lang };
}

/** Index a server answer: nodes by id with outgoing links, literals, types and incoming links. */
function indexDataset(data, file) {
  const nodes = new Map();
  const node = (id) => {
    let n = nodes.get(id);
    if (!n) nodes.set(id, n = { id, described: false, types: [], literals: [], links: [], incoming: [] });
    return n;
  };
  const keys = new Set();
  for (const { id, statements } of data.subjects) {
    const n = node(id);
    n.described = true;
    for (const [p, v] of statements) {
      const o = v.startsWith('"') || v.startsWith("'") ? parseLiteral(v) : v;
      keys.add(tripleKey(id, p, o));
      if (typeof o !== "string") n.literals.push([p, o]);
      else if (p === RDF_TYPE) n.types.push(o);
      else { n.links.push([p, o]); node(o).incoming.push([id, p]); }
    }
  }
  // Described subjects first (named before blank nodes, as the server orders
  // them), then IRIs the dataset only refers to: they stay visible as external.
  const order = [...data.subjects.map((s) => s.id), ...[...nodes.keys()].filter((id) => !nodes.get(id).described).sort()];
  const labelCounts = new Map();
  for (const id of order) {
    const label = instanceLabel(id);
    labelCounts.set(label, (labelCounts.get(label) || 0) + 1);
  }
  return {
    id: newId(), file, name: file?.name ?? "", triples: data.triples, revision: 0, prefixes: data.prefixes || {},
    sourceBlankIds: Boolean(data.sourceBlankIds),
    nodes, order, labelCounts, keys, edited: false, dirty: false, drafts: new Map(), sinceImport: new Map(), sinceExport: new Map(),
    log: [file ? { type: "import", time: nowIso(), name: file.name } : { type: "create", time: nowIso() }],
    view: { query: "", page: 0, focus: null, selected: null, hops: 1, limits: {}, viewport: null },
  };
}

/**
 * An empty dataset bound to the active project, for adding instances by hand
 * to a TBox. It declares the project's prefixes and exports only those it uses.
 */
function newDataset() {
  const all = Object.entries(knownPrefixes());
  const own = Object.fromEntries([...all.filter(([k]) => !(k in BUILTIN_PREFIXES)), ...all.filter(([k]) => k === "owl" || k === "xsd")]);
  const base = stem(docLabel(captureDoc())).replace(/[^\w.-]+/g, "-") || "instances";
  let name = `${base}-abox.ttl`;
  for (let i = 2; datasets.some((d) => d.name === name); i++) name = `${base}-abox-${i}.ttl`;
  const ds = indexDataset({ triples: 0, subjects: [], prefixes: own }, null);
  Object.assign(ds, { name, created: true, defaultPrefix: defaultPrefix() });
  datasets.push(ds);
  datasetIndex = datasets.length - 1;
  mainView = "instances";
  return ds;
}
/** Start a new instance in the active dataset, creating one when the project has none. */
function startNewInstance(classIri = "") {
  const ds = currentDataset() || newDataset();
  mainView = "instances";
  ds.newInstance = { classText: classIri ? compactIri(classIri, ds) : "" };
  render();
}

// ---- alignment of a dataset with the project's TBox
//
// Instance data may be bound to any project, and may use terms the TBox does
// not define. This is reported, never blocking: data also opens on its own.

/** IRIs the project's TBox and its open imports define, with their kind. */
function tboxTermKinds() {
  const ns = knownPrefixes(), kinds = new Map();
  for (const sheet of TERM_SHEETS) for (const t of P[sheet]) if (t.id) kinds.set(resolveIri(t.id, ns), SHEET_KIND[sheet]);
  for (const [iri, t] of importsView.terms) if (!kinds.has(iri)) kinds.set(iri, t.kind);
  return kinds;
}
/** Terms of RDF, RDFS, OWL, XSD, SKOS, DC terms and SHACL need no definition in the TBox. */
const standardTerm = (iri) => Object.values(BUILTIN_PREFIXES).some((ns) => iri.startsWith(ns));

/**
 * Which classes (rdf:type objects) and predicates of a dataset the TBox
 * defines. Undefined terms come with the number of statements using them.
 */
function datasetAlignment(ds) {
  const kinds = tboxTermKinds();
  const sig = `${ds.revision}|${[...kinds].join(",")}`;
  if (ds._align?.sig === sig) return ds._align;
  const classes = new Map(), preds = new Map();
  const count = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const n of ds.nodes.values()) {
    for (const t of n.types) count(classes, t);
    for (const [p] of n.literals) count(preds, p);
    for (const [p] of n.links) count(preds, p);
  }
  const PROPS = new Set(["op", "dp", "ap"]);
  const undefinedOf = (m, ok) => [...m].filter(([iri]) => !standardTerm(iri) && !ok(kinds.get(iri))).sort((a, b) => b[1] - a[1]);
  const classesUndefined = undefinedOf(classes, (k) => k === "class");
  const predsUndefined = undefinedOf(preds, (k) => PROPS.has(k));
  const own = (m) => [...m.keys()].filter((iri) => !standardTerm(iri)).length;
  ds._align = {
    sig, tboxEmpty: kinds.size === 0, classesUndefined, predsUndefined,
    classes: own(classes), preds: own(preds),
    defined: own(classes) - classesUndefined.length + own(preds) - predsUndefined.length,
  };
  return ds._align;
}
/** Warnings for the Problems panel: one per dataset and kind of term. */
function alignmentProblems() {
  const out = [];
  for (const ds of datasets) {
    const a = datasetAlignment(ds);
    if (a.tboxEmpty) continue;
    const list = (terms) => terms.slice(0, 4).map(([iri]) => compactIri(iri, ds)).join(", ") + (terms.length > 4 ? ` and ${terms.length - 4} more` : "");
    const sel = { kind: "dataset", dsId: ds.id };
    if (a.classesUndefined.length) out.push({ sev: "warning", sel,
      msg: `${ds.name}: ${a.classesUndefined.length} of ${a.classes} classes are not defined in the TBox: ${list(a.classesUndefined)}` });
    if (a.predsUndefined.length) out.push({ sev: "warning", sel,
      msg: `${ds.name}: ${a.predsUndefined.length} of ${a.preds} predicates are not properties of the TBox: ${list(a.predsUndefined)}` });
  }
  return out;
}
/** Show a dataset's alignment report in the ABox inspector. */
function showAlignment(dsId) {
  const i = datasets.findIndex((d) => d.id === dsId);
  if (i < 0) return;
  datasetIndex = i;
  const ds = datasets[i];
  ds.view.selected = null;
  ds.newInstance = false;
  mainView = "instances";
  $("problems-panel").hidden = true;
  render();
}
function alignmentSection(ds) {
  const a = datasetAlignment(ds);
  if (a.tboxEmpty) {
    return h("div", { class: "section" }, h("span", { class: "section-title", text: "Alignment" }),
      h("div", { class: "empty", text: "This project has no TBox terms to compare with." }));
  }
  const terms = (title, list, total) => h("div", { class: "align-group" },
    h("div", { class: "small", text: `${title}: ${total - list.length} of ${total} defined in the TBox` }),
    list.length ? h("ul", { class: "align-list" }, list.slice(0, 30).map(([iri, n]) => h("li", {},
      h("span", { class: "mono", title: iri, text: compactIri(iri, ds) }), h("span", { class: "muted small", text: `${n} ${n === 1 ? "use" : "uses"}` }))),
      list.length > 30 ? h("li", { class: "muted small", text: `${list.length - 30} more` }) : null) : null);
  return h("div", { class: "section alignment" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: `Alignment with ${docLabel(captureDoc())}` })),
    a.classesUndefined.length || a.predsUndefined.length
      ? h("div", { class: "callout warn", text: "These terms are used in the data but not defined in the project's TBox or its open imports. Add them to the TBox, or check the IRIs." })
      : h("div", { class: "empty", text: "Every class and predicate of this dataset is defined in the TBox." }),
    terms("Classes", a.classesUndefined, a.classes),
    terms("Predicates", a.predsUndefined, a.preds));
}

const OWL_NAMED_INDIVIDUAL = "http://www.w3.org/2002/07/owl#NamedIndividual";
/**
 * The types worth showing on a card or in a list: owl:NamedIndividual only
 * declares the IRI an individual, so it is left out next to a real class.
 * The inspector still lists every rdf:type.
 */
function shownTypes(n) {
  const real = n.types.filter((t) => t !== OWL_NAMED_INDIVIDUAL);
  return real.length ? real : n.types;
}
/** Whether a dataset declares most of its named instances as owl:NamedIndividual (OWL style). */
function declaresIndividuals(ds) {
  const named = ds.order.filter((id) => !id.startsWith("_:") && ds.nodes.get(id).described);
  return named.length > 0 && named.filter((id) => ds.nodes.get(id).types.includes(OWL_NAMED_INDIVIDUAL)).length * 2 >= named.length;
}

/** The short name of an instance: its local name, or the blank node label. */
function instanceLabel(id) {
  if (id.startsWith("_:")) return id;
  return id.split(/[/#:]/).filter(Boolean).at(-1) || id;
}

/** prefix:local with the dataset's own prefixes, then the project's. */
function compactIri(iri, ds = currentDataset()) {
  if (iri.startsWith("_:")) return iri;
  let best = null;
  const tryNs = (pfx, ns) => {
    if (ns && iri.startsWith(ns) && iri.length > ns.length && (!best || ns.length > best[1].length) &&
      /^[\w.-]+$/u.test(iri.slice(ns.length))) best = [pfx, ns];
  };
  for (const [pfx, ns] of Object.entries(datasetPrefixes(ds))) tryNs(pfx, ns);
  return best ? `${best[0]}:${iri.slice(best[1].length)}` : `<${iri}>`;
}

/** The prefixes for a dataset's IRIs: its own, then the project's for names it does not bind. */
function datasetPrefixes(ds) { return { ...knownPrefixes(), ...(ds?.prefixes || {}) }; }

function literalText({ lexical, datatype, lang }) {
  return lang ? `"${lexical}"@${lang}` : datatype && datatype !== `${XSD_NS}string` ? lexical : `"${lexical}"`;
}

/** Instances of a class IRI in a dataset. */
function instancesOf(ds, classIri) {
  return ds.order.filter((id) => ds.nodes.get(id).types.includes(classIri));
}

/** Distinct neighbours of a node, outgoing links first, each with its predicates. */
/** How many other nodes a node links to or is linked from, as neighbours() would list them. */
function neighbourCount(n, inferred) {
  const others = new Set();
  for (const [, o] of n.links) others.add(o);
  for (const [s] of n.incoming) others.add(s);
  for (const [, o] of inferred?.links || []) others.add(o);
  for (const [s] of inferred?.incoming || []) others.add(s);
  others.delete(n.id);
  return others.size;
}
function neighbours(ds, id, inferred) {
  const n = ds.nodes.get(id);
  const out = new Map();
  const add = (other, p, dir, derived = false) => {
    if (other === id) return;
    const e = out.get(other) || { id: other, preds: [], dir, derived };
    e.preds.push(p);
    out.set(other, e);
  };
  for (const [p, o] of n.links) add(o, p, "out");
  for (const [s, p] of n.incoming) add(s, p, "in");
  for (const [p, o] of inferred?.links || []) add(o, p, "out", true);
  for (const [s, p] of inferred?.incoming || []) add(s, p, "in", true);
  const rank = (e) => (e.derived ? 2 : 0) + (e.dir === "out" ? 0 : 1);
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || compactIri(a.preds[0], ds).localeCompare(compactIri(b.preds[0], ds)) ||
    a.id.localeCompare(b.id));
}

/**
 * The focus's neighbourhood up to view.hops, laid out in layers like the TBox
 * canvas: what a node links to sits a layer above it (as a superclass sits
 * above its subclass), what links to it a layer below. Each node shows its
 * first `limits[id]` neighbours; the rest fold into "+N more".
 */
/** "All" draws the whole dataset up to this many nodes; larger ones keep the neighbourhood view. */
const ALL_LIMIT = 500;
const showsAll = (ds) => ds.view.hops === "all" && ds.nodes.size <= ALL_LIMIT;

function neighbourhood(ds) {
  const v = ds.view;
  const all = showsAll(ds);
  const inferred = inferredFor(ds)?.links;
  const placed = new Map();
  const folds = [];
  // One layered component around `root`: unlimited and unfolded for "All".
  const component = (root) => {
    const start = { id: root, depth: 0, level: 0 };
    placed.set(root, start);
    const items = [start], compFolds = [];
    let frontier = [start];
    for (let depth = 1; depth <= (all ? Infinity : v.hops) && frontier.length; depth++) {
      const next = [];
      for (const parent of frontier) {
        const fresh = neighbours(ds, parent.id, inferred?.get(parent.id)).filter((e) => !placed.has(e.id));
        const limit = all ? Infinity : v.limits[parent.id] || NEIGHBOR_PAGE;
        const step = (e) => parent.level + (e.dir === "out" ? -1 : 1);
        for (const e of fresh.slice(0, limit)) {
          const item = { id: e.id, depth, parent: parent.id, level: step(e) };
          placed.set(e.id, item);
          items.push(item);
          next.push(item);
        }
        if (fresh.length > limit) compFolds.push({ fold: true, parent: parent.id, hidden: fresh.length - limit, level: step(fresh[limit]) });
      }
      frontier = next;
    }
    layoutLayers([...items, ...compFolds], placed, root);
    folds.push(...compFolds);
    return items;
  };
  component(v.focus);
  if (all) {
    // The other connected parts, best connected first, side by side to the
    // right; single unconnected nodes end in a grid.
    const right = (items) => Math.max(...items.map((i) => i.x));
    let x0 = right([...placed.values()]) + LAYER_X * 1.5;
    const singles = [];
    const rest = ds.order.filter((id) => !placed.has(id));
    const degree = new Map(rest.map((id) => [id, neighbourCount(ds.nodes.get(id), inferred?.get(id))]));
    rest.sort((a, b) => degree.get(b) - degree.get(a));
    for (const id of rest) {
      if (placed.has(id)) continue;
      if (!degree.get(id)) { singles.push(id); continue; }
      const items = component(id);
      const left = Math.min(...items.map((i) => i.x));
      for (const i of items) i.x += x0 - left;
      x0 = right(items) + LAYER_X * 1.5;
    }
    const cols = Math.max(4, Math.ceil(Math.sqrt(singles.length)));
    singles.forEach((id, k) => placed.set(id, { id, depth: 0, level: 0, x: Math.round(x0 + (k % cols) * LAYER_X), y: Math.floor(k / cols) * (LAYER_WRAP_Y - 40) }));
  }
  // Cards created on the canvas stay shown where they were made, linked or
  // not, until the layout changes or Re-layout.
  const own = v.moved?.key === layoutKey(v) ? v.moved : null;
  for (const id of own?.pinned || []) if (!placed.has(id) && ds.nodes.has(id)) placed.set(id, { id, depth: 0, level: 0, x: 0, y: 0 });
  // Cards the user dragged keep their place while the layout stays the same
  // (focus, depth and expansion); their "+N more" folds move with them.
  const moves = own ? own.pos : null;
  if (moves) {
    const delta = new Map();
    for (const item of placed.values()) {
      const m = moves[item.id];
      if (m) { delta.set(item.id, [m.x - item.x, m.y - item.y]); item.x = m.x; item.y = m.y; }
    }
    for (const f of folds) { const d = delta.get(f.parent); if (d) { f.x += d[0]; f.y += d[1]; } }
  }
  // Every object link between shown nodes, one line per pair with all its predicates.
  const visibleEdges = (links, selfLinks) => {
    const edges = new Map();
    for (const id of placed.keys()) {
      for (const [p, o] of links(id)) {
        if (!placed.has(o) || (!selfLinks && o === id)) continue;
        const key = `${id}\n${o}`;
        const e = edges.get(key) || { from: id, to: o, preds: [] };
        e.preds.push(p);
        edges.set(key, e);
      }
    }
    return [...edges.values()];
  };
  return {
    items: [...placed.values()], folds,
    edges: visibleEdges((id) => ds.nodes.get(id).links, false),
    inferredEdges: inferred ? visibleEdges((id) => inferred.get(id)?.links || [], true) : [],
  };
}

const LAYER_X = 250;        // column pitch, as on the TBox canvas
const LAYER_Y = 220;        // between layers (cards are taller than class cards)
const LAYER_WRAP_Y = 170;   // between the lines of a wrapped layer

/**
 * Sets x/y (card centres) on every item. The focus row keeps a slot right of
 * the focus for its type chips; other rows are ordered by their parents'
 * positions and centred under them. Wide rows wrap away from the focus.
 */
/** What the automatic layout depends on: dragged positions belong to one layout. */
function layoutKey(v) { return JSON.stringify([v.focus, v.hops, v.limits]); }

function layoutLayers(all, placed, focus) {
  const perLine = Math.max(6, Math.ceil(Math.sqrt(all.length) * 1.4));
  const levels = [...new Set(all.map((i) => i.level))].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  const lineCount = {};
  for (const level of levels) {
    let row = all.filter((i) => i.level === level);
    const parentX = (i) => (i.parent && placed.get(i.parent).x != null ? placed.get(i.parent).x : 0);
    if (level === 0) {
      const others = row.filter((i) => i.id !== focus);
      const left = others.slice(0, Math.floor(others.length / 2)), right = others.slice(left.length);
      row = [...left, placed.get(focus), ...right];
    } else {
      row.sort((a, b) => parentX(a) - parentX(b));
    }
    const width = level === 0 ? row.length : perLine;   // the focus row stays one line
    const lines = [];
    for (let i = 0; i < row.length; i += width) lines.push(row.slice(i, i + width));
    lineCount[level] = lines.length;
    lines.forEach((line, li) => {
      const real = line.filter((i) => !i.types);
      const centre = level === 0 ? -(line.indexOf(placed.get(focus)) - (line.length - 1) / 2) * LAYER_X
        : Math.round(real.reduce((a, i) => a + parentX(i), 0) / real.length);
      const y = layerY(level, li, lineCount);
      line.forEach((item, i) => {
        // Wrapped lines shift by part of a column so their links pass between the cards of the lines before.
        item.x = Math.round(centre + (i - (line.length - 1) / 2 + li / lines.length) * LAYER_X);
        item.y = y;
      });
    });
  }
}

/** The y of line `li` of a layer, counting the wrapped lines of the layers between it and the focus. */
function layerY(level, li, lineCount) {
  if (!level) return 0;
  const dir = Math.sign(level);
  let y = 0;
  for (let l = dir; ; l += dir) {
    y += LAYER_Y;
    if (l === level) return dir * (y + li * LAYER_WRAP_Y);
    y += ((lineCount[l] || 1) - 1) * LAYER_WRAP_Y;
  }
}

// ---- rendering

function renderInstancesView() {
  const ds = currentDataset();
  clearStaleReasoning(ds);
  const on = mainView === "instances";
  $("instance-view").hidden = !on;
  $("instances-count").textContent = datasets.length ? String(datasets.length) : "";
  $("ontology-shortcuts").textContent = on ? "Drag to pan · Ctrl + wheel to zoom · double-click a card to focus, empty space to add · drag a card's dot to link" : "Ctrl+Z undo · Del delete · Esc deselect";
  if (!on) return;
  renderDatasetList();
  renderReasoningStatus(ds);
  renderInstanceList(ds);
  renderInstanceGraph(ds);
  renderInstanceInspector(ds);
  renderDraftChip(ds);
  const report = ds && ds.report;
  $("instance-report").replaceChildren(report && !report.closed ? reportPanel(report) : "");
  $("instance-report-btn").hidden = !(report && report.closed);
  const a = ds && datasetAlignment(ds);
  const missing = a && !a.tboxEmpty ? a.classesUndefined.length + a.predsUndefined.length : 0;
  $("instance-align").hidden = !missing;
  $("instance-align").textContent = `${missing} ${missing === 1 ? "term" : "terms"} not in TBox`;
  const classes = P.classes.length;
  $("counts").textContent = ds
    ? `${ds.name} · ${ds.nodes.size} ${ds.nodes.size === 1 ? "node" : "nodes"} · ${ds.triples} ${ds.triples === 1 ? "triple" : "triples"} · ${classes ? `TBox: ${classes} ${classes === 1 ? "class" : "classes"}` : "No TBox"}`
    : "No instance data";
}

function renderDatasetList() {
  $("dataset-list").replaceChildren(...datasets.map((ds, i) => h("div", { class: "dataset-row" }, h("button", {
    type: "button", class: `term dataset${i === datasetIndex ? " selected" : ""}`, title: ds.name,
    "aria-current": i === datasetIndex ? "true" : null, "data-dataset": ds.name,
    onclick: () => switchDataset(i),
  }, h("span", { class: "id", text: ds.name }),
  ds.dirty ? h("span", { class: "tab-dirty", "aria-label": "edited since the last export", title: "Edited since the last export" })
    : ds.unconfirmed ? h("span", { class: "tab-dirty unconfirmed", "aria-label": "download not confirmed", title: "Exported as a download; the browser cannot confirm that it was saved" }) : null,
  h("span", { class: "tag", text: `${ds.triples}` })),
  h("button", { type: "button", class: "dataset-close", "aria-label": `Close ${ds.name}`, title: "Unbind this dataset from the project", text: "×",
    onclick: () => closeDataset(i) }))),
  ...(datasets.length ? [] : [h("div", { class: "empty", text: "None bound to this project." })]));
}

function renderInstanceList(ds) {
  const list = $("instance-subject-list");
  const search = $("instance-search");
  search.disabled = !ds;
  if (!ds) {
    list.replaceChildren();
    $("instance-pages").hidden = true;
    $("instance-count").textContent = "";
    return;
  }
  if (document.activeElement !== search) search.value = ds.view.query;
  const q = ds.view.query.trim().toLowerCase();
  const marks = datasetMarks(ds);
  const toggle = $("instance-problems");
  toggle.hidden = !marks || !marks.size;
  if (!marks) ds.view.problems = false;
  toggle.setAttribute("aria-pressed", String(Boolean(ds.view.problems)));
  toggle.textContent = marks ? `${marks.size} with results` : "";
  const shown = ds.view.problems ? ds.order.filter((id) => marks.has(id)) : ds.order;
  const matches = q ? shown.filter((id) => id.toLowerCase().includes(q) ||
    ds.nodes.get(id).types.some((t) => compactIri(t, ds).toLowerCase().includes(q))) : shown;
  const pages = Math.max(1, Math.ceil(matches.length / SUBJECTS_PER_PAGE));
  ds.view.page = Math.min(ds.view.page, pages - 1);
  const start = ds.view.page * SUBJECTS_PER_PAGE;
  const visible = matches.slice(start, start + SUBJECTS_PER_PAGE);
  $("instance-count").textContent = q || ds.view.problems ? `${matches.length} of ${ds.order.length}` : String(ds.order.length);
  list.replaceChildren(...visible.map((id) => {
    const n = ds.nodes.get(id);
    const label = instanceLabel(id);
    return h("button", {
      type: "button", class: `instance-subject${n.described ? "" : " external"}`, title: id, "aria-label": id,
      "aria-pressed": String(id === ds.view.selected),
      onclick: () => showInstance(id),
    }, marks && marks.has(id) ? countBadge(marks.get(id)) : null,
    h("span", { class: "instance-subject-name mono", text: label }),
    h("span", { class: "instance-subject-type muted",
      text: n.described ? shownTypes(n).map((t) => compactIri(t, ds)).join(", ") : "not described in this dataset" }),
    ds.labelCounts.get(label) > 1 ? h("span", { class: "instance-subject-iri muted mono", text: id }) : null);
  }), ...(matches.length ? [] : [h("div", { class: "empty", text: "No instances match." })]));
  $("instance-pages").hidden = matches.length <= SUBJECTS_PER_PAGE;
  $("instance-prev").disabled = ds.view.page === 0;
  $("instance-next").disabled = start + visible.length >= matches.length;
  $("instance-page").textContent = `${start + 1}–${start + visible.length} of ${matches.length}`;
}

/** The part of the graph canvas that the report panel leaves visible. */
function graphArea() {
  const r = $("instance-canvas").getBoundingClientRect();
  return { width: r.width, height: Math.max(120, r.height - $("instance-report").offsetHeight) };
}
function instanceViewport(ds) {
  if (!ds.view.viewport) {
    const r = graphArea();
    if (!r.width) return { x: 0, y: 0, zoom: 1 };
    ds.view.viewport = { x: Math.round(r.width / 2), y: Math.round(r.height / 2 - 10), zoom: 1 };
  }
  return ds.view.viewport;
}
function applyInstanceViewport(ds) {
  const v = instanceViewport(ds);
  $("instance-world").style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
  $("instance-zoom").textContent = `${Math.round(v.zoom * 100)}%`;
}

function renderInstanceGraph(ds) {
  const world = $("instance-world"), edgeSvg = $("instance-edge-lines");
  const inferred = inferredFor(ds);
  $("instance-inference-key").hidden = !inferred?.types?.size && !inferred?.links?.size;
  $("instance-empty").hidden = Boolean(ds && ds.view.focus);
  $("instance-target").textContent = ds ? ds.name : "No dataset";
  $("instance-target").title = ds ? `Active dataset: ${ds.name}` : "";
  $("instance-hops").disabled = !ds;
  const allOpt = $("instance-hops").querySelector('option[value="all"]');
  allOpt.disabled = Boolean(ds && ds.nodes.size > ALL_LIMIT);
  allOpt.textContent = allOpt.disabled ? `All (over ${ALL_LIMIT} nodes)` : "All";
  // Too large for "All" (it grew, or the option was chosen before): two hops.
  if (ds && ds.view.hops === "all" && !showsAll(ds)) ds.view.hops = 2;
  $("instance-hops").value = String(ds ? ds.view.hops : 1);
  $("instance-relayout").hidden = !(ds && ds.view.moved?.key === layoutKey(ds.view) && Object.keys(ds.view.moved.pos).length);
  $("instance-validate").hidden = !ds;
  world.querySelectorAll(".inode, .elabel").forEach((el) => el.remove());
  edgeSvg.replaceChildren();
  $("instance-empty-text").textContent = ds ? "This dataset has no statements yet. Double-click here, or use + next to Instances, to create an instance."
    : "Open instance data (Turtle) to browse it here, or start a new dataset for this project's classes. No ontology or SHACL shapes are needed to open data.";
  $("instance-empty-btn").parentElement.hidden = Boolean(ds);
  if (!ds || !ds.view.focus) return;
  const v = ds.view;
  const { items, folds, edges, inferredEdges } = neighbourhood(ds);
  const typeLink = (t) => {
    const ci = classIndexOf(t);
    const name = compactIri(t, ds);
    return ci >= 0
      ? h("span", { class: "ctype defined", role: "link", tabindex: "0", title: `View class ${name} in the TBox`, text: name,
        onclick: (ev) => { ev.stopPropagation(); jumpToClass(ci); },
        onkeydown: (ev) => { if (ev.key === "Enter") { ev.stopPropagation(); jumpToClass(ci); } } })
      : h("span", { class: "ctype", title: `${t}: not defined in this project's TBox`, text: name });
  };
  const els = new Map();
  const marks = datasetMarks(ds);
  for (const item of items) {
    const n = ds.nodes.get(item.id);
    const inferredTypes = inferred?.types?.get(item.id) || [];
    const lits = n.literals.slice(0, 3);
    const draft = ds.drafts.has(item.id) ? nodeDraft(ds, item.id) : null;
    const el = h("div", {
      class: `inode${n.described ? "" : " external"}${item.id === v.focus ? " focus" : ""}${item.id === v.selected ? " selected" : ""}${draft?.changes.length ? draft.errors ? " draft-error" : " drafted" : ""}${markClass(marks, item.id)}`,
      "data-id": item.id, title: item.id, style: `left:${item.x}px;top:${item.y}px;width:${INODE_W}px`,
      onclick: (ev) => { ev.stopPropagation(); selectInstance(item.id); },
      ondblclick: (ev) => { ev.stopPropagation(); focusInstance(item.id); },
    },
    h("span", { class: "ihandle", "data-link": item.id, title: "Drag onto another instance to link them, or onto empty space for a new one" }),
    marks && marks.has(item.id) ? countBadge(marks.get(item.id)) : null,
    h("div", { class: "inode-head" },
      h("div", { class: "inode-title", text: instanceLabel(item.id) }),
      // Each type a class link: a class the TBox defines opens it there.
      h("div", { class: "inode-type mono" }, n.described
        ? (n.types.length ? ["a ", ...shownTypes(n).flatMap((t, i) => [i ? ", " : null, typeLink(t)])] : compactIri(item.id, ds))
        : "not described here"),
      inferredTypes.slice(0, 3).map((t) => h("div", { class: "inode-type inferred mono" },
        h("span", { class: "sr-only", text: "Inferred type: " }), typeLink(t))),
      inferredTypes.length > 3 ? h("div", { class: "inode-type inferred mono",
        text: `+${inferredTypes.length - 3} inferred in inspector` }) : null),
    lits.map(([p, lit]) => {
      // A drafted value shows on the node before Apply: amber, or red when invalid.
      const c = draft?.changes.find((x) => x.r.orig && x.r.orig.p === p && sameTerm(x.r.orig.o, lit));
      const shown = c ? (c.r.removed ? "removed" : c.r.value) : literalText(lit);
      return h("div", { class: `inode-lit mono${c ? c.error ? " draft-err" : " draft" : ""}` },
        h("span", { class: "p", text: compactIri(p, ds) }), h("span", { class: "v", text: shown }));
    }),
    n.literals.length > lits.length ? h("div", { class: "inode-more muted", text: `+${n.literals.length - lits.length} more values` }) : null,
    draft?.changes.length ? h("div", { class: "inode-draft", text: `${draft.changes.length} not applied${draft.errors ? ` · ${draft.errors} ${draft.errors === 1 ? "error" : "errors"}` : ""}` }) : null);
    world.append(el);
    els.set(item.id, { el, item });
  }
  // The instance being created on the canvas, and the link to it.
  const pending = ds.newInstance?.at;
  if (pending) {
    world.append(h("div", { class: "inode ghost", style: `left:${pending.x}px;top:${pending.y}px;width:${INODE_W}px` },
      h("div", { class: "inode-head" }, h("div", { class: "inode-title", text: "New instance" }),
        h("div", { class: "inode-type mono", text: ds.newInstance.link ? `← ${compactIri(ds.newInstance.link.p, ds)}` : "fill in the form" }))));
  }
  for (const f of folds) {
    world.append(h("button", {
      type: "button", class: "inode fold", style: `left:${f.x}px;top:${f.y}px`,
      title: `Show ${Math.min(NEIGHBOR_PAGE, f.hidden)} more neighbours of ${instanceLabel(f.parent)}`,
      onclick: (ev) => { ev.stopPropagation(); expandNeighbours(f.parent); },
    }, `+${f.hidden} more`));
  }
  // Lines are clipped to the card borders so the arrowheads stay visible.
  // Card sizes are read all at once, before any line or label is added:
  // reading one after each addition laid the page out again for every edge,
  // quadratic in the cards (2,000 cards took 6 s).
  const sizes = new Map([...els].map(([id, { el }]) => [id, { w: el.offsetWidth / 2, h: el.offsetHeight / 2 }]));
  const box = (id) => { const { item } = els.get(id); return { x: item.x, y: item.y, ...sizes.get(id) }; };
  const clip = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.min(dx ? b.w / Math.abs(dx) : Infinity, dy ? b.h / Math.abs(dy) : Infinity, 1);
    return { x: b.x - dx * t, y: b.y - dy * t };
  };
  for (const f of folds) {
    const p = box(f.parent);
    const a = clip({ x: f.x, y: f.y }, p);
    edgeSvg.append(svg("line", { class: "iedge fold", x1: a.x, y1: a.y, x2: f.x, y2: f.y }));
  }
  // Several links with the same predicates into one node, or out of one node,
  // share a single label by that node.
  const labelOf = (e) => e.preds.map((p) => compactIri(p, ds)).join(" · ");
  const groups = new Map(), paths = new Map();
  for (const edge of [...edges, ...inferredEdges]) {
    const key = [edge.from, edge.to].sort().join("\n");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  for (const group of groups.values()) {
    group.forEach((edge, slot) => {
      paths.set(edge, instanceEdgePath(box(edge.from), box(edge.to), edge, slot, group.length));
    });
  }
  const fanIn = new Map(), fanOut = new Map();
  for (const e of edges) {
    const k = `${e.to}\n${labelOf(e)}`, o = `${e.from}\n${labelOf(e)}`;
    fanIn.set(k, [...(fanIn.get(k) || []), e]);
    fanOut.set(o, [...(fanOut.get(o) || []), e]);
  }
  for (const e of edges) {
    const a = box(e.from), b = box(e.to);
    const { d, x, y } = paths.get(e);
    const on = e.from === v.selected || e.to === v.selected;
    edgeSvg.append(svg("path", { class: `iedge${on ? " on" : ""}`, d,
      "marker-end": on ? "url(#imk-on)" : "url(#imk)" }));
    const group = fanIn.get(`${e.to}\n${labelOf(e)}`);
    const side = Math.sign(a.y - b.y);
    if (group.length > 2 && side) {
      // One label by the shared end (drawn with the group's first link), plus the selected link's own.
      if (e === group[0]) world.append(h("span", { class: `elabel mono${e.to === v.selected ? " on" : ""}`, title: e.preds.join("\n"),
        style: `left:${b.x}px;top:${b.y + side * (b.h + 26)}px`, text: `${labelOf(e)} ×${group.length}` }));
      if (e.from !== v.selected) continue;
    } else {
      const out = fanOut.get(`${e.from}\n${labelOf(e)}`);
      const away = Math.sign(b.y - a.y);
      if (out.length > 2 && away && out.every((x) => Math.sign(box(x.to).y - a.y) === away)) {
        if (e === out[0]) world.append(h("span", { class: `elabel mono${e.from === v.selected ? " on" : ""}`, title: e.preds.join("\n"),
          style: `left:${a.x}px;top:${a.y + away * (a.h + 26)}px`, text: `${labelOf(e)} ×${out.length}` }));
        if (e.to !== v.selected) continue;
      }
    }
    world.append(h("span", { class: `elabel mono${on ? " on" : ""}`, title: e.preds.join("\n"),
      style: `left:${x}px;top:${y}px`, text: labelOf(e) }));
  }
  const inferredLabels = [];
  for (const e of inferredEdges) {
    const { d, x, y } = paths.get(e);
    const on = e.from === v.selected || e.to === v.selected;
    edgeSvg.append(svg("path", { class: `iedge inferred${on ? " on" : ""}`, d,
      "data-from": e.from, "data-to": e.to, "marker-end": "url(#imk-inferred)" }));
    const el = h("span", { class: "elabel inferred mono", title: e.preds.join("\n"),
      style: `left:${x}px;top:${y}px`, text: labelOf(e) });
    world.append(el);
    inferredLabels.push({ el, x, y });
  }
  // A dataset shown for the first time (or re-centred) fits its neighbourhood;
  // after that the viewport is the user's and is kept.
  if (!ds.view.viewport) {
    const boxes = [...els.keys()].map(box);
    for (const f of folds) boxes.push({ x: f.x, y: f.y, w: 50, h: 14 });
    for (const { el, x, y } of inferredLabels) boxes.push({ x, y, w: el.offsetWidth / 2, h: el.offsetHeight / 2 });
    ds.view.viewport = fitBoxes(boxes);
  }
  applyInstanceViewport(ds);
}

function instanceEdgePath(a, b, edge, slot, count) {
  if (edge.from === edge.to) {
    const right = a.x + a.w, reach = 96 + slot * 48;
    return { d: `M${right} ${a.y} C${right + reach} ${a.y - 72} ${right + reach} ${a.y + 72} ${right} ${a.y}`,
      x: right + 0.75 * reach, y: a.y };
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  // Reversing an edge swaps the same two side midpoints.
  const horizontal = Math.abs(dx) > Math.abs(dy);
  const sx = horizontal ? Math.sign(dx) : 0, sy = horizontal ? 0 : Math.sign(dy);
  const start = { x: a.x + sx * a.w, y: a.y + sy * a.h };
  const end = { x: b.x - sx * b.w, y: b.y - sy * b.h };
  const mx = (start.x + end.x) / 2, my = (start.y + end.y) / 2;
  if (count === 1) return { d: `M${start.x} ${start.y} L${end.x} ${end.y}`, x: mx, y: my };
  // Use one normal for both directions and place slots symmetrically about the chord.
  const vx = end.x - start.x, vy = end.y - start.y;
  const length = Math.hypot(vx, vy) || 1;
  const lane = slot - (count - 1) / 2;
  const bend = lane * Math.min(136, length * 0.4) * (edge.from > edge.to ? -1 : 1);
  const cx = mx - vy / length * bend, cy = my + vx / length * bend;
  // Stagger opposite labels along their arcs when both links share endpoints.
  const t = 0.3, u = 1 - t;
  return { d: `M${start.x} ${start.y} Q${cx} ${cy} ${end.x} ${end.y}`,
    x: u*u*start.x + 2*u*t*cx + t*t*end.x, y: u*u*start.y + 2*u*t*cy + t*t*end.y };
}

/** A viewport showing all boxes (centre and half sizes in world units), at most 100%. */
function fitBoxes(boxes) {
  const r = graphArea();
  const x0 = Math.min(...boxes.map((b) => b.x - b.w)) - 30, x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 30;
  const y0 = Math.min(...boxes.map((b) => b.y - b.h)) - 60, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 60;
  const zoom = Math.min(1, Math.max(0.2, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
  return { x: Math.round(r.width / 2 - ((x0 + x1) / 2) * zoom), y: Math.round(r.height / 2 - ((y0 + y1) / 2) * zoom), zoom: Math.round(zoom * 1000) / 1000 };
}

function renderInstanceInspector(ds) {
  const panel = $("instance-inspector");
  const id = ds && ds.view.selected;
  if (ds) fillEditorLists(ds);
  if (!id || ds.newInstance) {
    panel.replaceChildren(h("div", { class: "insp-head" }, h("div", { class: "insp-kind", text: "Instances" }),
      h("div", { class: "insp-title", text: ds ? ds.name : "No dataset" })),
    h("div", { class: "insp-body" }, ds?.newInstance ? newInstanceForm(ds) : h("div", { class: "empty", text: ds
      ? "Select an instance in the list or on the graph, or create one with + next to Instances." : "Bind instance data to this project with Open instance data." }),
    ds && !ds.newInstance ? alignmentSection(ds) : null));
    return;
  }
  const n = ds.nodes.get(id);
  const ref = (other) => h("button", { type: "button", class: "link-btn mono iref", title: other, text: compactIri(other, ds),
    onclick: () => showInstance(other) });
  const kind = id.startsWith("_:") ? "Blank node" : n.described ? "Instance" : "External IRI";
  const typeButtons = n.types.map((t) => {
    const ci = classIndexOf(t);
    return ci >= 0 ? h("button", { type: "button", class: "btn small", text: `↗ View class ${compactIri(t, ds)}`, onclick: () => jumpToClass(ci) }) : null;
  });
  panel.replaceChildren(
    h("div", { class: "insp-head" }, h("div", { class: `insp-kind individual${n.described ? "" : " ext"}`, text: `${kind} · ${ds.name}` }),
      h("div", { class: "insp-title", text: compactIri(id, ds) }),
      id.startsWith("_:") ? null : h("div", { class: "insp-sub mono iri", text: id })),
    h("div", { class: "insp-body" },
      h("div", { class: "insp-actions" },
        id === ds.view.focus ? null : h("button", { type: "button", class: "btn small", text: "Set as focus", onclick: () => focusInstance(id) }),
        typeButtons,
        n.described || n.incoming.length ? h("button", { type: "button", class: "btn small danger", text: "Delete instance",
          title: "Remove every statement about this instance and every link to it", onclick: () => deleteInstance(ds, id) }) : null),
      n.described ? null : h("div", { class: "callout", text: "No statements in this dataset have this IRI as subject. It stays visible because other instances refer to it." }),
      resultsSection(ds, id),
      statementEditor(ds, id),
      h("div", { id: "inferred-types", class: "section", hidden: true }),
      h("div", { id: "inferred-links", class: "section", hidden: true }),
      h("div", { class: "section" },
        h("span", { class: "section-title", text: `Referenced by ${n.incoming.length}` }),
        n.incoming.length ? n.incoming.map(([s, p]) => h("div", { class: "iref-row" }, ref(s), h("span", { class: "mono muted small", text: compactIri(p, ds) })))
          : h("div", { class: "empty", text: "None." }))));
  renderInferredStatements(ds);
}

function renderInferredStatements(ds) {
  const section = $("inferred-types");
  if (!section) return;
  const inferred = inferredFor(ds);
  const id = ds.view.selected;
  const types = inferred?.types?.get(id) || [];
  section.hidden = !types.length;
  section.replaceChildren(...(types.length ? [
    h("span", { class: "section-title", text: "Inferred types" }),
    ...types.map((t) => {
      const ci = classIndexOf(t);
      const attrs = { class: "inferred-type mono", title: t, text: compactIri(t, ds) };
      return ci < 0 ? h("div", attrs) : h("button", {
        ...attrs, class: `${attrs.class} link-btn iref`, type: "button", onclick: () => jumpToClass(ci),
      });
    }),
  ] : []));
  const links = $("inferred-links");
  const node = inferred?.links?.get(id);
  links.hidden = !node;
  const row = (other, p, arrow) => h("div", { class: "iref-row inferred-relation" },
    h("span", { class: "mono small", title: p, text: `${arrow} ${compactIri(p, ds)}` }),
    h("button", { type: "button", class: "link-btn mono iref", title: other, text: compactIri(other, ds),
      onclick: () => showInstance(other) }));
  links.replaceChildren(...(node ? [
    h("span", { class: "section-title", text: "Inferred links" }),
    ...node.links.map(([p, to]) => row(to, p, "→")),
    ...node.incoming.filter(([from]) => from !== id).map(([from, p]) => row(from, p, "←")),
  ] : []));
}

const markClass = (marks, id) => {
  const m = marks && marks.get(id);
  return m ? ` has-${m.Violation ? "violation" : m.Warning ? "warning" : "info"}` : "";
};
/** The selected instance's results from the dataset's last validation, with their rule file. */
function resultsSection(ds, id) {
  const m = datasetMarks(ds)?.get(id);
  if (!m) return null;
  const sources = new Map((ds.report.sources || []).map((x) => [x.id, x.name]));
  return h("div", { class: "section results-section" },
    h("span", { class: "section-title", text: `Validation · ${m.total}` }),
    m.results.map((x) => h("div", { class: "result-row" },
      h("div", { class: "result-line" },
        h("span", { class: `sev ${x.severity === "Violation" ? "error" : x.severity === "Warning" ? "warning" : "info"}`, text: x.severity }),
        x.path ? h("span", { class: "mono small", text: x.path }) : null,
        h("span", { class: "help", text: x.constraint })),
      x.message ? h("div", { class: "small", text: x.message }) : null,
      h("div", { class: "help mono", text: [x.value ? `value ${x.value}` : "", sources.get(x.source) || ""].filter(Boolean).join(" · ") }))));
}

/** The Instances section of a class's inspector: its instances in the bound datasets. */
function classInstancesSection(c) {
  if (!c.id) return null;
  const iri = resolveIri(c.id);
  const add = h("button", { type: "button", class: "link-btn", text: "+ New instance", title: datasets.length ? `Create an instance of ${c.id} in the active dataset` : `Start instance data for this project with an instance of ${c.id}`,
    onclick: () => { if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur(); closeMenu(); startNewInstance(iri); } });
  if (!datasets.length) {
    return h("div", { class: "section" },
      h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Instances" }), add),
      h("div", { class: "empty", text: "No instance data bound to this project." }));
  }
  const ds = currentDataset();
  const mine = instancesOf(ds, iri);
  return h("div", { class: "section" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Instances" }),
      h("span", { class: "section-actions" }, add,
        h("button", { type: "button", class: "link-btn", text: "Open ABox view", onclick: () => setMainView("instances") }))),
    datasets.map((d, i) => h("div", { class: "dataset-count small" },
      h("span", { class: `mono${i === datasetIndex ? " active-target" : ""}`, text: d.name }),
      h("span", { class: "muted", text: i === datasetIndex ? `${mine.length} · active` : String(instancesOf(d, iri).length) }))),
    h("div", { class: "instance-links" }, mine.slice(0, 5).map((id) => h("button", { type: "button", class: "chip-btn mono", title: id,
      onclick: () => showInstance(id), text: compactIri(id, ds) }))),
    mine.length > 5 ? h("div", { class: "empty", text: `${mine.length - 5} more in the ABox view.` }) : null,
    mine.length ? null : h("div", { class: "empty", text: `None in ${ds.name}.` }));
}

// ---- actions (view state only: they never change a dataset's revision)

function selectInstance(id) {
  const ds = currentDataset();
  ds.view.selected = id;
  renderInstancesView();
}
// A new layout (focus, depth or expansion) is fitted into view; selecting and
// switching views or datasets keep the viewport as the user left it.
function focusInstance(id) {
  const ds = currentDataset();
  if (ds.view.focus !== id) ds.view.viewport = null;
  ds.view.focus = id;
  ds.view.selected = id;
  renderInstancesView();
}
/** Show an instance from a list or a link: select it in place when it is drawn, else focus it. */
function showInstance(id) {
  const ds = currentDataset();
  if (!ds || !ds.nodes.has(id)) return;
  if (mainView !== "instances") {
    if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();
    mainView = "instances";
    closeMenu();
  }
  const shown = ds.view.focus && neighbourhood(ds).items.some((it) => it.id === id);
  if (!shown) { ds.view.focus = id; ds.view.viewport = null; }
  ds.view.selected = id;
  render();
}
function expandNeighbours(id) {
  const v = currentDataset().view;
  v.limits[id] = (v.limits[id] || NEIGHBOR_PAGE) + NEIGHBOR_PAGE;
  v.viewport = null;
  renderInstancesView();
}
/** Unbind a dataset from the project. Its history steps go with it. */
function closeDataset(i) {
  const ds = datasets[i];
  if (!ds) return;
  const pending = draftSummary(ds).pending;
  if ((ds.dirty || pending) && !confirm(`Close ${ds.name} and discard its ${ds.dirty ? "changes since the last export" : "edits not applied"}?`)) return;
  if (!ds.dirty && !pending && ds.unconfirmed && !confirm(`${ds.name} was exported as a download, but the browser cannot confirm that it was saved. Close it anyway?`)) return;
  datasets.splice(i, 1);
  undoStack = undoStack.filter((e) => e.dsId !== ds.id);
  redoStack = redoStack.filter((e) => e.dsId !== ds.id);
  if (datasetIndex >= datasets.length || i < datasetIndex) datasetIndex = Math.max(datasets.length ? 0 : -1, datasetIndex - 1);
  if (!datasets.length) datasetIndex = -1;
  toast(`Closed ${ds.name}`);
  scheduleAboxSave();
  render();
}
function switchDataset(i) {
  if (i === datasetIndex || !datasets[i]) return;
  datasetIndex = i;
  render();
}
function jumpToClass(index) {
  mainView = "canvas";
  select({ kind: "class", index }, true);
}

function pageInstanceSubjects(step) {
  const ds = currentDataset();
  ds.view.page += step;
  renderInstanceList(ds);
  $("instance-subject-list").querySelector(".instance-subject")?.focus();
}

function showInstanceError(message) {
  const dialog = $("instance-error");
  $("instance-error-detail").textContent = message;
  if (!dialog.open) dialog.showModal();
}

/** Parse a Turtle file on the server and bind it to the active project as the active dataset. */
async function openInstanceData(file) {
  if (location.protocol === "file:") {
    showInstanceError("Opening instance data needs the local server. Start it with uv run python scripts/gui-server.py.");
    return;
  }
  const owner = docId;
  const mark = (name, start) => performance.measure(`abox-open-${name}`, { start });
  const t0 = performance.now();
  try {
    const res = await fetch("api/instance-data", {
      method: "POST", headers: { "Content-Type": "text/turtle", ...API_HEADERS }, body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (docId !== owner) return;  // the project was switched or replaced meanwhile
    let t = performance.now();
    mark("server", t0);
    const ds = indexDataset(data, file);
    mark("index", t);
    t = performance.now();
    const align = datasetAlignment(ds);
    mark("align", t);
    t = performance.now();
    if (!align.tboxEmpty && align.classes + align.preds > 0 && !align.defined &&
      !confirm(`${file.name} uses none of the classes or properties of ${docLabel(captureDoc())}. It may belong to another ontology. Bind it to this project anyway?`)) return;
    // Start from the best connected named instance; blank nodes stay reachable from the list.
    // Counted once per node and unsorted: neighbours() sorts, which took 40 s on a 35,000-triple file.
    let best = null, bestDegree = -1;
    for (const id of ds.order) {
      const n = ds.nodes.get(id);
      if (id.startsWith("_:") || !n.described) continue;
      const d = neighbourCount(n);
      if (d > bestDegree) { best = id; bestDegree = d; }
    }
    ds.view.focus = ds.view.selected = best || ds.order[0] || null;
    mark("focus", t);
    datasets.push(ds);
    datasetIndex = datasets.length - 1;
    mainView = "instances";
    t = performance.now();
    render();
    mark("render", t);
    mark("total", t0);
    const missing = align.tboxEmpty ? 0 : align.classesUndefined.length + align.predsUndefined.length;
    toast(`Opened ${file.name} as instance data${missing ? ` · ${missing} ${missing === 1 ? "term is" : "terms are"} not in the TBox (see Problems)` : ""}`);
    return true;
  } catch (e) {
    showInstanceError(`${file.name}\n${e.message}`);
  }
}

function exportInstanceTtl() {
  const ds = currentDataset();
  if (!ds) return;
  // An unedited dataset exports its validated original bytes. After an edit
  // the dataset is written from its triples: untouched literals keep their
  // lexical form, datatype and language, and blank nodes keep their links.
  const name = ds.name.replace(/(?:\.ttl)?$/i, ".ttl");
  const content = ds.edited || !ds.file ? datasetTurtle(ds) : ds.file;
  download(content, name, "text/turtle");
  logExport(ds, name, content);
  ds.sinceExport.clear();
  ds.dirty = false;
  ds.unconfirmed = true;  // a download: the browser may have cancelled it
  renderSaveStatus();
  renderDatasetList();
  toast(`Exported ${name}`);
}

// ---- change log and provenance (#33)
//
// Every dataset keeps a log of what happened to it since it was imported or
// created: applied actions, undos and redos with the statements they changed,
// and exports with the SHA-256 of the exported bytes. The log is kept with the
// dataset in IndexedDB; the 20-step undo history is separate and is not.
//
// Export ▸ Provenance writes the versions in that log as PROV-O, beside the
// dataset and never in it: each exported version is a prov:Entity named by
// its hash (RFC 6920 ni: URI) and derived from the version before; the edits
// between two versions are one prov:Activity of SOG, a prov:SoftwareAgent.
// Statement-level changes are logged but not written yet (#33, layer 2).

const APP_NAME = "Simple Ontology Generator";
const APP_VERSION = "0.3.0";  // kept equal to pyproject.toml by tests
const nowIso = () => new Date().toISOString();

function logAction(ds, type, label, ops) {
  if (!ops.length) return;
  (ds.log ||= []).push({ type, time: nowIso(), label, origin: "user", ops });
}
/** Record an export; its hash follows once the bytes are digested. */
function logExport(ds, name, content) {
  const entry = { type: "export", time: nowIso(), name, activity: `urn:uuid:${newId()}`, sha256: null };
  (ds.log ||= []).push(entry);
  entry.pending = sha256Hex(content).then((hex) => {
    entry.sha256 = hex;
    delete entry.pending;
    (ds._logRedo ||= new Set()).add(ds.log.indexOf(entry));
    scheduleAboxSave();
  });
}
async function sha256Hex(content) {
  const bytes = content instanceof Blob ? await content.arrayBuffer() : new TextEncoder().encode(content);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** RFC 6920 name of content by its SHA-256. */
function niIri(hex) {
  const b64 = btoa(String.fromCharCode(...hex.match(/../g).map((x) => parseInt(x, 16))));
  return `ni:///sha-256;${b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}
const provName = (ds) => ds.name.replace(/(?:\.ttl)?$/i, ".prov.ttl");

/**
 * The dataset's versions from its log: the imported file (if any), then each
 * export whose bytes differ from the version before, with the edits that led
 * to it. Edits after the last export are counted in `pending`.
 */
async function datasetVersions(ds) {
  const log = ds.log || [];
  await Promise.all(log.filter((e) => e.pending).map((e) => e.pending));
  const versions = [];
  const start = log[0];
  if (start?.type === "import" && ds.file) {
    versions.push({ sha256: await sha256Hex(ds.file), name: start.name, time: null, imported: true });
  }
  let edits = [];
  for (const e of log) {
    if (e.type === "edit" || e.type === "undo" || e.type === "redo") { edits.push(e); continue; }
    if (e.type !== "export" || !e.sha256) continue;
    const prev = versions.at(-1);
    if (prev && prev.sha256 === e.sha256) { edits = []; continue; }  // the same bytes again
    versions.push({ sha256: e.sha256, name: e.name, time: e.time, activity: e.activity, edits });
    edits = [];
  }
  return { versions, pending: edits.length };
}

function provTurtle(ds, versions) {
  const lit = (v) => JSON.stringify(v);
  const time = (t) => `"${t}"^^xsd:dateTime`;
  const out = [
    "@prefix prov: <http://www.w3.org/ns/prov#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .",
    "",
    `# Provenance of ${ds.name}, written by ${APP_NAME} ${APP_VERSION}.`,
    "# Each version is named by the SHA-256 of its bytes (RFC 6920).",
    "",
    `_:sog a prov:SoftwareAgent ;\n    rdfs:label ${lit(`${APP_NAME} ${APP_VERSION}`)} .`,
  ];
  versions.forEach((v, i) => {
    const prev = versions[i - 1];
    const lines = [`<${niIri(v.sha256)}> a prov:Entity`, `    rdfs:label ${lit(v.imported ? `${v.name} (imported)` : `${v.name} (exported ${v.time})`)}`];
    if (!v.imported) {
      lines.push(`    prov:generatedAtTime ${time(v.time)}`, `    prov:wasGeneratedBy <${v.activity}>`, `    prov:wasAttributedTo _:sog`);
      if (prev) lines.push(`    prov:wasDerivedFrom <${niIri(prev.sha256)}>`);
    }
    out.push("", lines.join(" ;\n") + " .");
    if (v.imported) return;
    const edits = v.edits;
    const counts = ["edit", "undo", "redo"].map((t) => [t, edits.filter((e) => e.type === t).length]).filter(([, n]) => n);
    const what = counts.length ? counts.map(([t, n]) => `${n} ${t === "edit" ? (n === 1 ? "action" : "actions") : (n === 1 ? t : `${t}s`)}`).join(", ") : "no edits";
    const act = [`<${v.activity}> a prov:Activity`, `    rdfs:label ${lit(`Edited in ${APP_NAME}: ${what}`)}`,
      `    prov:startedAtTime ${time(edits[0]?.time ?? v.time)}`, `    prov:endedAtTime ${time(edits.at(-1)?.time ?? v.time)}`,
      `    prov:wasAssociatedWith _:sog`];
    if (prev) act.push(`    prov:used <${niIri(prev.sha256)}>`);
    out.push("", act.join(" ;\n") + " .");
  });
  return out.join("\n") + "\n";
}

async function exportProvenance() {
  const ds = currentDataset();
  if (!ds) return;
  const { versions, pending } = await datasetVersions(ds);
  if (!versions.some((v) => !v.imported)) {
    toast(ds.file && !ds.edited
      ? "Nothing to describe yet: export the instance data first, the provenance describes exported versions."
      : `Export the instance data first: ${pending} ${pending === 1 ? "action is" : "actions are"} not in an exported file yet.`, true);
    return;
  }
  const name = provName(ds);
  download(provTurtle(ds, versions), name, "text/turtle");
  toast(pending
    ? `Exported ${name}. ${pending} ${pending === 1 ? "action" : "actions"} since the last export ${pending === 1 ? "is" : "are"} not described: export the instance data again to include ${pending === 1 ? "it" : "them"}.`
    : `Exported ${name}`);
}

// ---- editing: triples, operations and history (#22)

/** An RDF term as a key: IRIs and blank nodes as they are, literals by lexical form, datatype and language. */
function termKey(o) { return typeof o === "string" ? o : `\u0001${o.lexical}\u0001${o.datatype}\u0001${o.lang.toLowerCase()}`; }
function tripleKey(s, p, o) { return `${s}\u0002${p}\u0002${termKey(o)}`; }
const sameTerm = (a, b) => termKey(a) === termKey(b);

/** How many nodes share each display label (shared labels are told apart). */
function countLabels(ds) {
  ds.labelCounts = new Map();
  for (const id of ds.order) { const l = instanceLabel(id); ds.labelCounts.set(l, (ds.labelCounts.get(l) || 0) + 1); }
}
function datasetNode(ds, id) {
  let n = ds.nodes.get(id);
  if (!n) {
    ds.nodes.set(id, n = { id, described: false, types: [], literals: [], links: [], incoming: [] });
    ds.order.push(id);
    if (ds._seq) ds._seq.set(id, ds.nextSeq++);
  }
  touchNode(ds, id);
  return n;
}
/** Drop a node that no statement mentions any more. */
function pruneNode(ds, id) {
  const n = ds.nodes.get(id);
  if (!n || n.types.length || n.literals.length || n.links.length) return;
  n.described = false;
  if (n.incoming.length) return;
  ds.nodes.delete(id);
  ds.order.splice(ds.order.indexOf(id), 1);
  ds._seq?.delete(id);
}
/**
 * Add a statement; `at` (subject's list) and `inAt` (object's incoming list)
 * put it back in its place. Returns false when it was there.
 */
function addTriple(ds, s, p, o, at = -1, inAt = -1) {
  const key = tripleKey(s, p, o);
  if (ds.keys.has(key)) return false;
  ds.keys.add(key);
  const n = datasetNode(ds, s);
  n.described = true;
  const put = (list, item) => (at >= 0 && at <= list.length ? list.splice(at, 0, item) : list.push(item));
  if (typeof o !== "string") put(n.literals, [p, o]);
  else if (p === RDF_TYPE) put(n.types, o);
  else {
    put(n.links, [p, o]);
    const inc = datasetNode(ds, o).incoming;
    if (inAt >= 0 && inAt <= inc.length) inc.splice(inAt, 0, [s, p]); else inc.push([s, p]);
  }
  ds.triples++;
  return true;
}
/** Remove a statement. Returns where it was ({ at, inAt }), or false when it was not there. */
function removeTriple(ds, s, p, o) {
  const key = tripleKey(s, p, o);
  if (!ds.keys.has(key)) return false;
  ds.keys.delete(key);
  const n = ds.nodes.get(s);
  touchNode(ds, s);
  if (typeof o === "string" && p !== RDF_TYPE) touchNode(ds, o);
  let at = -1, inAt = -1;
  const drop = (list, match) => { const i = list.findIndex(match); if (i >= 0) list.splice(i, 1); return i; };
  if (typeof o !== "string") at = drop(n.literals, ([q, v]) => q === p && sameTerm(v, o));
  else if (p === RDF_TYPE) at = drop(n.types, (t) => t === o);
  else {
    at = drop(n.links, ([q, v]) => q === p && v === o);
    inAt = drop(ds.nodes.get(o).incoming, ([x, q]) => x === s && q === p);
    pruneNode(ds, o);
  }
  pruneNode(ds, s);
  ds.triples--;
  return { at, inAt };
}
const invertOps = (ops) => ops.slice().reverse().map((x) => ({ ...x, op: x.op === "add" ? "remove" : "add" }));

/**
 * Apply operations in order; returns the ones that changed the data. Drafts
 * are rebased afterwards unless the caller applies a batch and rebases once.
 */
function applyDatasetOps(ds, ops, { rebase = true } = {}) {
  // A removal followed by an addition of the same kind of statement is a
  // replacement: the new value takes the old one's place in the list.
  const kind = (x) => (typeof x.o !== "string" ? "lit" : x.p === RDF_TYPE ? "type" : "link");
  // A removal records where the statement was, so that its inverse (undo)
  // puts it back in the same place.
  let last = null;
  const done = [];
  for (const x of ops) {
    const at = x.op === "add" ? x.at ?? (last && last.s === x.s && kind(last) === kind(x) ? last.at : -1) : -1;
    const r = x.op === "add" ? addTriple(ds, x.s, x.p, x.o, at, x.inAt ?? -1) : removeTriple(ds, x.s, x.p, x.o);
    if (r === false) { last = null; continue; }
    const rec = { op: x.op, s: x.s, p: x.p, o: x.o };
    if (x.op === "remove") Object.assign(rec, r);
    done.push(rec);
    last = x.op === "remove" ? rec : null;
  }
  if (!done.length) return done;
  ds.revision++;
  // Net change against the imported graph and the last export: undoing back
  // to either one clears the mark (and exports the original bytes again).
  for (const x of done) {
    const key = tripleKey(x.s, x.p, x.o), d = x.op === "add" ? 1 : -1;
    for (const m of [ds.sinceImport, ds.sinceExport]) { if (m.get(key) === -d) m.delete(key); else m.set(key, d); }
  }
  ds.edited = ds.sinceImport.size > 0;
  ds.dirty = ds.sinceExport.size > 0;
  if (done.length) markUnsaved();
  countLabels(ds);
  if (rebase) rebaseDrafts(ds);
  const v = ds.view;
  if (v.selected && !ds.nodes.has(v.selected)) v.selected = null;
  // Also when the data was empty and came back (undo of the last deletion).
  if (!v.focus || !ds.nodes.has(v.focus)) {
    const next = v.selected || ds.order.find((id) => ds.nodes.get(id).described) || ds.order[0] || null;
    if (next !== v.focus) { v.focus = next; v.viewport = null; }
  }
  return done;
}
/** Apply one recognizable action and record it as one history entry. */
let actionSeq = 0;  // numbers instance-data actions in this page, so equal labels can be told apart
function commitDatasetAction(ds, label, ops, opts) {
  const done = applyDatasetOps(ds, ops, opts);
  if (done.length) {
    pushHistory({ kind: "abox", dsId: ds.id, label, ops: done, seq: ++actionSeq, time: clock() });
    logAction(ds, "edit", label, done);
  }
  return done.length > 0;
}

// ---- inspector editing: drafts, validation and apply (design board 04)
//
// Edits of an instance's statements stay drafts until Apply. Each changed row
// becomes its own history entry; any error blocks the whole batch.

const XSD_TYPES = ["string", "integer", "decimal", "double", "boolean", "date", "dateTime"];
const XSD_LEXICAL = {
  integer: /^[+-]?\d+$/,
  nonNegativeInteger: /^\+?\d+$|^-0+$/,
  positiveInteger: /^\+?0*[1-9]\d*$/,
  decimal: /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/,
  double: /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[+-]?INF|NaN)$/,
  float: /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[+-]?INF|NaN)$/,
  boolean: /^(?:true|false|1|0)$/,
  date: /^-?(?:[1-9]\d{4,}|\d{4})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:Z|[+-]\d\d:\d\d)?$/,
  dateTime: /^-?(?:[1-9]\d{4,}|\d{4})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-4]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/,
  gYear: /^-?(?:[1-9]\d{4,}|\d{4})(?:Z|[+-]\d\d:\d\d)?$/,
};

/** A well-formed BCP 47 language tag (RFC 5646, section 2.1), case-insensitive. */
const LANG_TAG = /^(?:(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4,8})(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?(?:-(?:[a-z\d]{5,8}|\d[a-z\d]{3}))*(?:-[\da-wyz](?:-[a-z\d]{2,8})+)*(?:-x(?:-[a-z\d]{1,8})+)?|x(?:-[a-z\d]{1,8})+)$/i;

/** A lexically valid date or dateTime names a real day, with a timezone of at most ±14:00. */
function realDate(v) {
  const [, y, m, d] = v.match(/^(-?\d{4,})-(\d\d)-(\d\d)/);
  const year = BigInt(y);  // years may exceed Number's exact range
  const leap = (year % 4n === 0n && year % 100n !== 0n) || year % 400n === 0n;
  if (+d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+m - 1]) return false;
  if (/T24:/.test(v) && !/T24:00:00(?:\.0+)?(?:Z|[+-]|$)/.test(v)) return false;
  const tz = v.match(/([+-])(\d\d):(\d\d)$/);
  return !tz || (+tz[2] * 60 + +tz[3] <= 14 * 60 && +tz[3] < 60);
}

/** An IRI as typed: prefix:local, <full IRI>, an absolute IRI, a blank node label or "a". */
function expandTerm(text, ds, { blank = false } = {}) {
  const t = text.trim();
  if (!t) return { error: "Enter an IRI." };
  if (t === "a") return { iri: RDF_TYPE };
  if (/^_:[\w.-]+$/u.test(t)) {
    if (!blank) return { error: "A blank node can't be used here." };
    return ds.nodes.has(t) ? { iri: t } : { error: `${t} is not a blank node of this dataset.` };
  }
  let iri = null;
  const full = t.match(/^<([^<>"{}|^`\\\s]*)>$/);
  if (full) iri = full[1];
  else {
    const m = t.match(/^([\p{L}_][\p{L}\p{N}_.-]*)?:(.*)$/u);
    const prefixes = datasetPrefixes(ds);
    const ns = m && Object.hasOwn(prefixes, m[1] || "") ? prefixes[m[1] || ""] : null;
    if (ns != null && /^[^\s<>"{}|^`\\]*$/.test(m[2])) iri = ns + m[2];
    else if (/^[A-Za-z][\w+.-]*:[^\s<>"{}|^`\\]+$/.test(t)) iri = t;
    else if (m) return { error: `Unknown prefix "${m[1] || ""}:".` };
  }
  if (!iri || !/^[A-Za-z][\w+.-]*:/.test(iri)) return { error: `"${t}" is not an IRI. Write prefix:name or <https://…>.` };
  return { iri };
}

/** Editable rows of an instance: its draft, or its statements as they are. */
function draftRows(ds, id) {
  return ds.drafts.get(id) || statementRows(ds, id);
}
function statementRows(ds, id) {
  const n = ds.nodes.get(id);
  if (!n) return [];
  // `shown` is what the fields started with: a row whose fields still read
  // so keeps its original term, even where prefixes could read it otherwise.
  const row = (r) => ({ ...r, shown: { value: r.value, dt: r.dt } });
  return [
    ...n.types.map((o) => row({ orig: { p: RDF_TYPE, o }, kind: "type", p: "rdf:type", value: compactIri(o, ds) })),
    ...n.literals.map(([p, o]) => row({ orig: { p, o }, kind: "literal", p: compactIri(p, ds), value: o.lexical, dt: o.lang ? `@${o.lang}` : o.datatype })),
    ...n.links.map(([p, o]) => row({ orig: { p, o }, kind: "link", p: compactIri(p, ds), value: compactIri(o, ds) })),
  ];
}
/**
 * After the data changed under a draft (undo, redo, another instance deleted):
 * keep the rows whose statements still exist and the new rows, show statements
 * that came back, and drop drafts that no longer change anything.
 */
let draftNotes = [];
/** A toast for an action, with any drafts the action dropped. */
function noteToast(msg) {
  toast(draftNotes.length ? `${msg} · ${draftNotes.join("; ")}` : msg);
  draftNotes = [];
}
function rebaseDrafts(ds) {
  for (const [id, rows] of [...ds.drafts]) {
    if (!ds.nodes.has(id)) {
      ds.drafts.delete(id);
      draftNotes.push(`dropped the draft of ${instanceLabel(id)}, which has no statements left`);
      continue;
    }
    const kept = new Map(rows.filter((r) => r.orig).map((r) => [tripleKey(id, r.orig.p, r.orig.o), r]));
    const next = [...statementRows(ds, id).map((r) => kept.get(tripleKey(id, r.orig.p, r.orig.o)) || r), ...rows.filter((r) => !r.orig)];
    ds.drafts.set(id, next);
    if (!nodeDraft(ds, id).changes.length) ds.drafts.delete(id);
  }
}
const xsdName = (dt) => (dt || `${XSD_NS}string`).startsWith(XSD_NS) ? (dt || `${XSD_NS}string`).slice(XSD_NS.length) : null;

/** What a row would change: its operations, an error that blocks Apply, or a warning. */
function rowChange(ds, id, r) {
  if (r.removed) return r.orig ? { ops: [{ op: "remove", s: id, ...r.orig }], verb: "remove" } : { ops: [] };
  if (!r.orig && !r.value.trim() && (r.kind === "type" || !r.p.trim())) return { ops: [] };
  // Untouched fields are not validated: the data may hold values the editor would not accept.
  if (r.orig && r.value === r.shown.value && r.dt === r.shown.dt) return { ops: [] };
  let p = RDF_TYPE;
  if (r.orig) p = r.orig.p;  // the predicate of an existing statement is not editable
  else if (r.kind !== "type") {
    const pt = expandTerm(r.p, ds);
    if (pt.error) return { error: `Predicate: ${pt.error}`, field: "p" };
    if (pt.iri === RDF_TYPE) return { error: "Add types as type rows.", field: "p" };
    p = pt.iri;
  }
  let o;
  if (r.kind === "literal") {
    const lang = r.dt?.startsWith("@") ? r.dt.slice(1) : "";
    if (r.dt?.startsWith("@") && !LANG_TAG.test(lang))
      return { error: lang ? `"${lang}" is not a language tag such as en or de-CH.` : "Enter a language tag such as en or de-CH.", field: "lang" };
    const datatype = lang ? "" : r.dt || "";
    const name = xsdName(datatype);
    const syntax = name && Object.hasOwn(XSD_LEXICAL, name) ? XSD_LEXICAL[name] : null;
    if (syntax && (!syntax.test(r.value) || ((name === "date" || name === "dateTime") && !realDate(r.value)))) {
      const num = /integer|decimal|double|float/i.test(name) && r.value.match(/[+-]?\d+(?:\.\d+)?/);
      return { error: `"${r.value}" is not xsd:${name}.${num ? ` Use ${num[0]}, or change the type to string.` : " Change the value or the type."}`, field: "value" };
    }
    o = { lexical: r.value, datatype, lang };
  } else {
    const ot = expandTerm(r.value, ds, { blank: r.kind === "link" });
    if (ot.error) return { error: ot.error, field: "value" };
    o = ot.iri;
  }
  if (r.orig && r.orig.p === p && sameTerm(r.orig.o, o)) return { ops: [] };
  if (ds.keys.has(tripleKey(id, p, o))) return { error: "This statement is already there.", field: "value" };
  const ops = [...(r.orig ? [{ op: "remove", s: id, ...r.orig }] : []), { op: "add", s: id, p, o }];
  let warning = null;
  const kinds = tboxTermKinds();
  const inTbox = (iri, ok) => !kinds.size || standardTerm(iri) || ok(kinds.get(iri));
  if (r.kind !== "type" && !inTbox(p, (k) => k === "op" || k === "dp" || k === "ap")) warning = "Not a property of the project's TBox.";
  else if (r.kind !== "type" && !datasetPredicates(ds).has(p)) warning = "New predicate: not used in this data yet.";
  else if (typeof o === "string" && !ds.nodes.has(o) && r.kind === "link") warning = "Not in this dataset: it will show as external.";
  else if (r.kind === "type" && classIndexOf(o) < 0 && !instancesOf(ds, o).length) warning = "Not a class of the TBox or of this data.";
  return { ops, warning, verb: r.orig ? "change" : "add", p };
}
function datasetPredicates(ds) {
  if (ds._preds?.rev === ds.revision) return ds._preds.set;
  const set = new Set();
  for (const n of ds.nodes.values()) { for (const [p] of n.literals) set.add(p); for (const [p] of n.links) set.add(p); }
  ds._preds = { rev: ds.revision, set };
  return set;
}
function nodeDraft(ds, id) {
  const rows = ds.drafts.get(id) || [];
  const changes = rows.map((r) => ({ r, ...rowChange(ds, id, r) })).filter((c) => c.error || c.ops.length);
  // Two rows of one batch may not end in the same statement.
  const seen = new Set();
  for (const c of changes) {
    const add = !c.error && c.ops.find((x) => x.op === "add");
    if (!add) continue;
    const key = tripleKey(add.s, add.p, add.o);
    if (seen.has(key)) Object.assign(c, { error: "Another row already gives this statement.", field: "value" });
    seen.add(key);
  }
  return { changes, errors: changes.filter((c) => c.error).length, warnings: changes.filter((c) => c.warning).length };
}
function draftSummary(ds) {
  const sum = { pending: 0, errors: 0, warnings: 0 };
  for (const id of ds.drafts.keys()) {
    const d = nodeDraft(ds, id);
    sum.pending += d.changes.length; sum.errors += d.errors; sum.warnings += d.warnings;
  }
  return sum;
}

// ---- the Apply gate (issue #25, part 3)
//
// Apply first validates the dataset as it would be after the change, against
// the dataset as it is (the state after the last Apply; its report when that is
// current). A result the change adds, or makes more severe, decides:
//   - a new or worse violation, or a check that is incomplete: Apply is blocked;
//   - a new or worse warning or info: shown, and applied only when confirmed;
//   - violations and warnings that were there before: shown once per dataset,
//     then accepted, since this change did not cause them.
// Without shapes or bound rule files there is nothing to check and Apply is immediate.

const SEV_RANK = { Info: 0, Warning: 1, Violation: 2 };
const draftSig = (changes) => JSON.stringify(changes.map((c) => c.ops));
function gateDiff(base, next, acked) {
  const before = new Map();
  for (const x of base.results) if (!(SEV_RANK[before.get(x.key)] >= SEV_RANK[x.severity])) before.set(x.key, x.severity);
  const added = [], kept = [];
  for (const x of next.results) {
    const b = before.get(x.key);
    if (b === undefined || SEV_RANK[x.severity] > SEV_RANK[b]) added.push({ ...x, worse: b !== undefined ? b : null });
    else kept.push(x);
  }
  const after = new Set(next.results.map((x) => x.key));
  return {
    violations: added.filter((x) => x.severity === "Violation"),
    others: added.filter((x) => x.severity !== "Violation"),
    preexisting: kept.filter((x) => x.severity !== "Info" && !acked.has(x.key)),
    fixed: new Set(base.results.filter((x) => !after.has(x.key)).map((x) => x.key)).size,
  };
}

async function applyDraft(ds, id) {
  const { changes, errors } = nodeDraft(ds, id);
  if (errors || !changes.length || validating) return;
  if (!hasRules()) { commitDraft(ds, id, changes); return; }
  const sig = draftSig(changes), rev = ds.revision, pk = rulesKey(), who = instanceLabel(id);
  ds.gate = { id, sig, phase: "checking" };
  startValidating(`Checking ${plural(changes.length, "change")} to ${who}: running the rules`);
  render();
  try {
    await paintFirst();
    const fresh = ds.report && !reportStaleFor(ds.report) ? ds.report : null;
    const keyBefore = datasetValidationKey(ds);
    const ops = changes.flatMap((c) => c.ops);
    const [base, next] = await Promise.all([fresh || validateTriples(ds, datasetTriples(ds)), validateTriples(ds, datasetTriples(ds, ops))]);
    if (!fresh) ds.report = datasetReport(ds, base, keyBefore, ds.report ? ds.report.closed : true);
    if (ds.gate?.sig !== sig || ds.revision !== rev || rulesKey() !== pk) {
      ds.gate = null;
      toast("The data or the rules changed during the check. Apply again.", true);
      return;
    }
    const diff = gateDiff(base, next, ds.gateAck || new Set());
    const incomplete = next.complete === false ? incompleteNote(next) : "";
    const gate = { id, sig, rev, pk, next, ...diff, incomplete };
    if (incomplete || diff.violations.length) ds.gate = { ...gate, phase: "blocked" };
    else if (diff.others.length || diff.preexisting.length) ds.gate = { ...gate, phase: "confirm" };
    else { ds.gate = null; commitDraft(ds, id, changes, gate); }
  } catch (e) {
    ds.gate = { id, sig, phase: "blocked", error: e instanceof TypeError ? `Could not reach the generator server (${e.message}).` : `The check failed: ${e.message}` };
  } finally {
    stopValidating();
    render();
  }
}
/** Apply anyway: the shown warnings are accepted, and the results from before are not shown again. */
function confirmGate(ds, id) {
  const g = ds.gate;
  if (!g || g.id !== id || g.phase !== "confirm") return;
  const { changes, errors } = nodeDraft(ds, id);
  if (errors || draftSig(changes) !== g.sig || ds.revision !== g.rev || rulesKey() !== g.pk) { ds.gate = null; applyDraft(ds, id); return; }
  ds.gateAck = new Set([...(ds.gateAck || []), ...g.next.results.map((x) => x.key)]);
  ds.gate = null;
  commitDraft(ds, id, changes, g);
}
function commitDraft(ds, id, changes, checked) {
  const who = instanceLabel(id);
  for (const c of changes) {
    const what = c.r.kind === "type" ? "type" : compactIri(c.p || c.r.orig.p, ds);
    commitDatasetAction(ds, `${c.verb} ${what} of ${who}`, c.ops, { rebase: false });
  }
  ds.drafts.delete(id);
  rebaseDrafts(ds);
  if (!ds.nodes.has(id)) ds.view.selected = null;
  // The checked version is the dataset now: its results are the current report, and the next baseline.
  if (checked) ds.report = datasetReport(ds, checked.next, datasetValidationKey(ds), ds.report ? ds.report.closed : true);
  const note = !checked ? "" : checked.others.length ? ` · ${plural(checked.others.length, "new result")} accepted`
    : ` · checked, nothing new${checked.fixed ? `, ${plural(checked.fixed, "result")} fixed` : ""}`;
  noteToast(`Applied ${changes.length} ${changes.length === 1 ? "change" : "changes"} to ${who}${note}`);
  render();
}
// ---- guarded and selective undo (issue #26)
//
// Undo and redo of an instance-data action first check that its statements can
// be taken back (or put back) as the data is now, then run the Apply gate's
// rules check on the result. A blocked step changes neither the data nor the
// history: the history opens instead, with the reason. There the user selects
// entries, also ones that are not adjacent, and their combined inverse is
// checked the same way. Nothing is selected for the user but the entry tried.
// Ontology edits are project snapshots: they are undone in order only.

/** The first operation that cannot run on the data as it is, after the ones before it. */
function opsConflict(ds, ops) {
  const added = new Set(), removed = new Set();
  const has = (k) => added.has(k) || (ds.keys.has(k) && !removed.has(k));
  for (let i = 0; i < ops.length; i++) {
    const x = ops[i], k = tripleKey(x.s, x.p, x.o);
    if (x.op === "add") { if (has(k)) return i; added.add(k); removed.delete(k); }
    else { if (!has(k)) return i; removed.add(k); added.delete(k); }
  }
  return -1;
}
/** Entries of one stack in the order they run: the newest undo first, the next redo first. */
const runOrder = (stack, entries) => [...entries].sort((a, b) => stack.indexOf(b) - stack.indexOf(a));
/** Each dataset's operations for the entries, with the entry each operation comes from. */
function historyOps(entries, backwards) {
  const out = new Map();
  for (const e of entries) {
    const ds = datasets.find((d) => d.id === e.dsId);
    if (!ds) continue;
    if (!out.has(ds)) out.set(ds, { ops: [], from: [] });
    const part = out.get(ds), ops = backwards ? invertOps(e.ops) : e.ops;
    part.ops.push(...ops);
    part.from.push(...ops.map(() => e));
  }
  return out;
}
/** An action as the history names it: its label and when it was applied, to tell equal labels apart. */
const entryName = (e) => `“${e.label}”${e.seq ? ` (#${e.seq})` : ""}`;
function statementText(ds, x) {
  const o = typeof x.o === "string" ? (x.p === RDF_TYPE ? compactIri(x.o, ds) : instanceLabel(x.o)) : JSON.stringify(x.o.lexical);
  return `${instanceLabel(x.s)} ${x.p === RDF_TYPE ? "a" : compactIri(x.p, ds)} ${o}`;
}

/**
 * Check undoing (or redoing) the entries together. Returns
 * {phase: "ok" | "confirm" | "blocked", conflicts, violations, others, preexisting, incomplete, error, checks}.
 */
async function checkHistory(entries, backwards) {
  const stack = backwards ? undoStack : redoStack;
  const order = runOrder(stack, entries);
  const parts = historyOps(order, backwards);
  const out = { backwards, entries: order, conflicts: [], violations: [], others: [], preexisting: [], fixed: 0, incomplete: "", error: "", checks: [], pk: rulesKey(),
    revs: [...parts.keys()].map((ds) => [ds, ds.revision]) };
  for (const [ds, part] of parts) {
    const i = opsConflict(ds, part.ops);
    if (i < 0) continue;
    const x = part.ops[i], entry = part.from[i], key = tripleKey(x.s, x.p, x.o);
    // The edit that changed this statement after the entry: one that is not selected.
    const touches = (e) => e.kind === "abox" && e.dsId === ds.id && e.ops.some((y) => tripleKey(y.s, y.p, y.o) === key);
    const later = [...undoStack].reverse().find((e) => !entries.includes(e) && e !== entry && touches(e) &&
      (!backwards || undoStack.indexOf(e) > undoStack.indexOf(entry)));
    out.conflicts.push({ ds, entry, statement: statementText(ds, x), present: x.op === "add", later });
  }
  if (out.conflicts.length || !hasRules()) {
    out.phase = out.conflicts.length ? "blocked" : "ok";
    return out;
  }
  startValidating(`Checking ${backwards ? "undo" : "redo"} of ${plural(order.length, "action")}: running the rules`);
  try {
    await paintFirst();
    for (const [ds, part] of parts) {
      const fresh = ds.report && !reportStaleFor(ds.report) ? ds.report : null;
      const keyBefore = datasetValidationKey(ds), rev = ds.revision;
      const [base, next] = await Promise.all([fresh || validateTriples(ds, datasetTriples(ds)), validateTriples(ds, datasetTriples(ds, part.ops))]);
      if (!fresh && ds.revision === rev) ds.report = datasetReport(ds, base, keyBefore, ds.report ? ds.report.closed : true);
      const diff = gateDiff(base, next, ds.gateAck || new Set());
      const tag = (list) => list.map((x) => ({ ...x, ds }));
      out.violations.push(...tag(diff.violations));
      out.others.push(...tag(diff.others));
      out.preexisting.push(...tag(diff.preexisting));
      out.fixed += diff.fixed;
      if (next.complete === false) out.incomplete = `${ds.name}: ${incompleteNote(next)}`;
      out.checks.push({ ds, rev, next });
    }
  } catch (e) {
    out.error = e instanceof TypeError ? `Could not reach the generator server (${e.message}).` : `The check failed: ${e.message}`;
  } finally {
    stopValidating();
  }
  out.phase = out.error || out.incomplete || out.violations.length ? "blocked"
    : out.others.length || out.preexisting.length ? "confirm" : "ok";
  return out;
}
/** A check still describes the data, the rules and the history. */
const historyCheckCurrent = (r) => r.pk === rulesKey() && r.revs.every(([ds, rev]) => ds.revision === rev) &&
  r.entries.every((e) => (r.backwards ? undoStack : redoStack).includes(e));

/** Undo (or redo) checked entries: each is applied in turn and moves to the other stack. */
function applyHistory(r) {
  const from = r.backwards ? undoStack : redoStack, to = r.backwards ? redoStack : undoStack;
  const touched = new Set();
  for (const e of r.entries) {
    const ds = datasets.find((d) => d.id === e.dsId);
    if (ds) {
      const done = applyDatasetOps(ds, r.backwards ? invertOps(e.ops) : e.ops, { rebase: false });
      logAction(ds, r.backwards ? "undo" : "redo", e.label, done);
      touched.add(ds);
    }
    from.splice(from.indexOf(e), 1);
    to.push(e);
  }
  for (const ds of touched) rebaseDrafts(ds);
  // The checked version is the data now: its results are the current report.
  for (const c of r.checks) c.ds.report = datasetReport(c.ds, c.next, datasetValidationKey(c.ds), c.ds.report ? c.ds.report.closed : true);
  const ds = touched.size === 1 ? [...touched][0] : null;
  if (ds && ds !== currentDataset() && datasets.includes(ds)) datasetIndex = datasets.indexOf(ds);
  const what = r.entries.length === 1 ? r.entries[0].label : plural(r.entries.length, "action");
  noteToast(`${r.backwards ? "Undid" : "Redid"}: ${what}${r.checks.length && r.fixed ? ` · ${plural(r.fixed, "result")} fixed` : ""}`);
  render();
}

/** Ctrl+Z and Ctrl+Shift+Z: an ontology edit at once, an instance-data action after its check. */
async function stepGuarded(backwards) {
  const from = backwards ? undoStack : redoStack;
  const entry = from.at(-1);
  if (!entry || validating) return;
  if (entry.kind !== "abox") { stepHistory(from, backwards ? redoStack : undoStack, backwards); return; }
  const r = await checkHistory([entry], backwards);
  if (from.at(-1) !== entry || !historyCheckCurrent(r)) return;  // something changed meanwhile: the user tries again
  if (r.phase === "ok") applyHistory(r);
  else openHistoryDialog(backwards, [entry], r);
}

/** The history: select actions to undo (or redo) together, check them, then apply. */
function openHistoryDialog(backwards = true, preselect = [], result = null) {
  document.getElementById("history-dialog")?.close();
  const stack = () => (backwards ? undoStack : redoStack);
  const chosen = new Set(preselect);
  let outcome = result;
  const title = backwards ? "Undo history" : "Redo history";
  const list = h("div", { class: "history-list", role: "group", "aria-label": backwards ? "Actions to undo" : "Actions to redo" });
  const panel = h("div", { class: "history-outcome" });
  const check = h("button", { type: "button", class: "btn", text: "Check" });
  const go = h("button", { type: "button", class: "btn primary" });
  const dialog = h("dialog", { class: "property-dialog history-dialog", id: "history-dialog", "aria-label": title },
    h("h2", { text: title }),
    h("div", { class: "help", text: `Select the actions to ${backwards ? "undo" : "redo"} together; they need not be next to each other. ` +
      "Their combined change is checked before anything changes." }),
    list, validatingEl("history"), panel,
    h("div", { class: "property-dialog-actions" },
      h("button", { type: "button", class: "btn", text: "Close", onclick: () => dialog.close() }), check, go));
  const dsName = (e) => datasets.find((d) => d.id === e.dsId)?.name || "";
  const results = (items) => h("div", { class: "gate-list" }, items.slice(0, 20).map((x) => h("div", { class: "gate-row" },
    h("span", { class: `sev ${x.severity === "Violation" ? "error" : x.severity === "Warning" ? "warning" : "info"}`, text: x.worse ? `${x.worse} → ${x.severity}` : x.severity }),
    h("span", { class: "mono small", text: x.focusNode }),
    x.path ? h("span", { class: "mono small muted", text: x.path }) : null,
    h("span", { class: "small gate-msg", text: x.message || x.constraint }),
    datasets.length > 1 ? h("span", { class: "help mono", text: x.ds.name }) : null)),
  items.length > 20 ? h("div", { class: "help", text: `and ${items.length - 20} more` }) : null);
  const verb = backwards ? "Undo" : "Redo";
  function draw() {
    const entries = [...stack()].reverse();
    list.replaceChildren(...(entries.length ? entries.map((e, i) => {
      const abox = e.kind === "abox";
      const box = h("input", { type: "checkbox", checked: chosen.has(e), disabled: !abox,
        onchange: () => { if (box.checked) chosen.add(e); else chosen.delete(e); outcome = null; draw(); } });
      return h("label", { class: `history-row${abox ? "" : " fixed"}${chosen.has(e) ? " chosen" : ""}` }, box,
        h("span", { class: "history-label", text: historyLabel(e) }),
        h("span", { class: "help", text: abox ? `${dsName(e)} · ${plural(e.ops.length, "statement")}` : `${verb} in order with ${backwards ? "Ctrl+Z" : "Ctrl+Shift+Z"}` }),
        h("span", { class: "help mono", text: [abox ? `#${e.seq}` : "", e.time, i === 0 ? (backwards ? "latest" : "next") : ""].filter(Boolean).join(" · ") }));
    }) : [h("div", { class: "help", text: `Nothing to ${verb.toLowerCase()}.` })]));
    const stale = outcome && !historyCheckCurrent(outcome);
    if (stale) outcome = null;
    check.disabled = !chosen.size || Boolean(validating);
    check.hidden = Boolean(outcome);
    go.hidden = !outcome || outcome.phase === "blocked";
    go.textContent = outcome?.others?.length ? `${verb} anyway` : `${verb} ${plural(chosen.size, "action")}`;
    panel.replaceChildren(outcome ? outcomeView(outcome) : stale ? h("div", { class: "help", text: "The data changed: check again." }) : "");
  }
  function outcomeView(r) {
    if (r.phase === "blocked") {
      const head = r.conflicts.length ? `${verb} blocked: ${plural(r.conflicts.length, "statement")} changed since`
        : r.error ? `${verb} blocked: the change could not be checked`
          : r.incomplete ? `${verb} blocked: the check is incomplete` : `${verb} blocked: ${plural(r.violations.length, "new violation")}`;
      return h("div", { class: "gate blocked", role: "alert" }, h("b", { text: head }),
        r.conflicts.map((c) => h("div", { class: "small", text: c.later
          ? `${entryName(c.entry)} needs ${c.statement} ${c.present ? "absent" : "present"}, but ${entryName(c.later)} changed it later. Select that action too, or leave this one.`
          : `${entryName(c.entry)} needs ${c.statement} ${c.present ? "absent" : "present"}, and it is no longer so.` })),
        r.error ? h("div", { class: "small", text: r.error }) : null,
        r.incomplete ? h("div", { class: "small", text: `${r.incomplete}.` }) : null,
        r.violations.length ? [h("div", { class: "small", text: `It would break these rules. Select the actions they depend on too, or change the selection.` }), results(r.violations)] : null);
    }
    if (r.phase === "confirm") {
      return h("div", { class: "gate confirm", role: "alert" },
        r.others.length ? [h("b", { text: `${plural(r.others.length, "new result")} to accept` }),
          h("div", { class: "small", text: "Not violations, so they do not block." }), results(r.others)] : null,
        r.preexisting.length ? h("div", { class: "small gate-pre", text: `The data already has ${r.preexisting.length} ${r.preexisting.length === 1 ? "violation or warning" : "violations or warnings"} from before. They do not block and are not shown again.` }) : null);
    }
    return h("div", { class: "gate ok", role: "status" }, h("b", { text: r.checks.length ? `Checked: nothing new${r.fixed ? `, ${plural(r.fixed, "result")} fixed` : ""}` : "Nothing blocks this" }));
  }
  check.onclick = async () => {
    const picked = [...chosen].filter((e) => stack().includes(e));
    check.disabled = true;
    const r = await checkHistory(picked, backwards);
    if (!dialog.open) return;
    outcome = r;
    draw();
  };
  go.onclick = () => {
    if (!outcome || !historyCheckCurrent(outcome)) { outcome = null; draw(); return; }
    if (outcome.phase === "confirm") {
      for (const c of outcome.checks) c.ds.gateAck = new Set([...(c.ds.gateAck || []), ...c.next.results.map((x) => x.key)]);
    }
    const r = outcome;
    dialog.close();
    applyHistory(r);
  };
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  draw();
  dialog.showModal();
  return dialog;
}

function discardDraft(ds, id) { if (ds.gate?.id === id) ds.gate = null; ds.drafts.delete(id); render(); }

/** What the check found, under the editor: why Apply is blocked, or what to confirm. */
function gatePanel(ds, id) {
  const g = ds.gate;
  if (!g || g.id !== id) return null;
  if (g.phase === "checking") return h("div", { class: "gate checking" }, validatingEl("gate"));
  const sources = new Map((g.next?.sources || []).map((x) => [x.id, x.name]));
  const list = (results) => {
    const shown = results.slice(0, 20);
    return h("div", { class: "gate-list" }, shown.map((x) => h("button", { type: "button", class: "gate-row", title: "Show this instance",
      onclick: () => { if (x.focusId !== id && ds.nodes.has(x.focusId)) showInstance(x.focusId); } },
    h("span", { class: `sev ${x.severity === "Violation" ? "error" : x.severity === "Warning" ? "warning" : "info"}`, text: x.worse ? `${x.worse} → ${x.severity}` : x.severity }),
    h("span", { class: "mono small", text: x.focusId === id ? "this instance" : x.focusNode }),
    x.path ? h("span", { class: "mono small muted", text: x.path }) : null,
    h("span", { class: "small gate-msg", text: x.message || x.constraint }),
    h("span", { class: "help mono", text: sources.get(x.source) || "" }))),
    results.length > shown.length ? h("div", { class: "help", text: `and ${results.length - shown.length} more` }) : null);
  };
  if (g.phase === "blocked") {
    const title = g.error ? "Apply blocked: the change could not be checked"
      : g.incomplete ? "Apply blocked: the check is incomplete"
        : `Apply blocked: ${plural(g.violations.length, "new violation")}`;
    const why = g.error ? `${g.error} Start the local server, then Apply again.`
      : g.incomplete ? `${g.incomplete}. Bind the missing rule file again or unbind it in the Shapes view, then Apply again.`
        : "The change would break these rules. Change the draft, or Discard it.";
    return h("div", { class: "gate blocked", role: "alert" },
      h("b", { text: title }), h("div", { class: "small", text: why }),
      g.violations?.length ? list(g.violations) : null,
      g.others?.length ? h("div", { class: "help", text: `It would also add ${plural(g.others.length, "other result")} (warnings or info).` }) : null);
  }
  return h("div", { class: "gate confirm", role: "alert" },
    g.others.length ? [h("b", { text: `${plural(g.others.length, "new result")} to accept` }),
      h("div", { class: "small", text: "Not violations, so they do not block Apply." }), list(g.others)] : null,
    g.preexisting.length ? h("div", { class: "small gate-pre", text: `The data already has ${g.preexisting.length} ${g.preexisting.length === 1 ? "violation or warning" : "violations or warnings"} from before this change. They do not block Apply and are not shown again.` }) : null,
    h("div", { class: "gate-actions" },
      h("button", { type: "button", class: "btn small", text: "Cancel", onclick: () => { ds.gate = null; render(); } }),
      h("button", { type: "button", class: "btn primary small", text: g.others.length ? "Apply anyway" : "Apply", onclick: () => confirmGate(ds, id) })));
}

function newInstance(iriText, classText, declare = false) {
  const ds = currentDataset();
  if (!ds) return { error: "Open instance data first." };
  const s = expandTerm(iriText, ds);
  if (s.error) return { error: s.error };
  if (ds.nodes.get(s.iri)?.described) return { error: `${compactIri(s.iri, ds)} is already in this dataset.` };
  const c = classText.trim() ? expandTerm(classText, ds) : { iri: "http://www.w3.org/2002/07/owl#NamedIndividual" };
  if (c.error) return { error: `Class: ${c.error}` };
  const ops = [{ op: "add", s: s.iri, p: RDF_TYPE, o: c.iri }];
  if (declare && c.iri !== OWL_NAMED_INDIVIDUAL) ops.unshift({ op: "add", s: s.iri, p: RDF_TYPE, o: OWL_NAMED_INDIVIDUAL });
  const place = ds.newInstance?.at, link = ds.newInstance?.link;
  if (link) ops.push({ op: "add", s: link.from, p: link.p, o: s.iri });
  commitDatasetAction(ds, link ? `create ${instanceLabel(s.iri)} linked from ${instanceLabel(link.from)}` : `create ${instanceLabel(s.iri)}`, ops);
  const v = ds.view;
  if (place && v.focus) {
    // Made on the canvas: the card stays there and the graph keeps its layout.
    pinCard(ds, s.iri, place);
    v.selected = s.iri;
  } else {
    v.focus = v.selected = s.iri;
    v.viewport = null;
  }
  ds.newInstance = false;
  render();
  return {};
}
/** Keep a card shown at a world position in the current layout. */
function pinCard(ds, id, at) {
  const v = ds.view, key = layoutKey(v);
  if (v.moved?.key !== key) v.moved = { key, pos: {} };
  v.moved.pos[id] = { x: Math.round(at.x), y: Math.round(at.y) };
  v.moved.pinned = [...new Set([...(v.moved.pinned || []), id])];
}
function deleteInstance(ds, id) {
  const n = ds.nodes.get(id);
  const ops = [
    ...n.types.map((o) => ({ op: "remove", s: id, p: RDF_TYPE, o })),
    ...n.literals.map(([p, o]) => ({ op: "remove", s: id, p, o })),
    ...n.links.map(([p, o]) => ({ op: "remove", s: id, p, o })),
    ...n.incoming.map(([s, p]) => ({ op: "remove", s, p, o: id })),
    // Statements that use it as a class are not in the incoming index.
    ...[...ds.nodes.values()].filter((m) => m.types.includes(id)).map((m) => ({ op: "remove", s: m.id, p: RDF_TYPE, o: id })),
  ];
  ds.drafts.delete(id);
  commitDatasetAction(ds, `delete ${instanceLabel(id)}`, ops);
  noteToast(`Deleted ${instanceLabel(id)} · Ctrl+Z to undo`);
  render();
}

/** Datalists for the editor: predicates, classes and nodes of the dataset and the TBox. */
function fillEditorLists(ds) {
  const opts = (values) => [...new Set(values)].sort().slice(0, 500).map((v) => h("option", { value: v }));
  const tboxProps = [...P.object_properties, ...P.data_properties].filter((x) => x.id).map((x) => compactIri(resolveIri(x.id), ds));
  $("dl-abox-preds").replaceChildren(...opts([...datasetPredicates(ds)].map((p) => compactIri(p, ds)).concat(tboxProps)));
  const types = [...ds.nodes.values()].flatMap((n) => n.types);
  $("dl-abox-classes").replaceChildren(...opts(types.map((t) => compactIri(t, ds)).concat(P.classes.filter((c) => c.id).map((c) => compactIri(resolveIri(c.id), ds)))));
  $("dl-abox-nodes").replaceChildren(...opts(ds.order.map((id) => compactIri(id, ds))));
  // Values of the selected instance: data properties that fit its classes
  // first (in that order, not sorted away), then every other predicate.
  const fit = valueChoices(ds, ds.view.selected).map((iri) => compactIri(iri, ds));
  const rest = [...datasetPredicates(ds)].map((p) => compactIri(p, ds)).concat(tboxProps).filter((x) => !fit.includes(x));
  $("dl-abox-values").replaceChildren(...[...new Set(fit)].map((v) => h("option", { value: v, label: "fits this instance" })), ...opts(rest));
}
/** Data properties of the TBox whose domain fits the instance's classes, then those its class-mates use. */
function valueChoices(ds, id) {
  const n = id && ds.nodes.get(id);
  if (!n) return [];
  const ns = knownPrefixes(), types = typeClosure(n.types);
  const out = P.data_properties.filter((p) => p.id && p.domain.some((c) => types.has(resolveIri(c, ns)))).map((p) => resolveIri(p.id, ns));
  const own = new Set(n.types.filter((t) => t !== OWL_NAMED_INDIVIDUAL));
  for (const m of ds.nodes.values()) if (m.types.some((t) => own.has(t))) for (const [p] of m.literals) if (!out.includes(p)) out.push(p);
  return out;
}
/** The datatype a new value of predicate `p` most likely has: the TBox range, else the one this data uses most. */
function valueDatatype(ds, p) {
  const ns = knownPrefixes();
  const dp = P.data_properties.find((x) => x.id && resolveIri(x.id, ns) === p);
  const ranges = dp ? unionParts(dp.range_datatype) : [];
  if (ranges.length === 1) return resolveIri(ranges[0], ns);
  const counts = new Map();
  for (const n of ds.nodes.values()) for (const [q, o] of n.literals) if (q === p) {
    const k = o.lang ? `@${o.lang}` : o.datatype === `${XSD_NS}string` ? "" : o.datatype;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The editable statement table of an instance. Inputs update the draft in place. */
function statementEditor(ds, id) {
  const rows = draftRows(ds, id);
  const keep = () => { if (!ds.drafts.has(id)) ds.drafts.set(id, rows); };
  const align = datasetAlignment(ds);
  const notInTbox = new Set(align.tboxEmpty ? [] : [...align.classesUndefined, ...align.predsUndefined].map(([iri]) => iri));
  const lines = [];
  const status = h("div", { class: "draft-status small" });
  const applyBtn = h("button", { type: "button", class: "btn primary small editor-apply", onclick: () => applyDraft(ds, id) });
  const gateBox = h("div", {}, gatePanel(ds, id));
  const discardBtn = h("button", { type: "button", class: "btn small", text: "Discard", onclick: () => discardDraft(ds, id) });
  const refresh = () => {
    const draft = nodeDraft(ds, id);
    for (const line of lines) {
      const c = draft.changes.find((x) => x.r === line.r) || { ops: [] };
      const pending = Boolean(c.error || c.ops.length);
      line.tr.className = `erow${line.r.removed ? " removed" : ""}${c.error ? " has-error" : c.warning ? " has-warning" : pending ? " changed" : ""}`;
      line.msg.textContent = c.error || c.warning || "";
      line.msg.hidden = !line.msg.textContent;
      line.msg.className = `erow-msg ${c.error ? "err" : "warn"}`;
      for (const [k, el] of Object.entries(line.inputs)) el.classList.toggle("invalid", Boolean(c.error && c.field === k));
    }
    const { changes, errors } = draft;
    // A changed draft needs a new check.
    if (ds.gate?.id === id && ds.gate.phase !== "checking" && ds.gate.sig !== draftSig(changes)) { ds.gate = null; gateBox.replaceChildren(); }
    applyBtn.disabled = Boolean(errors || !changes.length || validating);
    applyBtn.textContent = changes.length ? `Apply ${changes.length}` : "Apply";
    discardBtn.disabled = !ds.drafts.has(id);
    const first = changes.find((c) => c.error);
    status.textContent = first ? `Fix ${first.r.kind === "type" ? "the type" : first.r.p || "the new row"} first.`
      : changes.length ? `Each change becomes its own undo step.` : "";
    status.className = `draft-status small${first ? " err" : ""}`;
    scheduleAboxSave();
    renderInstanceGraph(ds);
    renderDraftChip(ds);
  };
  const input = (r, key, attrs) => h("input", { ...attrs, value: r[key], "aria-label": attrs["aria-label"],
    oninput: (ev) => { keep(); r[key] = ev.target.value; refresh(); } });
  const body = rows.map((r) => {
    const inputs = {};
    const pLabel = r.kind === "type" ? "rdf:type" : r.orig ? r.p : null;
    if (!pLabel) inputs.p = input(r, "p", { class: "mono", list: r.kind === "literal" ? "dl-abox-values" : "dl-abox-preds", "aria-label": "Predicate", placeholder: "prefix:name", spellcheck: "false" });
    inputs.value = input(r, "value", { class: r.kind === "literal" ? "" : "mono", list: r.kind === "type" ? "dl-abox-classes" : r.kind === "link" ? "dl-abox-nodes" : null,
      "aria-label": `Value of ${pLabel || "new row"}`, placeholder: r.kind === "literal" ? "value" : "prefix:name", spellcheck: "false" });
    let tCell;
    if (r.kind === "literal") {
      const known = XSD_TYPES.map((t) => (t === "string" && r.orig?.o.datatype !== `${XSD_NS}string` ? "" : XSD_NS + t));
      const isLang = (r.dt || "").startsWith("@");
      // The row's own datatype stays a choice after switching away from it.
      const own = [r.shown?.dt, r.dt].filter((d) => d && !d.startsWith("@"));
      const choices = [...new Set([...known, ...own, isLang || !r.dt ? "" : r.dt, "@"])].filter((v, i, a) => v !== "" || a.indexOf("") === i);
      tCell = h("select", { class: "dt-select", "aria-label": `Type of ${pLabel || "new row"}`, onchange: (ev) => {
        keep();
        const wasLang = (r.dt || "").startsWith("@");
        r.dtChosen = true;  // the user's choice: no longer preset from the predicate
        if (wasLang) r.lastLang = r.dt;  // switching back restores the tag being typed
        r.dt = ev.target.value === "@" ? r.lastLang || (r.shown?.dt?.startsWith("@") ? r.shown.dt : "@en") : ev.target.value;
        if (wasLang !== r.dt.startsWith("@")) renderInstanceInspector(ds); else refresh();
      } },
        choices.map((v) => h("option", { value: v, text: v === "@" ? "language" : v ? compactIri(v, ds).replace(/^xsd:/, "") : "string", selected: v === (isLang ? "@" : r.dt || "") })));
      if (isLang) {
        inputs.lang = h("input", { class: "mono lang-input", value: r.dt.slice(1), "aria-label": `Language of ${pLabel || "new row"}`, spellcheck: "false",
          oninput: (ev) => { keep(); r.dt = `@${ev.target.value.trim()}`; refresh(); } });
      }
    } else tCell = h("span", { class: "erow-kind muted small", text: r.kind === "type" ? "class" : "IRI" });
    // A new value takes the predicate's datatype (TBox range, or what the data uses) until a type is chosen.
    if (r.kind === "literal" && !r.orig) {
      inputs.p.addEventListener("input", () => {
        if (r.dtChosen) return;
        const t = expandTerm(r.p, ds);
        const dt = t.error ? null : valueDatatype(ds, t.iri);
        if (dt == null || dt.startsWith("@") || ![...tCell.options].some((o) => o.value === dt) || dt === (r.dt || "")) return;
        r.dt = dt;
        tCell.value = dt;
        refresh();
      });
    }
    const msg = h("div", { class: "erow-msg", hidden: true });
    const tr = h("div", { class: "erow" },
      h("div", { class: "erow-p" }, pLabel ? h("span", { class: "mono", title: r.orig ? r.orig.p : RDF_TYPE, text: pLabel }) : inputs.p,
        r.orig && notInTbox.has(r.kind === "type" ? r.orig.o : r.orig.p)
          ? h("span", { class: "not-tbox", title: r.kind === "type" ? "This class is not defined in the project's TBox" : "This predicate is not a property of the project's TBox", text: "not in TBox" }) : null,
        r.orig?.o && typeof r.orig.o === "string" && r.kind === "link" ? h("button", { type: "button", class: "link-btn small", text: "Go to", onclick: () => showInstance(r.orig.o) }) : null),
      h("div", { class: `erow-v${inputs.lang ? " with-lang" : ""}` }, inputs.value, inputs.lang, tCell,
        h("button", { type: "button", class: "erow-x", "aria-label": r.removed ? `Keep ${pLabel || "row"}` : `Remove ${pLabel || "row"}`,
          title: r.removed ? "Keep" : "Remove", text: r.removed ? "↺" : "×",
          onclick: () => { keep(); if (!r.orig) rows.splice(rows.indexOf(r), 1); else r.removed = !r.removed; renderInstanceInspector(ds); } })),
      msg);
    lines.push({ r, tr, msg, inputs });
    return tr;
  });
  const add = (kind, label) => h("button", { type: "button", class: "btn small", text: label, onclick: () => {
    keep();
    rows.push({ orig: null, kind, p: kind === "type" ? "rdf:type" : "", value: "", dt: "" });
    renderInstanceInspector(ds);
    const inputs = $("instance-inspector").querySelectorAll(".erow:last-child input");
    inputs[0]?.focus();
  } });
  queueMicrotask(refresh);
  return h("div", { class: "section editor" },
    h("div", { class: "section-head" }, h("span", { class: "section-title", text: "Statements" }),
      h("span", { class: "muted small", text: ds.name })),
    h("div", { class: "etable" }, body),
    rows.length ? null : h("div", { class: "empty", text: "None." }),
    h("div", { class: "editor-add" }, add("type", "+ Type"), add("literal", "+ Value"), add("link", "+ Link")),
    h("div", { class: "editor-bar" }, status, h("div", { class: "editor-actions" }, discardBtn, applyBtn)),
    gateBox);
}

function renderDraftChip(ds) {
  const chip = $("instance-drafts");
  const sum = ds ? draftSummary(ds) : { pending: 0 };
  chip.hidden = !sum.pending;
  if (!sum.pending) return;
  chip.className = `draft-chip${sum.errors ? " err" : ""}`;
  chip.textContent = `${sum.pending} not applied${sum.errors ? ` · ${sum.errors} ${sum.errors === 1 ? "error" : "errors"}` : ""}`;
}

/** The form that creates an instance in the active dataset. */
function newInstanceForm(ds) {
  const base = ds.defaultPrefix && ds.prefixes[ds.defaultPrefix] != null ? ds.defaultPrefix
    : ds.prefixes[""] != null ? ":" : Object.keys(ds.prefixes).find((k) => !/^(rdf|rdfs|owl|xsd|sh|skos|dcterms|dc)$/.test(k));
  const iri = h("input", { class: "mono", id: "new-instance-iri", value: base != null ? `${base}${base === ":" ? "" : ":"}` : "", placeholder: "ex:Room102", spellcheck: "false" });
  const cls = h("input", { class: "mono", id: "new-instance-class", list: "dl-abox-classes", placeholder: "ex:Room", spellcheck: "false", value: ds.newInstance?.classText || "" });
  // OWL tools expect individuals declared; plain RDF data does without. The
  // default follows the dataset's own habit.
  const declare = h("input", { type: "checkbox", id: "new-instance-declare", checked: declaresIndividuals(ds) });
  const err = h("div", { class: "erow-msg err", hidden: true });
  const create = () => {
    const r = newInstance(iri.value, cls.value, declare.checked);
    if (r.error) { err.textContent = r.error; err.hidden = false; }
  };
  const onkey = (ev) => { if (ev.key === "Enter") create(); if (ev.key === "Escape") { ds.newInstance = false; render(); } };
  iri.addEventListener("keydown", onkey); cls.addEventListener("keydown", onkey);
  queueMicrotask(() => iri.focus());
  const link = ds.newInstance?.link;
  return h("div", { class: "section new-instance" },
    h("span", { class: "section-title", text: "New instance" }),
    link ? h("div", { class: "small muted", text: `Linked from ${instanceLabel(link.from)} by ${compactIri(link.p, ds)}` }) : null,
    h("label", { class: "field" }, h("span", { text: "IRI" }), iri),
    h("label", { class: "field" }, h("span", { text: "Class" }), cls),
    h("label", { class: "check small", title: "Adds rdf:type owl:NamedIndividual, as OWL editors such as Protégé write it. Not needed for RDF or SHACL." },
      declare, " Also declare as owl:NamedIndividual"),
    err,
    h("div", { class: "editor-actions" },
      h("button", { type: "button", class: "btn small", text: "Cancel", onclick: () => { ds.newInstance = false; render(); } }),
      h("button", { type: "button", class: "btn primary small", text: "Create", onclick: create })));
}

// ---- Turtle output of an edited dataset

const TTL_LOCAL = /^[A-Za-z0-9_](?:[\w.-]*[\w-])?$/u;
function datasetTurtle(ds, { forReasoning = false } = {}) {
  // Keep the blank node label prefix free in the reasoning snapshot.
  const prefixes = Object.entries(ds.prefixes).filter(([pfx]) => !forReasoning || pfx !== "_");
  const iri = (x) => {
    if (x.startsWith("_:")) return x;
    let best = null;
    for (const [pfx, ns] of prefixes) {
      if (ns && x.startsWith(ns) && TTL_LOCAL.test(x.slice(ns.length)) && (!best || ns.length > best[1].length)) best = [pfx, ns];
    }
    return best ? `${best[0]}:${x.slice(best[1].length)}` : `<${x}>`;
  };
  const esc = (t) => t.replace(/[\\"\n\r\t]/g, (c) => ({ "\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t" }[c]));
  // Every stored datatype is written, explicit xsd:string included: "a" and
  // "a"^^xsd:string came in as two statements and must stay two.
  const lit = ({ lexical, datatype, lang }) => `"${esc(lexical)}"${lang ? `@${lang}` : datatype ? `^^${iri(datatype)}` : ""}`;
  const body = [];
  for (const id of ds.order) {
    const n = ds.nodes.get(id);
    if (!n.described) continue;
    const parts = [];
    if (n.types.length) parts.push(`a ${n.types.map(iri).join(", ")}`);
    if (forReasoning) {
      // Turtle object lists avoid repeating the same predicate for each value.
      const byPredicate = new Map();
      const add = (p, value) => {
        if (!byPredicate.has(p)) byPredicate.set(p, []);
        byPredicate.get(p).push(value);
      };
      for (const [p, o] of n.literals) add(p, lit(o));
      for (const [p, o] of n.links) add(p, iri(o));
      for (const [p, values] of byPredicate) parts.push(`${iri(p)} ${values.join(",")}`);
    } else {
      for (const [p, o] of n.literals) parts.push(`${iri(p)} ${lit(o)}`);
      for (const [p, o] of n.links) parts.push(`${iri(p)} ${iri(o)}`);
    }
    body.push(`${iri(id)} ${parts.join(" ;\n    ")} .`, "");
  }
  // A dataset created here declares only the prefixes it uses; an imported
  // one keeps every declaration of its file.
  const text = body.join("\n");
  const used = ds.created ? prefixes.filter(([pfx]) => new RegExp(`(^|[\\s,;(\\[^])${pfx.replace(/[.-]/g, "\\$&")}:`, "m").test(text)) : prefixes;
  const head = used.map(([pfx, ns]) => `@prefix ${pfx}: <${ns}> .`);
  return [...head, ...(head.length ? [""] : []), text].join("\n");
}

// Pan (drag the background) and zoom (Ctrl + wheel) in the instance graph.
(() => {
  const area = $("instance-canvas");
  let pan = null;
  area.addEventListener("pointerdown", (ev) => {
    const ds = currentDataset();
    if (!ds || ev.button !== 0 || ev.target.closest(".inode, .zoombar, .toolbar, .link-menu, .instance-report")) return;
    const v = instanceViewport(ds);
    pan = { x: ev.clientX - v.x, y: ev.clientY - v.y, moved: false };
    area.setPointerCapture(ev.pointerId);
    area.classList.add("panning");
  });
  area.addEventListener("pointermove", (ev) => {
    if (!pan) return;
    const ds = currentDataset();
    const v = instanceViewport(ds);
    v.x = ev.clientX - pan.x; v.y = ev.clientY - pan.y;
    pan.moved = true;
    applyInstanceViewport(ds);
  });
  const end = () => { pan = null; area.classList.remove("panning"); };
  area.addEventListener("pointerup", end);
  area.addEventListener("pointercancel", end);
  area.addEventListener("wheel", (ev) => {
    const ds = currentDataset();
    if (!ds || ev.target.closest(".instance-report")) return;
    ev.preventDefault();
    const v = instanceViewport(ds);
    if (ev.ctrlKey || ev.metaKey) {
      const r = area.getBoundingClientRect();
      zoomInstances(v.zoom * Math.exp(-ev.deltaY * 0.0025), ev.clientX - r.left, ev.clientY - r.top);
    } else {
      v.x -= ev.deltaX; v.y -= ev.deltaY;
      applyInstanceViewport(ds);
    }
  }, { passive: false });
})();
// Drag a card to move it. A drag does not select; a click still does.
(() => {
  const world = $("instance-world");
  let drag = null;
  world.addEventListener("pointerdown", (ev) => {
    const el = ev.target.closest(".inode:not(.fold):not(.ghost)");
    const ds = currentDataset();
    if (!el || !ds || ev.button !== 0 || ev.target.closest(".ihandle")) return;
    drag = { ds, id: el.dataset.id, x0: ev.clientX, y0: ev.clientY, left: parseFloat(el.style.left), top: parseFloat(el.style.top), moved: false };
  });
  window.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    const v = drag.ds.view;
    if (!drag.moved) {
      drag.moved = true;
      const key = layoutKey(v);
      if (v.moved?.key !== key) v.moved = { key, pos: {} };
    }
    const zoom = instanceViewport(drag.ds).zoom;
    v.moved.pos[drag.id] = { x: Math.round(drag.left + dx / zoom), y: Math.round(drag.top + dy / zoom) };
    renderInstanceGraph(drag.ds);
  });
  // The click that ends a drag, if the browser sends one, is not a selection.
  let justDragged = false;
  world.addEventListener("click", (ev) => { if (justDragged) ev.stopPropagation(); }, { capture: true });
  window.addEventListener("pointerup", () => {
    if (drag?.moved) { justDragged = true; setTimeout(() => { justDragged = false; }, 0); scheduleAboxSave(); }
    drag = null;
  });
})();
// ---- create and link instances on the canvas (#36)

/** A point of the instance canvas in world coordinates. */
function instanceWorldPoint(ds, clientX, clientY) {
  const r = $("instance-canvas").getBoundingClientRect(), v = instanceViewport(ds);
  return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
}
/** Start a new instance at a canvas point, optionally linked from another one. */
function startInstanceAt(ds, at, link = null, classText = "") {
  ds.newInstance = { classText, at, link };
  ds.view.selected = null;
  render();
}
// Double-click empty canvas: a new instance there.
$("instance-canvas").addEventListener("dblclick", (ev) => {
  if (ev.target.closest(".inode, .zoombar, .toolbar, .legend, .link-menu, .instance-empty button, .instance-report")) return;
  ev.preventDefault();
  const ds = currentDataset() || newDataset();
  startInstanceAt(ds, instanceWorldPoint(ds, ev.clientX, ev.clientY));
});

/** Classes an instance has, with their super-classes in the TBox (owl:NamedIndividual left out). */
function typeClosure(types) {
  const ns = knownPrefixes();
  const out = new Set(types.filter((t) => t !== OWL_NAMED_INDIVIDUAL));
  const todo = [...out];
  while (todo.length) {
    const ci = classIndexOf(todo.pop());
    if (ci < 0) continue;
    for (const p of P.classes[ci].parent) {
      const iri = resolveIri(p, ns);
      if (!out.has(iri)) { out.add(iri); todo.push(iri); }
    }
  }
  return out;
}
/**
 * Properties to link `fromId` to `toId` (or to a new instance when toId is
 * null): TBox object properties whose domain and range fit the instances'
 * classes, then predicates the dataset already uses between instances of
 * those classes. Each choice names a class for a new target when it can.
 */
function linkChoices(ds, fromId, toId) {
  const ns = knownPrefixes();
  const fromTypes = typeClosure(ds.nodes.get(fromId)?.types || []);
  const toTypes = toId ? typeClosure(ds.nodes.get(toId)?.types || []) : null;
  const fits = (list, types) => list.some((c) => types.has(resolveIri(c, ns)));
  const out = new Map();
  for (const p of P.object_properties) {
    if (!p.id || !fits(p.domain, fromTypes) || (toTypes && !fits(p.range, toTypes))) continue;
    out.set(resolveIri(p.id, ns), { source: "tbox", range: p.range[0] ? resolveIri(p.range[0], ns) : "" });
  }
  const own = new Set(ds.nodes.get(fromId)?.types.filter((t) => t !== OWL_NAMED_INDIVIDUAL) || []);
  const toOwn = toId ? new Set(ds.nodes.get(toId)?.types.filter((t) => t !== OWL_NAMED_INDIVIDUAL) || []) : null;
  for (const n of ds.nodes.values()) {
    if (!n.types.some((t) => own.has(t))) continue;
    for (const [p, o] of n.links) {
      const oTypes = ds.nodes.get(o)?.types || [];
      if (out.has(p) || (toOwn && !oTypes.some((t) => toOwn.has(t)))) continue;
      out.set(p, { source: "data", range: oTypes.find((t) => t !== OWL_NAMED_INDIVIDUAL) || "" });
    }
  }
  return [...out].map(([iri, c]) => ({ iri, ...c }));
}

/** Link two instances with a predicate: one applied action. */
function linkInstances(ds, fromId, p, toId) {
  if (ds.keys.has(tripleKey(fromId, p, toId))) { toast(`${instanceLabel(fromId)} ${compactIri(p, ds)} ${instanceLabel(toId)} is already there.`); return false; }
  commitDatasetAction(ds, `link ${instanceLabel(fromId)} ${compactIri(p, ds)} ${instanceLabel(toId)}`, [{ op: "add", s: fromId, p, o: toId }]);
  ds.view.selected = fromId;
  render();
  return true;
}

function closeLinkMenu() { document.querySelector(".link-menu")?.remove(); }
/** The property menu after a link drag: onto a card, or onto empty space (`at`). */
function openLinkMenu(ds, fromId, toId, clientX, clientY, at) {
  closeLinkMenu();
  const area = $("instance-canvas"), r = area.getBoundingClientRect();
  const choose = (iri, range) => {
    closeLinkMenu();
    if (toId) linkInstances(ds, fromId, iri, toId);
    else startInstanceAt(ds, at, { from: fromId, p: iri }, range ? compactIri(range, ds) : "");
  };
  const choices = linkChoices(ds, fromId, toId);
  const other = h("input", { class: "mono", list: "dl-abox-preds", placeholder: "prefix:name", "aria-label": "Other property", spellcheck: "false" });
  const err = h("div", { class: "erow-msg err", hidden: true });
  other.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    const t = expandTerm(other.value, ds);
    if (t.error) { err.textContent = t.error; err.hidden = false; return; }
    choose(t.iri, "");
  });
  const menu = h("div", { class: "menu link-menu", role: "menu", "aria-label": "Link with property" },
    h("div", { class: "menu-head", text: `${instanceLabel(fromId)} → ${toId ? instanceLabel(toId) : "new instance"}` }),
    choices.length ? null : h("div", { class: "muted small link-none", text: toId ? "No property of the TBox or this data fits these classes." : "No property of the TBox or this data starts from this class." }),
    ...choices.map((c) => h("button", { type: "button", class: "menu-item", role: "menuitem", title: c.iri, onclick: () => choose(c.iri, c.range) },
      h("span", { class: "mono", text: compactIri(c.iri, ds) }),
      h("span", { class: `link-src ${c.source}`, text: c.source === "tbox" ? "TBox" : "used" }))),
    h("label", { class: "link-other" }, h("span", { class: "small muted", text: "Other property" }), other),
    err);
  menu.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { closeLinkMenu(); area.focus?.(); }
    if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && ev.target !== other) {
      ev.preventDefault();
      const items = [...menu.querySelectorAll(".menu-item"), other];
      const i = items.indexOf(document.activeElement);
      items[(i + (ev.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    }
  });
  area.append(menu);
  menu.style.left = `${Math.max(8, Math.min(clientX - r.left + 12, r.width - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(clientY - r.top + 4, r.height - menu.offsetHeight - 8))}px`;
  (menu.querySelector(".menu-item") || other).focus();
}
document.addEventListener("pointerdown", (ev) => { if (!ev.target.closest(".link-menu")) closeLinkMenu(); }, { capture: true });

// Drag a card's handle onto another card (or empty space) to link them.
(() => {
  const area = $("instance-canvas");
  let link = null;
  const line = () => $("instance-edges").querySelector(".temp-edge") || $("instance-edges").appendChild(svg("path", { class: "temp-edge" }));
  area.addEventListener("pointerdown", (ev) => {
    const handle = ev.target.closest(".ihandle");
    const ds = currentDataset();
    if (!handle || !ds || ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    const card = handle.closest(".inode");
    link = { ds, from: handle.dataset.link, x: parseFloat(card.style.left), y: parseFloat(card.style.top), to: null, at: null };
    area.setPointerCapture(ev.pointerId);
  }, { capture: true });
  area.addEventListener("pointermove", (ev) => {
    if (!link) return;
    const p = instanceWorldPoint(link.ds, ev.clientX, ev.clientY);
    line().setAttribute("d", `M${link.x} ${link.y} L${p.x} ${p.y}`);
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".inode:not(.fold):not(.ghost)");
    for (const el of area.querySelectorAll(".inode.drop-target")) el.classList.remove("drop-target");
    link.to = over && over.dataset.id !== link.from ? over.dataset.id : null;
    if (link.to) over.classList.add("drop-target");
    link.at = p;
    link.moved = true;
  });
  const end = (ev) => {
    if (!link) return;
    const l = link;
    link = null;
    $("instance-edges").querySelector(".temp-edge")?.remove();
    for (const el of area.querySelectorAll(".inode.drop-target")) el.classList.remove("drop-target");
    const overSelf = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".inode")?.dataset.id === l.from;
    if (ev.type === "pointerup" && l.moved && !overSelf) openLinkMenu(l.ds, l.from, l.to, ev.clientX, ev.clientY, l.at);
  };
  area.addEventListener("pointerup", end);
  area.addEventListener("pointercancel", end);
})();

$("instance-align").onclick = () => { const ds = currentDataset(); if (ds) showAlignment(ds.id); };
$("instance-relayout").onclick = () => {
  const ds = currentDataset();
  if (!ds) return;
  ds.view.moved = null;
  ds.view.viewport = null;
  renderInstanceGraph(ds);
  applyInstanceViewport(ds);
};

function zoomInstances(z, sx, sy) {
  const ds = currentDataset();
  const v = instanceViewport(ds);
  if (sx == null) { const r = $("instance-canvas").getBoundingClientRect(); sx = r.width / 2; sy = r.height / 2; }
  z = Math.min(2.5, Math.max(0.2, z));
  v.x = sx - ((sx - v.x) * z) / v.zoom;
  v.y = sy - ((sy - v.y) * z) / v.zoom;
  v.zoom = z;
  applyInstanceViewport(ds);
}

/**
 * Save: keep the active project and its datasets in the browser now. Files
 * come only from Export.
 */
async function keepInBrowser() {
  if (document.activeElement && inspector.contains(document.activeElement)) document.activeElement.blur();  // commits the field
  clearTimeout(draftTimer); draftTimer = null;
  clearTimeout(aboxTimer); aboxTimer = null;
  const doc = docs[active], id = docId, before = edits, was = { unsaved, keptLabel };
  unsaved = false;
  keptLabel = `Saved in browser ${clock()}`;
  keepFailed = false;
  const draftOk = writeDraft(), aboxOk = await writeAbox(), ok = draftOk && aboxOk;
  const here = doc === docs[active] && docId === id;
  if (!ok) {
    if (here) ({ unsaved, keptLabel } = was); else if (docs.includes(doc)) Object.assign(doc, was);
    toast("Could not keep the project in the browser (storage is full or unavailable). Use Export ▸ Project · JSON to keep a file.", true);
  } else if (here && edits !== before) unsaved = true;  // changed while the datasets were written
  renderSaveStatus();
}

/** Export ▸ Project · JSON: write the project file in place, or choose one (saveAs), or download it. */
async function exportProject(saveAs) {
  const text = JSON.stringify(serialize(), null, 2) + "\n";
  const suggested = fileName || `${P.metadata.defaultPrefix || "ontology"}.json`;
  const doc = docs[active], id = docId, before = edits;
  let handle = fileHandle, name, confirmed = true;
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
      confirmed = false;
    }
    const saved = { fileHandle: handle, fileName: name, savedLabel: `${confirmed ? "Exported" : "Downloaded"} ${name} ${clock()}` };
    if (doc === docs[active] && docId === id) {
      ({ fileHandle, fileName, savedLabel } = saved);
      // Changes made while the file was written are not in it: they stay unsaved.
      if (edits === before) { dirty = false; unconfirmed = !confirmed; unsaved = false; }
      writeDraft();
      renderSaveStatus();
    } else if (docs.includes(doc) && doc.docId === id) {
      Object.assign(doc, saved);
      if (doc.edits === before) { doc.dirty = false; doc.unconfirmed = !confirmed; doc.unsaved = false; }
      writeDraftOf(doc);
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

const hasShapes = (project = P) => project.node_shapes.length + project.property_shapes.length > 0;
const turtleStem = () => (fileName || P.metadata.defaultPrefix || "ontology").replace(/\.json$/i, "");
/** What the TBox item writes: the ontology alone, or with the shapes in a project that keeps them there. */
const ontologyPart = () => (P.shapes_export === "separate" ? "ontology" : "all");
const TURTLE_PARTS = {
  ontology: { name: () => `${turtleStem()}.ttl`, done: "Exported the ontology" },
  all: { name: () => `${turtleStem()}.ttl`, done: "Exported the ontology and its shapes" },
  shapes: { name: () => `${turtleStem()}.shapes.ttl`, done: "Exported the shapes" },
  combined: { name: () => `${turtleStem()}.combined.ttl`, done: "Exported one file" },
};

/**
 * Export Turtle: the ontology, its shapes, both, or ("combined") both with the
 * active dataset. A file holding the whole project marks it exported.
 */
async function exportTtl(part = ontologyPart()) {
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
  if (part === "shapes" && !hasShapes()) { toast("This project has no shapes to export.", true); return; }
  const doc = docs[active], id = docId, before = edits, name = TURTLE_PARTS[part].name();
  const ds = part === "combined" ? currentDataset() : null;
  const whole = part === "all" || part === "combined" || (part === "ontology" && !hasShapes());
  try {
    let res;
    if (part === "combined") {
      // Project JSON, then the dataset's Turtle bytes, as for reasoning.
      const project = new TextEncoder().encode(JSON.stringify(serialize()));
      const turtle = ds ? (ds.edited || !ds.file ? datasetTurtle(ds) : ds.file) : "";
      res = await fetch("api/combined", {
        method: "POST", body: new Blob([project, turtle]),
        headers: { "Content-Type": "application/octet-stream", "X-Ontology-Project-Bytes": String(project.length), ...API_HEADERS },
      });
    } else {
      res = await fetch(`api/ttl?part=${part}`, { method: "POST", headers: { "Content-Type": "application/json", ...API_HEADERS }, body: JSON.stringify(serialize()) });
    }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      if (doc === docs[active] && docId === id) selectFromServerError(msg);  // the row is in that project
      toast(`Generator error: ${msg}`, true);
      return;
    }
    const ttl = await res.text();
    download(ttl, name, "text/turtle");
    // A download: in a file, unless the browser's dialog was cancelled.
    const exported = { savedLabel: `Downloaded ${name} ${clock()}` };
    if (!whole) { /* part of the project: it stays unsaved */ } else if (doc === docs[active] && docId === id) {
      savedLabel = exported.savedLabel;
      if (edits === before) { dirty = false; unconfirmed = true; unsaved = false; }
      writeDraft();
      renderSaveStatus();
    } else if (docs.includes(doc) && doc.docId === id) {
      Object.assign(doc, exported);
      if (doc.edits === before) { doc.dirty = false; doc.unconfirmed = true; doc.unsaved = false; }
      writeDraftOf(doc);
      renderTabs();
    }
    let warnings = [];
    try { warnings = JSON.parse(res.headers.get("X-Ontology-Warnings") || "[]"); } catch { /* header missing */ }
    const done = `${TURTLE_PARTS[part].done}${part === "combined" ? (ds ? `: ontology, shapes and ${ds.name}` : ": ontology and shapes; no dataset is bound") : ""}`;
    toast(warnings.length
      ? `${done} with ${warnings.length} OWL 2 DL warning${warnings.length > 1 ? "s" : ""}:\n${warnings.slice(0, 3).map((w) => "• " + w).join("\n")}`
      : `${done}.`);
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
$("history-btn").onclick = () => openHistoryDialog(true);
$("save-btn").onclick = () => keepInBrowser();

// ---- Open and Export menus in the top bar
/** Fills a menu's items for the current project, view and dataset, and names the item to focus. */
function prepareMenu(menu) {
  const ds = currentDataset();
  if (menu.id === "open-menu") {
    $("open-instance-sub").textContent = `Turtle bound to ${docLabel(captureDoc())}, shown in ABox`;
    return $("open-btn");
  }
  $("project-json-file").textContent = fileName && /\.json$/i.test(fileName) ? fileName : `${P.metadata.defaultPrefix || "ontology"}.json`;
  const separate = P.shapes_export === "separate";
  $("ttl-file").textContent = TURTLE_PARTS.ontology.name();
  $("ttl-label").textContent = separate || !hasShapes() ? "Ontology · TBox" : "Ontology · TBox + shapes";
  $("shapes-ttl-btn").hidden = !separate;
  $("shapes-ttl-btn").disabled = !hasShapes();
  $("shapes-ttl-file").textContent = hasShapes() ? TURTLE_PARTS.shapes.name() : "no shapes";
  $("combined-ttl-file").textContent = TURTLE_PARTS.combined.name();
  $("combined-ttl-sub").textContent = ds ? "Ontology, shapes and the active dataset" : "Ontology and shapes; no dataset bound";
  $("shapes-export-toggle").setAttribute("aria-checked", String(separate));
  $("export-instance-btn").disabled = !ds;
  $("export-instance-file").textContent = ds ? ds.name : "no dataset bound";
  $("export-prov-btn").disabled = !ds;
  $("export-prov-file").textContent = ds ? provName(ds) : "no dataset bound";
  const suggested = mainView === "instances" && ds ? $("export-instance-btn") : $("ttl-btn");
  for (const item of menu.querySelectorAll("[role=menuitem]")) item.classList.toggle("suggested", item === suggested);
  return suggested;
}
function closeMenus() {
  for (const menu of document.querySelectorAll(".topbar .menu")) {
    menu.hidden = true;
    $(menu.id.replace("-menu", "-menu-btn")).setAttribute("aria-expanded", "false");
  }
}
function toggleMenu(btn, menu) {
  const open = menu.hidden;
  closeMenus();
  if (!open) return;
  const first = prepareMenu(menu);
  menu.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  first.focus();
}
for (const [btn, menu] of [["open-menu-btn", "open-menu"], ["export-menu-btn", "export-menu"]]) {
  $(btn).onclick = () => toggleMenu($(btn), $(menu));
  $(menu).addEventListener("keydown", (ev) => {
    const items = [...$(menu).querySelectorAll("[role^=menuitem]:not(:disabled):not([hidden])")];
    const i = items.indexOf(document.activeElement);
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      items[(i + (ev.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    } else if (ev.key === "Escape") {
      ev.stopPropagation();
      closeMenus();
      $(btn).focus();
    }
  });
}
document.addEventListener("pointerdown", (ev) => { if (!ev.target.closest(".menu-wrap")) closeMenus(); });
const menuAction = (fn) => (ev) => { closeMenus(); fn(ev); };
$("open-btn").onclick = menuAction(openFile);
$("open-instance-btn").onclick = menuAction(() => $("instance-file-input").click());
$("project-json-btn").onclick = menuAction((ev) => exportProject(ev.shiftKey));
$("ttl-btn").onclick = menuAction(() => exportTtl());
$("shapes-ttl-btn").onclick = menuAction(() => exportTtl("shapes"));
$("combined-ttl-btn").onclick = menuAction(() => exportTtl("combined"));
$("shapes-export-toggle").onclick = () => {
  const separate = P.shapes_export !== "separate";
  mutate(() => { P.shapes_export = separate ? "separate" : "ontology"; });
  prepareMenu($("export-menu"));
  toast(separate ? "Shapes are exported to a file of their own." : "Shapes are exported in the ontology file.");
};
$("bundle-btn").onclick = menuAction(exportBundle);
$("add-dataset-btn").onclick = () => { newDataset(); render(); };
$("new-instance-btn").onclick = () => startNewInstance();
$("instance-empty-new").onclick = () => startNewInstance();
$("instance-empty-btn").onclick = () => $("instance-file-input").click();
$("view-instances").onclick = () => setMainView("instances");
$("run-reasoning").onclick = runReasoning;
$("instance-search").oninput = (ev) => {
  const ds = currentDataset();
  if (!ds) return;
  ds.view.query = ev.target.value;
  ds.view.page = 0;
  renderInstanceList(ds);
};
$("instance-hops").onchange = (ev) => {
  const v = currentDataset().view;
  v.hops = ev.target.value === "all" ? "all" : Number(ev.target.value);
  v.viewport = null;
  renderInstancesView();
};
$("instance-center").onclick = () => { const ds = currentDataset(); if (ds) { ds.view.viewport = null; renderInstanceGraph(ds); } };
$("instance-zoom-out").onclick = () => currentDataset() && zoomInstances(instanceViewport(currentDataset()).zoom / 1.2);
$("instance-zoom-in").onclick = () => currentDataset() && zoomInstances(instanceViewport(currentDataset()).zoom * 1.2);
$("export-instance-btn").onclick = menuAction(exportInstanceTtl);
$("export-prov-btn").onclick = menuAction(exportProvenance);
$("open-rules-btn").onclick = menuAction(() => pickRuleFile());
$("rules-file-input").onchange = (ev) => {
  const file = ev.target.files[0], replace = ruleTarget;
  ev.target.value = "";
  ruleTarget = null;
  if (file) bindRuleFile(file, replace);
};
$("instance-validate").onclick = () => runDatasetValidation();
$("instance-report-btn").onclick = () => { const ds = currentDataset(); if (ds && ds.report) { ds.report.closed = false; render(); } };
$("instance-problems").onclick = () => {
  const ds = currentDataset();
  if (!ds) return;
  ds.view.problems = !ds.view.problems;
  ds.view.page = 0;
  render();
};
$("instance-file-input").onchange = (ev) => {
  const file = ev.target.files[0];
  ev.target.value = "";
  if (file) openInstanceData(file);
};
$("instance-prev").onclick = () => pageInstanceSubjects(-1);
$("instance-next").onclick = () => pageInstanceSubjects(1);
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
  if (mod && ev.key.toLowerCase() === "s") {
    ev.preventDefault();
    if (ev.shiftKey) exportProject(true);  // Ctrl+Shift+S: export the project as a new file
    else keepInBrowser();
    return;
  }
  if (mod && ev.key.toLowerCase() === "o") { ev.preventDefault(); openFile(); return; }
  // Alt+PageDown / Alt+PageUp: the browser keeps Ctrl+PageDown for its own tabs.
  if (ev.altKey && !mod && (ev.key === "PageDown" || ev.key === "PageUp") && docs.length > 1) {
    ev.preventDefault();
    switchTo((active + (ev.key === "PageDown" ? 1 : docs.length - 1)) % docs.length);
    return;
  }
  // In the ABox view only undo and redo apply: the other shortcuts would change the hidden TBox.
  if (mainView === "instances") {
    if (typing || !mod) return;
    if (ev.key.toLowerCase() === "z") { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
    else if (ev.key.toLowerCase() === "y") { ev.preventDefault(); redo(); }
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
  // In the ABox view a Turtle file is instance data for the active project,
  // as with Open ▸ Open instance data; other files open as projects.
  if (mainView === "instances" && /\.ttl$/i.test(f.name)) openInstanceData(f);
  else readFile(f, null);
});
window.addEventListener("beforeunload", (ev) => {
  flushDraft();
  flushAbox();
  // Everything is kept in the browser; ask only when that failed.
  if (keepFailed && docs.some((_, i) => docDirty(docAt(i)) || docAt(i).unsaved)) { ev.preventDefault(); ev.returnValue = ""; }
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
    flushAbox();
    try { localStorage.removeItem(PAGE_PREFIX + pageId); } catch { /* ignore */ }
  });
  migrateLegacyDraft();
  const drafts = storedDrafts();
  // This page's own drafts (a reload), oldest first so the newest ends up active.
  const restored = restoreDrafts(drafts.filter((d) => d.owner === pageId).reverse());
  if (!docs.length) openDoc(emptyProject(), "");
  // A reload comes back to the view it left (TBox, ABox or shapes).
  if (restored && (viewBeforeReload === "instances" || viewBeforeReload === "shapes")) setMainView(viewBeforeReload);
  // Drafts of closed or crashed pages: claim them, then keep those no other page claimed meanwhile.
  const orphans = drafts.filter((d) => d.owner !== pageId && !pageAlive(d.owner));
  for (const d of orphans) {
    try { localStorage.setItem(DRAFT_PREFIX + d.docId, JSON.stringify({ ...d, owner: pageId })); } catch { /* ignore */ }
  }
  const report = (n) => {
    if (n) toast(`Restored ${n} project${n > 1 ? "s" : ""} kept in the browser.`);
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
  docs: () => docs.map((_, i) => { const d = docAt(i); return { docId: d.docId, fileName: d.fileName, dirty: d.dirty, unsaved: Boolean(d.unsaved), active: i === active, ontoIRI: d.P.metadata.ontoIRI }; }),
  open: (raw, name) => openDoc(raw, name || "", null), activate: (i) => switchTo(i), close: (i) => closeDoc(i), pageId,
  view: () => mainView, setView: (v) => setMainView(v), report: () => shaclReport,
  instances: () => ({
    active: datasetIndex,
    datasets: datasets.map((d) => ({ name: d.name, revision: d.revision, triples: d.triples })),
    focus: currentDataset()?.view.focus ?? null, selected: currentDataset()?.view.selected ?? null,
    viewport: currentDataset()?.view.viewport ? { ...currentDataset().view.viewport } : null,
  }),
};

})();

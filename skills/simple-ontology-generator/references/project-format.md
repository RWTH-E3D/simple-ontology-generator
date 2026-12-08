# Ontology JSON format

The JSON project file is the primary project format: the GUI
(`gui/index.html`) saves and loads it. An Excel workbook is an alternative input
that mirrors it one-to-one: every top-level key is a sheet, every sheet is a
list of rows, every row key is an Excel column. The generator builds the
ontology from either input through the same code path.

```json
{
  "format": "simple-ontology/1",
  "metadata": {
    "title": "Building Topology", "description": "", "defaultPrefix": "ex",
    "ontoIRI": "https://example.org/onto/", "versionInfo": "0.1",
    "prefixes": ["ex=https://example.org/terms/", "qudt=http://qudt.org/schema/qudt/", "geo=http://www.opengis.net/ont/geosparql#"],
    "importsOnto": [], "createdBy": ["Jane Doe"], "contributedBy": [],
    "createdOn": "2026-10-03", "license": ""
  },
  "classes": [
    {
      "id": "ex:Room", "label_en": "Room", "label_de": "Raum",
      "definition_en": "", "definition_de": "",
      "parent": ["ex:Space"], "disjointWith": []
    }
  ],
  "restrictions": [
    { "class_id": "ex:Room", "property": "ex:hasWindow", "constraint": "owl:minCardinality",
      "value": "1", "onClass": "ex:Window", "onDataRange": "" },
    { "class_id": "ex:Room", "property": "ex:area", "constraint": "owl:cardinality",
      "value": "1", "onClass": "", "onDataRange": "xsd:decimal" },
    { "class_id": "ex:Room", "property": "ex:isPartOf", "constraint": "owl:someValuesFrom",
      "value": "ex:Storey", "onClass": "", "onDataRange": "" }
  ],
  "object_properties": [
    {
      "id": "ex:contains", "label_en": "contains", "label_de": "", "definition_en": "", "definition_de": "",
      "domain": ["ex:Building", "ex:Storey"], "domain_mode": "union",
      "range": ["ex:Space"], "range_mode": "",
      "inverseOf": "ex:isContainedIn", "parent": [],
      "characteristics": ["owl:TransitiveProperty"]
    }
  ],
  "data_properties": [
    {
      "id": "ex:area", "label_en": "area", "label_de": "", "definition_en": "", "definition_de": "",
      "domain": ["ex:Room"], "domain_mode": "", "range_datatype": "xsd:decimal", "parent": [],
      "characteristics": ["owl:FunctionalProperty"]
    }
  ],
  "datatypes": [
    { "id": "geo:wktLiteral", "editorialNote_en": ["Referenced by reused axioms"],
      "annotations": ["rdfs:isDefinedBy=http://www.opengis.net/ont/geosparql"] }
  ],
  "layout": {
    "nodes": { "ex:Room": { "x": 120, "y": 80 }, "prop:ex:contains": { "x": 300, "y": 40 } },
    "viewport": { "x": 0, "y": 0, "zoom": 1 }
  }
}
```

## General rules

- Top-level keys are the sheet names. Each sheet is a list of row objects whose
  keys are the Excel column names; `metadata` is a single object.
- A multi-valued column is either a JSON list of strings or a `;`-separated
  string, exactly as in Excel. Missing keys, `null` and `""` mean "empty".
- In JSON every sheet is optional. In Excel `metadata`, `classes`,
  `object_properties` and `data_properties` are required; `restrictions`,
  `annotation_properties`, `datatypes`, `node_shapes` and `property_shapes`
  are optional. Every column except `id` / `class_id` (and `path` on
  `property_shapes`) is optional.
- `format` is optional; when present it must be `simple-ontology/1`.
- `layout` is GUI state only and is ignored by the generator. Unknown top-level
  keys are ignored as well. Layout keys are class ids (or external term ids);
  `prop:<id>` keys hold the position of an object property's hub node in the GUI.
  `layout.view` holds the GUI's view filters (`hiddenEdges`, `hideExternal`,
  `collapsed`) and is likewise ignored by the generator.
- Errors name the sheet and the row (Excel row number; 1-based list index in
  JSON), e.g. `restrictions row 3: ...`.
- Non-fatal OWL 2 DL issues are reported as warnings (CLI: `warning: ...` on
  stderr; server: `warnings` list), the output is still written.
- Every POST to the local server's `/api/*` endpoints requires the
  `X-Ontology-Canvas: 1` request header.

## `metadata`

| column | values | RDF on the ontology IRI |
|---|---|---|
| `title`, `description` | single text value | `dcterms:title`, `dcterms:description` |
| `titleLang`, `descriptionLang` | optional BCP 47 language tags, such as `en` or `de` | language tags on the corresponding title and description literals |
| `ontoIRI` | single, absolute IRI | identifies the ontology; independent of term namespaces |
| `prefixes` | multi, `prefix=namespaceIRI` | optional explicit namespace bindings for term IDs and references; do not create imports |
| `defaultPrefix` | single | prefix used by the editor for new terms; if not explicitly bound, it uses the namespace derived from `ontoIRI` |
| `versionInfo` | single | `owl:versionInfo` |
| `versionIRI` | single, absolute IRI | `owl:versionIRI`; when empty, derived as `<ontoIRI without trailing / or #>/<versionInfo>` only if that is a valid IRI. Human-readable versions such as `0.8.2 (draft)` remain only in `owl:versionInfo`. |
| `importsOnto` | multi, absolute ontology IRIs | `owl:imports`; independent of namespace bindings |
| `createdBy`, `contributedBy` | multi | `dcterms:creator`, `dcterms:contributor`: an absolute IRI (or `<IRI>`) becomes an IRI, anything else a plain literal (same rule as `license`) |
| `createdOn` | single date | `dcterms:created` (`xsd:date`) |
| `license` | single | `dcterms:license` (IRI or text) |
| `seeAlso` | multi, IRIs/CURIEs | `rdfs:seeAlso` |
| `annotations` | multi | any other annotation on the ontology, same `PROPERTY=VALUE` syntax and checks as the term `annotations` column (see "Annotations") |

All columns are optional. The legacy `prefix` binds directly to `ontoIRI`,
`externalPrefixes` adds bindings, and `prefix=IRI` entries in `importsOnto` both
bind and import. The builder still accepts them; the editor migrates them to
`prefixes`, `defaultPrefix`, and bare import IRIs when opening an older project.
When `defaultPrefix` has no explicit binding, its namespace is `ontoIRI` with a
trailing `#` added unless it already ends in `#`, `/`, or `:`. An explicit entry
in `prefixes` takes precedence, so the ontology IRI and term namespace can
remain independent.
`versionIRI`, `seeAlso` and `annotations` are optional columns of the Excel
`metadata` sheet (`;`-separated where multi).
Values that the fixed columns cannot hold go to `annotations`, e.g. an
additional `dcterms:title="Bautopologie"@de`,
`dcterms:issued="2018-06-21T12:00:00"^^xsd:dateTime`,
`owl:priorVersion=<https://w3id.org/bot-0.3.1>`. On import, one title and
description (including their language tags) fill the main metadata fields,
preferring an untagged value, then English; additional values remain in
`annotations`. A prefix bound to the ontology IRI
with a trailing `#` or `/` is selected as the default term prefix when no
prefix is bound to the exact ontology IRI. An explicit `owl:versionIRI` fills
`versionIRI` even when it equals the IRI derived from `versionInfo`.
The Canvas Ontology panel edits `titleLang` and `descriptionLang` alongside their
texts. For other quoted literal annotations, its language input edits the
`@lang` suffix while the project stores the usual `PROPERTY="text"@lang` entry.

- Exports name the standard built-in bindings explicitly. A JSON export written by
  the GUI or the generator adds `rdf`, `rdfs`, `owl`, `xsd`, `skos`, `dcterms` and `sh` as
  `prefix=namespaceIRI` entries in `metadata.prefixes` when the project does not
  declare them itself, once each, next to the project's own bindings; declared
  bindings are kept as written and never duplicated. Turtle exports declare every
  prefix the graph uses, the built-ins included.

## `equivalentTo` (classes)

Optional multi-valued column on `classes`: classes equivalent to this one,
written as `owl:equivalentClass`. Checked like `disjointWith` (must be a class:
not a local property, not a datatype). A class listed as equivalent to itself is
an error, as is a class listed as disjoint with itself.

## `equivalentClassExpression` (classes)

Enter a Manchester class expression in the Canvas class inspector under
**Equivalent class definition**, in the `equivalentClassExpression` column of the
Excel `classes` sheet, or in the matching JSON field.

```json
{
  "id": "ex:Parent",
  "equivalentClassExpression": "ex:Person and (ex:hasChild some ex:Person)"
}
```

Declare `ex:Person` in `classes`, `ex:hasChild` in `object_properties`, and bind
`ex` in the project metadata. With this definition, an individual is a Parent
if and only if it is a Person with at least one child who is also a Person.
Existing `equivalentTo` values still create separate equivalence axioms.
Rows in `restrictions` still create subclass axioms, which express necessary
conditions for class membership.

- Use prefixed names or full IRIs in angle brackets. The project must declare
  the referenced classes and object properties. The standard OWL top and
  bottom classes and object properties can also be used.
- Use `and` for conjunction and `some` for the existence of at least one value
  of an object property in a class expression. The keywords are lowercase.
  `ex:Person and ex:hasChild some ex:Person` has the same meaning as the example
  above because `some` binds more tightly than `and`.
- Use parentheses for nested expressions. For instance,
  `ex:hasChild some (ex:Person and ex:Student)` requires at least one child who
  meets both conditions. You can nest restrictions, as in
  `ex:hasChild some (ex:hasChild some ex:Person)`.
- Combine alternatives with `or` and negate an expression with `not`.
  `and` binds more tightly than `or`. Use parentheses to group alternatives.
- `ex:hasChild only ex:Person` constrains every child to be a Person.
  `ex:hasChild value ex:Alice` requires a link to that particular individual.
  Enumerate individuals with braces, as in `{ex:Alice, ex:Bob}`.
- Use `min`, `max`, or `exactly` with a nonnegative integer. For example,
  `ex:hasChild min 2` counts all children and `ex:hasChild exactly 2 ex:Person`
  counts children who are Persons. See the [Protégé class expression syntax reference](https://protegeproject.github.io/protege/class-expression-syntax/).

For multiple definitions, separate the expressions with a semicolon (`;`) in
the Canvas or Excel. A semicolon within an angle-bracketed IRI stays part of
that IRI. Use an array of strings for multiple definitions in JSON.

```json
{
  "id": "ex:Parent",
  "equivalentClassExpression": [
    "ex:Person and (ex:hasChild some ex:Person)",
    "ex:Person and (ex:isGuardianOf some ex:Person)"
  ]
}
```

In this example, either expression is sufficient for Parent membership, and
Parent membership implies both expressions. Turtle represents each definition
as its own `owl:equivalentClass` axiom, with `owl:intersectionOf` and
`owl:Restriction` where applicable. Import restores every supported anonymous
definition as editable text. Equivalences to named classes open in `equivalentTo`.

## Property axioms

Optional columns on `object_properties`:

| column | meaning |
|---|---|
| `equivalentTo` | multi: equivalent object properties → `owl:equivalentProperty` |
| `disjointWith` | multi: disjoint object properties → `owl:propertyDisjointWith` |
| `chains` | multi: each entry is a chain `p1 o p2 [o p3 ...]` (≥ 2 object properties, separated by ` o `) → `P owl:propertyChainAxiom ( p1 p2 ... )`, meaning p1 ∘ p2 ⊑ P |

Optional columns on `data_properties`: `equivalentTo`, `disjointWith`
(data properties only). A property in its own `disjointWith` list is an error;
its own `equivalentTo` list is allowed.

- Errors: a local class/datatype in these columns, a local data property in an
  object-property column or vice versa, a chain with fewer than two links.
- A property with a chain axiom is non-simple, like a transitive one (and so are
  its super-properties and inverses). Warnings additionally cover non-simple
  properties in `disjointWith`.

## Annotations

Language-tagged annotation columns on `classes`, `object_properties`,
`data_properties`, `annotation_properties` and `datatypes`, named `<name>_<lang>` or just
`<name>` for a literal without a language tag. `<lang>` is a BCP 47 tag
with 2–3 letters followed by optional 1–8 character alphanumeric subtags
(`en`, `de`, `fr`, `zh`, `pt-BR`, …). Other tags remain reported as not imported.

| name | property | values |
|---|---|---|
| `label` | `rdfs:label` | single |
| `definition` | `skos:definition` | single |
| `comment` | `rdfs:comment` | single |
| `altLabel` | `skos:altLabel` | multi (`;`) |
| `example` | `skos:example` | multi |
| `editorialNote` | `skos:editorialNote` | multi |

Columns such as `label_en`, `definition_de`, `label_fr`, `comment_en`,
`altLabel_de` and `label` are supported. Unknown columns that
look like annotations, such as `old_id` or `note_en`, are ignored with one warning
per column per sheet. Known annotation names with invalid tags are errors.
Further columns:

- `seeAlso` (multi, IRIs/CURIEs) → `rdfs:seeAlso`;
- `deprecated` (`true`/`false`, empty = false) → `owl:deprecated true`;
- `annotations` (multi) for any other annotation property: entries
  `PROPERTY=VALUE`, where VALUE is `"text"`, `"text"@lang`, `"text"^^DATATYPE`,
  a number, `true`/`false`, a CURIE or `<IRI>`. PROPERTY must be a declared
  annotation property (local, `rdfs:`/`skos:`/`dcterms:`/`owl:` built-ins, or
  external).

The optional `annotation_properties` sheet (`id`, the annotation columns above,
`parent` → `rdfs:subPropertyOf`) declares `owl:AnnotationProperty` terms.
The optional `datatypes` sheet (`id` and the annotation columns above) declares
`rdfs:Datatype` terms. It supports `seeAlso`, `deprecated` and custom
`annotations`, including `rdfs:isDefinedBy=<IRI>`. Explicit declarations of
standard datatypes such as `xsd:date` are retained; a range reference alone
does not create a datatype declaration.

The importer maps labels in other languages, comments, alt labels, `seeAlso`,
`deprecated` and custom annotations.

## `restrictions` sheet (one restriction per row)

| column | meaning |
|---|---|
| `class_id` | the restricted class; must be defined in `classes` |
| `property` | object or data property (CURIE/IRI) |
| `constraint` | `owl:someValuesFrom`, `owl:allValuesFrom`, `owl:hasValue`, `owl:minCardinality`, `owl:maxCardinality`, `owl:cardinality` |
| `value` | some/all: a class (object property) or datatype (data property); hasValue: an individual CURIE/IRI or a literal (`"quoted"`, number, `true`/`false`); cardinalities: a non-negative integer |
| `onClass` | cardinalities on an object property only: makes it qualified |
| `onDataRange` | cardinalities on a data property only: makes it qualified |

### Union fillers

A some/all `value`, `onClass` and `onDataRange` may name several classes or
datatypes, meaning "any of them": a JSON list (`["schema:Person",
"schema:Organization"]`) or, in a workbook cell, `;`-separated values. They are
written as one anonymous union instead of a named filler:

```turtle
ex:Publication rdfs:subClassOf [ a owl:Restriction ; owl:onProperty schema:author ;
    owl:allValuesFrom [ a owl:Class ; owl:unionOf ( schema:Person schema:Organization ) ] ] .
```

On a local data property, or with `onDataRange`, the union is
`[ a rdfs:Datatype ; owl:unionOf ( ... ) ]`. On an external property, the
members decide: all datatypes give a datatype union, otherwise a class union;
mixing classes and datatypes is an error. A union applies to that class only, so
it is the way to say "a Publication's author is a Person or an Organization"
without a global `rdfs:domain`/`rdfs:range` on `schema:author`.

`owl:hasValue` and the cardinalities take exactly one value (a `hasValue`
literal is never split at `;`). Exports write one value as a string and
several as a list.

Output, as `rdfs:subClassOf [ a owl:Restriction ; owl:onProperty P ; ... ]`:

- some/all/hasValue: the corresponding OWL restriction predicate.
- cardinality without `onClass`/`onDataRange`: `owl:minCardinality` etc.
- cardinality with `onClass` X: `owl:minQualifiedCardinality` / `owl:maxQualifiedCardinality` /
  `owl:qualifiedCardinality` with `owl:onClass X`; with `onDataRange` D: the same with `owl:onDataRange D`.
- `onClass`/`onDataRange` on a non-cardinality constraint, or both at once: error.

Legacy form: the parallel `OWL_restriction_Property`, `OWL_restriction_constraint`,
`OWL_restriction_Class` columns on `classes` are still read (unqualified only)
and combined with the `restrictions` sheet. Excel → JSON conversion and the GUI
migrate them into `restrictions` rows (legacy order first) and drop the legacy columns.

## Importing an existing ontology (TTL / RDF → JSON)

The generator reads `.ttl`, `.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld` as input
and converts it to a JSON project (output path `.json`). JSON-LD imports accept
inline object contexts only; remote context URLs are rejected. The importer is
the inverse of the builder for the subset it supports:

- exactly one `owl:Ontology` (none or several is an error); its IRI becomes
  `ontoIRI`; used namespace bindings become `prefixes`, and a prefix bound
  directly to the ontology IRI becomes `defaultPrefix`; `dcterms:title`,
  `dcterms:description`, `owl:versionInfo`, `dcterms:creator`,
  `dcterms:contributor`, `dcterms:created`, `dcterms:license` fill `metadata`;
  `owl:imports` becomes bare ontology IRIs in `importsOnto`;
- `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`,
  `owl:AnnotationProperty`, `rdfs:Datatype` with all annotations of the "Annotations" section,
  parents, `owl:disjointWith`, `owl:equivalentClass` (named classes and the
  Manchester subset above),
  domain/range (including a single `owl:unionOf` → mode `union`, for a data
  property range an `rdfs:Datatype` union),
  `owl:inverseOf`, characteristics, and the "Property axioms" section for applicable term kinds;
- `rdfs:subClassOf` restrictions → `restrictions` rows (qualified cardinalities
  and union fillers included; union members keep their RDF list order);
- SHACL shapes of the subset in "SHACL shapes" → `node_shapes` and
  `property_shapes` rows.

Ids are written as CURIEs where a prefix is bound, else as absolute IRIs. Rows
are sorted by id. A literal that a fixed column cannot hold exactly, such as a
value with leading or trailing whitespace or a second value in the same
language for a single column (`label_nl`), goes to the row's (or the
ontology's) `annotations` in the quoted syntax, so its text is kept unchanged.
`owl:versionIRI` fills `versionIRI` only when it differs from the derived one.
Every triple the importer does not map is reported as a warning
("not imported: …", one per triple, then the total count) — nothing is dropped
silently. Building the imported JSON again must give an isomorphic graph for
any ontology produced by this generator.

## SHACL shapes (`node_shapes`, `property_shapes`)

SHACL shapes check instance data (an ABox) against fixed rules, while the OWL
sheets describe the vocabulary. The two optional shape sheets are written into
the same graph, so an exported Turtle file holds the ontology and its shapes.
The Canvas edits them in its Shapes view; see [Help](help.md).

```json
"node_shapes": [
  { "id": "ex:RoomShape", "targetClass": ["ex:Room"], "property": ["ex:IdentifierShape"],
    "name_en": "Room", "message_en": "" }
],
"property_shapes": [
  { "id": "ex:IdentifierShape", "path": "ex:identifier", "minCount": "1", "maxCount": "1",
    "pattern": "^[A-Z]{2}-[0-9]+$" },
  { "shape": "ex:RoomShape", "path": "ex:area", "maxCount": "1", "datatype": "xsd:decimal",
    "minExclusive": "0", "message_en": "The area is one positive decimal number." }
]
```

```turtle
ex:RoomShape a sh:NodeShape ; sh:targetClass ex:Room ; sh:name "Room"@en ;
    sh:property ex:IdentifierShape ,
        [ a sh:PropertyShape ; sh:path ex:area ; sh:maxCount 1 ; sh:datatype xsd:decimal ;
          sh:minExclusive 0 ; sh:message "The area is one positive decimal number."@en ] .
ex:IdentifierShape a sh:PropertyShape ; sh:path ex:identifier ;
    sh:minCount 1 ; sh:maxCount 1 ; sh:pattern "^[A-Z]{2}-[0-9]+$" .
```

### `node_shapes` (`sh:NodeShape`)

| column | values | RDF |
|---|---|---|
| `id` | required, CURIE/IRI | the shape |
| `targetClass` | multi, classes | `sh:targetClass` |
| `targetNode` | multi, values (see below) | `sh:targetNode` |
| `targetSubjectsOf`, `targetObjectsOf` | multi, properties | `sh:targetSubjectsOf`, `sh:targetObjectsOf` |
| `property` | multi, ids of property shapes **with an id** in this project | `sh:property` |
| `severity` | `sh:Violation`, `sh:Warning` or `sh:Info`; empty = Violation | `sh:severity` |
| `deactivated` | `true`/`false`, empty = false | `sh:deactivated true` |
| `name`, `description`, `message` | text, also `<name>_<lang>` such as `message_en` | `sh:name`, `sh:description`, `sh:message` |

### `property_shapes` (`sh:PropertyShape`)

A property shape constrains the values of one property on each focus node.

- **Inline** (no `id`): a blank node of the node shape named in `shape`, like
  `class_id` in `restrictions`. `shape` is required then.
- **Shared** (with an `id`): a named shape that node shapes list in their
  `property` column, so several node shapes can use it. It may also name an
  owner in `shape`, or have targets of its own (a standalone property shape).

| column | values | RDF |
|---|---|---|
| `id` | optional, CURIE/IRI | a named shape; empty = blank node |
| `shape` | the owning node shape's `id` | `<shape> sh:property <this>` |
| `path` | required, one property (CURIE/IRI) | `sh:path` |
| `minCount`, `maxCount` | non-negative integer | `sh:minCount`, `sh:maxCount` (`xsd:integer`) |
| `datatype` | one datatype | `sh:datatype` |
| `class` | multi, classes (all must hold) | `sh:class` |
| `nodeKind` | `sh:IRI`, `sh:BlankNode`, `sh:Literal`, `sh:BlankNodeOrIRI`, `sh:BlankNodeOrLiteral`, `sh:IRIOrLiteral` | `sh:nodeKind` |
| `pattern`, `flags` | regular expression; flags from `s`, `m`, `i`, `x`, `q` (need a pattern) | `sh:pattern`, `sh:flags` |
| `minLength`, `maxLength` | non-negative integer | `sh:minLength`, `sh:maxLength` |
| `minInclusive`, `maxInclusive`, `minExclusive`, `maxExclusive` | a literal (see below) | the same `sh:` predicates |
| `in` | multi, values | `sh:in ( … )` (an RDF list in the given order) |
| `hasValue` | one value | `sh:hasValue` |
| `targetClass`, `targetNode`, `targetSubjectsOf`, `targetObjectsOf` | as on node shapes | targets of a standalone property shape |
| `severity`, `deactivated`, `name`, `description`, `message` | as on node shapes | the same `sh:` predicates |

Values (`targetNode`, `in`, `hasValue`, the four range columns) use the
syntax of custom annotations: `"text"`, `"text"@lang`, `"lexical"^^datatype`,
an integer, a decimal, `true`/`false`, a CURIE or `<IRI>`. Text must be
quoted (`"red"`, not `red`); the range columns only take literals. In a
workbook cell, `;` separates values outside quotes, so `"a; b"; "c"` is two
values.

Checks (errors name the sheet and row, e.g. `property_shapes row 2: ...`):

- shape ids are unique across both sheets; a shape may share its IRI with a
  class of this project, but not with a property or datatype. The class is
  then itself the shape (an implicit class target): the Canvas's validator,
  pySHACL, checks every instance of that class;
- `targetClass` and `class` must be classes, `datatype` a datatype, `path`
  and the subjects/objects-of targets properties (not a class or datatype),
  in the same way as the OWL sheets are checked;
- `property` entries must be shared property shapes of this project, and
  `shape` must be a node shape of this project.

Warnings: a node shape without a target that is not also a class, a shared
property shape no node shape uses and without a target, `minCount` greater
than `maxCount` (or `minLength` greater than `maxLength`).

Out of scope for now: complex paths (`sh:inversePath`, sequence and
alternative paths), nested shapes (`sh:node`, `sh:and`, `sh:or`, `sh:not`,
`sh:xone`, `sh:qualifiedValueShape`, property shapes inside property shapes),
`sh:closed`, and SHACL rules and SPARQL constraints. On import they stay in the
"not imported" report. A property shape with a complex path is not imported at
all, so its constraints are reported rather than attached to the wrong
property. Imported blank-node property shapes without `a sh:PropertyShape`
gain that type when the project is built again; nothing else is added.

### `bound_rules` (rule files maintained elsewhere)

```json
"bound_rules": [
  { "id": "m3k2x9", "name": "room-rules.ttl", "format": "ttl",
    "sha256": "5f1c…" }
]
```

A bound rule file is referenced, never embedded: its text stays in the browser
that bound it (see [Help](help.md#rule-files-maintained-elsewhere)). The generator
ignores `bound_rules`; the shapes it exports come from the two shape sheets only.

### `shapes_export` (where shapes are exported)

`"shapes_export": "separate"` makes the Canvas export the shapes to a file of
their own, beside the ontology file. A project without it, or with
`"ontology"`, exports them in the ontology file, as projects did before. New and
imported projects get `"separate"` (see
[Help](help.md#separate-and-combined-exports)). The generator ignores the key:
its output always holds the ontology and its shapes.

## Domain / range mode

- `domain_mode` and `range_mode` (object and data properties):
  `""` or `intersection` (default: one `rdfs:domain` /
  `rdfs:range` triple per value, i.e. the property's domain is the
  intersection) or `union`.
- `union` with two or more values: a single `rdfs:domain` (or `rdfs:range`)
  pointing to `[ a owl:Class ; owl:unionOf ( A B ... ) ]`. With one value it
  behaves like `intersection`. Any other mode value is an error.
- A data property's `range_datatype` may list several datatypes (a JSON list,
  or `;`-separated in a workbook); with `range_mode` `union` the range is
  `[ a rdfs:Datatype ; owl:unionOf ( xsd:string xsd:anyURI ) ]`. Exports write
  one datatype as a string and several as a list.
- These are global axioms: every use of the property, on any subject, is
  affected. To constrain values for one class only, use a restriction with a
  union filler (see "Union fillers") instead.

## `characteristics`

- object properties: `owl:FunctionalProperty`, `owl:InverseFunctionalProperty`,
  `owl:TransitiveProperty`, `owl:SymmetricProperty`, `owl:AsymmetricProperty`,
  `owl:ReflexiveProperty`, `owl:IrreflexiveProperty`
- data properties: `owl:FunctionalProperty` only

## OWL 2 DL checks

Checked against the terms defined in this project ("local"); references to
external terms are not type-checked, except that `xsd:*`, `rdf:langString`,
`rdf:PlainLiteral`, `rdfs:Literal` and `owl:rational`/`owl:real` count as datatypes.

Errors:

- a class `parent` / `disjointWith` / restriction `value` (some/all on an object
  property) / `onClass` / object property `domain`/`range` / data property
  `domain` that is a local property or a datatype;
- a data property `range_datatype` or `onDataRange` that is a local class or property;
- a restriction `property`, `inverseOf` or property `parent` naming a local class;
- object property `parent`/`inverseOf` naming a local data property, and vice versa
  for data property `parent`;
- on a local data property: some/all `value` that is a local class, `onClass`,
  or `owl:hasValue` with an IRI value; on a local object property: some/all
  `value` that is a datatype, `onDataRange`, or `owl:hasValue` with a literal.

Warnings (valid RDF, but outside OWL 2 DL):

- a non-simple object property — transitive, the inverse of a non-simple
  property, or a super-property of a non-simple property — that is functional,
  inverse functional, asymmetric or irreflexive, or used in any cardinality
  restriction;
- symmetric + asymmetric, reflexive + irreflexive on the same property (contradictory).

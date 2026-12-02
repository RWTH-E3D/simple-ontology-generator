# Changelog

## v0.2.0

### SHACL shapes

- New optional `node_shapes` and `property_shapes` sheets (JSON and Excel):
  node shapes with targets, severity, deactivated and language-tagged
  name/description/message; property shapes on one property path with
  `minCount`/`maxCount`, `datatype`, `class`, `nodeKind`, `pattern`/`flags`,
  `minLength`/`maxLength`, the four range constraints, `in` and `hasValue`.
  Inline property shapes are blank nodes of their node shape; shared ones have
  an id and can be listed by several node shapes.
- The generator writes them as SHACL into the ontology graph, with errors that
  name the sheet and row; the importer maps the same subset back and reports
  the rest (complex paths, nested shapes, rules) as not imported.
- Canvas: a Shapes view next to the canvas, with inspectors, live checks and
  shortcuts from a class to its shapes.
- Validate an instance data file with pySHACL from the command line
  (`--validate-data FILE`, exit status 3 when it does not conform; `--data-only`
  leaves the ontology out of the data graph) and from the Canvas
  (`POST /api/validate-shacl`), optionally with the ontology added to the
  data graph; the report links each result to its shape.
- `sh` is a standard built-in prefix: JSON exports list
  `sh=http://www.w3.org/ns/shacl#` next to the other built-ins.
- New dependency pySHACL 0.40, which needs rdflib 7.6; the skill's script
  header lists it too.

## v0.1.0

First public release.

### Simple Ontology Canvas

- Visual editor for OWL ontologies (TBox): classes, object, data and annotation
  properties, and datatypes, with labels, definitions and other annotations in
  several languages.
- Class restrictions (some/all values, has value, plain and qualified
  cardinalities), including union fillers such as "an author is a Person or an
  Organization".
- Property axioms: domain and range (intersection or union), characteristics,
  inverses, sub-properties, equivalent and disjoint properties, property chains.
- Ontology metadata: ontology and version IRI, title and description with
  language tags, namespace bindings, imports and custom annotations.
- Live checks for invalid references and OWL 2 DL issues, and a note when a
  project puts domain or range on another vocabulary's properties.
- Open JSON projects and RDF ontologies (Turtle, RDF/XML, N-Triples, N3,
  JSON-LD); save JSON; export Turtle.
- Several projects in tabs, with imports between open projects, and a bundle
  export of their Turtle files with an XML catalog for Protégé.

### Generator and agent skill

- Command-line generator: JSON project or Excel workbook to OWL (Turtle or
  another rdflib format), Excel to JSON, and RDF to an editable JSON project.
  It validates the project, names the sheet and row of every error, and writes
  `catalog-v001.xml` for local imports.
- Agent skill `simple-ontology-generator`, which bundles the generator, the
  templates and the format references, and runs without the Canvas.
- Templates: an empty project and a small example ontology, each as JSON and as
  an Excel workbook.

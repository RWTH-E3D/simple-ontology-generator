# Changelog

## v0.3.0

### Instance data (ABox)

- New **ABox** view next to TBox and Shapes. **Open ▸ Open instance data**
  (or a Turtle file dropped on the view) binds a dataset to the project
  without an ontology header, TBox or shapes. Several datasets per project,
  one active; **+** starts an empty one for the TBox.
- Instance literals keep their exact spelling, datatype and language
  (`007`, `"1"^^xsd:boolean`, `20.00`), and blank nodes keep their links,
  through export and reopening.
- Browse neighbourhoods in layers with paging, search instances, jump between
  a class and its instances; each view keeps its selection and viewport.
  Large files (tens of thousands of statements) open and draw in linear time.
- Edit individuals in the inspector: types, values and links as drafts until
  **Apply**, each applied field one undo step. Create, link and delete
  instances on the canvas. Terms the TBox does not define are marked and
  listed in **Problems**, never blocked.
- **Save** keeps projects and datasets in the browser (IndexedDB, record by
  record); every file comes from **Export**.
- Each dataset keeps a change log; **Export ▸ Provenance · PROV-O** writes its
  exported versions and the edits between them.
- **Run reasoning** shows OWL 2 RL inferred types and object property links
  on the canvas, apart from the asserted data.

### SHACL validation

- **Bind SHACL rules** adds a rule file maintained elsewhere, without an
  ontology header, read-only and run as written. A dataset is validated with
  the project's shapes and its bound rule files; the report names each rule
  source, marks instances and pages results.
- **Apply** checks a draft first: a new or worse violation, or an incomplete
  check, blocks it; new warnings need confirming; earlier results are shown
  once.
- **Undo** and **Redo** of instance data are checked the same way. A blocked
  step changes nothing and opens the **Undo history**, where actions (also
  not adjacent ones) are selected, checked together and undone together;
  the action tried is the only one preselected.
- A dataset report depends on the rules only (shapes, rule files, axioms,
  namespaces): annotation edits leave it current. An ontology edit, undo or
  redo that changes the rules, or leaves a term the data uses undefined, says
  so by name.
- **Validate data…** in the Shapes view checks a bound dataset (the active
  one by default, or all of them), or a file.

### OWL

- Equivalent class definitions in Manchester syntax, with Boolean, value,
  enumeration and cardinality expressions, several definitions per class,
  imported from and exported to Turtle.

### Mixed files and exports

- **Open project…** splits an RDF file that mixes ontology, shapes and
  instance data: the project gets what it can hold, a bound dataset gets the
  instance data, and a preview lists the parts, every unassigned statement and
  any possible export loss before anything opens.
- New and imported projects export shapes to their own file
  (**Export ▸ Shapes · SHACL**, `shapes_export` in the project); older projects
  keep them in the ontology file. **Export ▸ Combined · one file** writes the
  ontology, its shapes and the active dataset to one Turtle file.
- Top bar: **Open**, **Save** and **Export** menus; an app icon pack.

### Local server API

- New: `POST /api/instance-data`, `/api/reason`, `/api/validate-rules`,
  `/api/combined`; `/api/ttl?part=ontology|shapes`. `/api/import` returns the
  parts of a mixed file (`counts`, `instances`, `unassigned`, `loss`).
- New dependency owlrl 7.6 for reasoning.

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

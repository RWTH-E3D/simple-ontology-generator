# Changelog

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

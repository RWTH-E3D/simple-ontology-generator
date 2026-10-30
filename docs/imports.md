# Local imports: catalog and imported terms

`importsOnto` lists ontology IRIs and declares `owl:imports`. Namespace bindings
for terms belong in `metadata.prefixes` as `prefix=namespaceIRI`; they do not
create imports. The imported ontology itself is resolved through an **import map** from ontology IRI
to a local file. The same map is used for two things:

1. the generator writes a `catalog-v001.xml` next to the generated ontology, so
   Protégé and other OWL tools resolve the import from the local file;
2. the GUI server loads the imported ontologies, so the editor knows their terms
   (autocomplete, type checks, labels, typo detection).

The map never goes into the ontology or the JSON project: local paths differ per
machine.

For several projects open in the Canvas, **Export bundle** produces a ZIP with
all open ontologies and a `catalog-v001.xml` using relative paths. Extract it
before opening a Turtle file in Protégé. See [Working with several projects](multi-project.md).

## Import map sources

Both `scripts/simple-ontology-generator.py` and `scripts/gui-server.py` accept:

- `--import-map KEY=PATH` (repeatable). `KEY` is an import IRI, or the prefix of a
  legacy `prefix=IRI` entry in `importsOnto`. `PATH` is relative to the current directory.
- `--catalog FILE` (repeatable): an existing OASIS XML catalog. Every
  `<uri name="IRI" uri="PATH"/>` (also inside `<group>`) is a mapping; `PATH` is
  a `file:` URL or a percent-encoded path relative to the catalog file's
  directory (or the `xml:base` that applies to it). Entries that do not point to
  a local file, such as `http:` URLs, are ignored with a warning. Protégé
  "Folder Repository" groups (a `<group>` without `<uri>` children) are not
  resolved; they produce one warning.

The generator additionally reads an existing `catalog-v001.xml` in the output
directory. When several sources map the same IRI, the precedence is
`--import-map` > `--catalog` > the existing catalog in the output directory.

## Generator: writing the catalog

When the output is an RDF file (not `.json`) and the ontology has `owl:imports`,
the generator writes or updates `catalog-v001.xml` in the output directory,
unless `--no-catalog` is given:

```xml
<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<catalog prefer="public" xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">
    <uri id="simple-ontology-generator" name="https://example.org/onto/core/" uri="core.ttl"/>
</catalog>
```

- Paths are relative to the catalog file, with `/` separators and
  percent-encoding (`my%20lib/core.ttl`). When an `xml:base` applies to the
  entry (on `<catalog>`, or on the `<group>` of an updated entry), the path is
  relative to that base instead; when that base is not a local directory, the
  entry gets an absolute `file:` URL.
- An existing catalog is merged, never replaced: every existing element (including
  Protégé's groups and entries for other IRIs) is kept as it is. A missing
  `<uri>` for a mapped import is added. An existing `<uri>` for the same IRI that
  points elsewhere is updated only when the mapping came from `--import-map`
  (with a warning); otherwise it is kept.
- The catalog is written atomically, after the ontology itself was written, and
  does not need `--force`. Nothing is written when there is nothing to add or change.
- Warnings (CLI: `warning: ...` on stderr):
  - `imports <IRI>: no import map entry; tools will try to download it`;
  - `imports <IRI>: mapped file <PATH> does not exist` (the entry is still
    written, so the catalog works once the file is created);
  - `imports <IRI>: <PATH> declares owl:Ontology <OTHER>, not <IRI>` (accepted
    when `<IRI>` is the file's ontology IRI or its `owl:versionIRI`).

## Server: imported terms for the editor

`python scripts/gui-server.py --import-map core=path/to/core.ttl` (or `--catalog`).
The server reads only files named by its own import map — never a path sent by
the client.

`POST /api/imports` (header `X-Ontology-Canvas: 1`) with the JSON project as body:

```json
{
  "imports": [
    {
      "iri": "https://example.org/onto/core/",
      "prefix": "core",
      "status": "loaded",
      "source": "path/to/core.ttl",
      "via": null,
      "message": "",
      "terms": [
        { "id": "core:Space", "kind": "class", "label": "space", "parents": ["core:SpatialEntity"] },
        { "id": "core:hasSubspace", "kind": "op", "label": "has subspace", "parents": [] }
      ]
    }
  ]
}
```

- One entry per `owl:imports` of the project, plus (with `via` = the importing
  ontology's IRI) the imports of loaded files, transitively, at most 5 levels
  deep, each IRI once.
- `status`: `loaded`, `unmapped` (no import map entry), `error` (missing file,
  parse error, ...; `message` says why).
- `status` `loaded` with a non-empty `message`: the file was loaded but does not
  declare the import IRI (same check and text as the generator's warning).
- `kind`: `class`, `op`, `dp`, `ap` for `owl:Class`, `owl:ObjectProperty`,
  `owl:DatatypeProperty`, `owl:AnnotationProperty` declared in that file;
  `datatype` for `rdfs:Datatype`, `individual` for `owl:NamedIndividual`, and
  `other` for any other IRI with an `rdf:type` (e.g. an individual typed only
  by its class). The ontology IRI itself is not listed.
  `label`: `rdfs:label` in `en`, else untagged, else any language, else "".
  `parents`: named `rdfs:subClassOf` / `rdfs:subPropertyOf` targets.
- `id`s and `parents` are CURIEs over the **project's** prefixes (`metadata.prefixes`
  and built-ins; legacy prefix declarations also work) when one matches, else
  absolute IRIs — so they compare directly with the ids the user types.
- Parsed files are cached by path and modification time.
- A project body that is not a JSON object → 400. Imports are reported per entry;
  one failing import does not fail the request.

## Editor

When the page is served by the server, the editor requests `/api/imports` after
opening a project and whenever `importsOnto` or `prefixes` change. The
result is kept in memory only (never saved):

- autocomplete lists include imported terms of the matching kind;
- external nodes show the imported term's label and "imported from <prefix>";
- live checks know imported terms' kinds (a class used as a property, an
  imported datatype used as a class, etc.); imported individuals and other
  terms only count as defined;
- a reference inside the namespace of a **loaded or open** import that is not one of its
  terms gets a warning, e.g. `core:Spcae is not defined in the imported ontology
  core (path/to/core.ttl)`;
- the Ontology panel shows each import's status (loaded with N terms, plus the
  warning when the file declares another ontology / not mapped, with the
  `--import-map` hint / error);
- when the imports change, the previous terms are dropped at once, and only the
  answer to the latest request is used.

Projects can stay open in separate editor tabs. If an import names another open
project, the editor uses that project's current terms, including unsaved edits,
and marks it "open in editor" in the Ontology panel. The server still loads any
other imports through its import map. Each project's unsaved draft is kept
separately in the browser, including across a page reload.

Opened as a file (no server), imports that are open in another tab still
supply their terms; for the others the Ontology panel says that they need the
server.

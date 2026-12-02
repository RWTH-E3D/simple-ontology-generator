---
name: simple-ontology-generator
description: Generate and validate an OWL ontology (TBox) and its SHACL shapes from a JSON project or a filled Excel workbook (classes, object/data/annotation properties, restrictions, annotations, node shapes and property shapes), convert a workbook to a JSON project, or import an existing ontology or SHACL shapes file (TTL, OWL/RDF, N-Triples, JSON-LD) into a JSON project. Use when a user supplies an ontology project or spreadsheet and wants Turtle/RDF output, wants SHACL shapes written from a table, wants to start a new ontology from a template, or wants an ontology turned into an editable project.
---

# Simple ontology generator

`scripts/generate.py` is the simple-ontology-generator repository's generator
with an inline dependency header, so no project checkout is needed. It and the
files under `assets/` and `references/` are copied from the repository by its
`scripts/build-skill.py`.

## What it does

The input and output file types decide the action:

| Input | Output | Result |
|---|---|---|
| `.xlsx` / `.json` | `.ttl` (or another rdflib format via `--format`) | generate the ontology, with its SHACL shapes if the project has any |
| `.xlsx` | `.json` | convert a workbook into a JSON project (shape sheets included) |
| `.ttl`, `.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld` | `.json` | import an ontology and its SHACL shapes into a JSON project |

## Workflow

1. Locate the input. For a workbook or JSON project that fails, read
   [references/project-format.md](references/project-format.md) (sheets, columns
   and every rule the generator checks) and explain the specific correction. Do
   not invent missing ontology terms.
2. Run, passing **both** paths (both are required):

   ```bash
   uv run <skill-dir>/scripts/generate.py <input> <output>
   ```

   `<skill-dir>` is the directory containing this `SKILL.md`. Unless the user
   asked for another path or format, put the output next to the input with the
   input's name and the extension the action needs: `.ttl` to generate an
   ontology, `.json` to convert a workbook or import an RDF file (RDF input only
   accepts a `.json` output). The script refuses to overwrite an existing file; add
   `--force` only when the user wants it replaced. If `uv` needs to download
   dependencies or write outside the sandbox, use the normal approval mechanism.
   With `pandas`, `openpyxl`, `rdflib` and (for `--validate-data`) `pyshacl`
   installed, `python <skill-dir>/scripts/generate.py ...` works too.
3. Report the output path (and, for an ontology, the triple count printed as
   `Wrote <path> (N triples)`), and the messages on stderr:
   - `error`s name the sheet and row (e.g. `classes row 12: Unknown prefix 'qudt'`);
     nothing is written.
   - `warning: ...` lines are OWL 2 DL issues, unknown columns, imports without a
     local file, or (when importing) statements that could not be imported. The
     output is still written; summarize them for the user.
   - `info: ...` lines are notes, not problems (see below).

The output is serialized and parsed back before it is written atomically, so a
failed run never leaves a broken file.

## SHACL shapes

A JSON project **or a workbook** may also hold SHACL shapes in two optional
sheets, `node_shapes` and `property_shapes` (columns and checks: "SHACL shapes"
in [references/project-format.md](references/project-format.md)). They are
written as `sh:NodeShape` / `sh:PropertyShape` into the same Turtle output,
and converting the workbook to JSON or importing an RDF file keeps them.

- One `node_shapes` row per node shape: `id` and its targets, e.g.
  `targetClass` = `ex:Room`. Its `property` column lists shared property
  shapes by id (`;`-separated in a cell).
- One `property_shapes` row per constraint on one property (`path`, required
  in every row; a workbook's sheet needs the column). A row without an `id` is
  inline: its `shape` column names the node shape it belongs to. A row with an
  `id` is shared: node shapes list it in their `property` column.
- Values in `targetNode`, `in`, `hasValue` and the four range columns are
  `"quoted text"`, `"text"@en`, `"2020-01-01"^^xsd:date`, numbers,
  `true`/`false`, CURIEs or `<IRI>`s. Text must be quoted; in a cell, `;`
  separates values outside quotes (`"a; b"; "c"` is two values).
- Language-tagged texts go in columns such as `name_en`, `description_de` or
  `message_en`; the message replaces a validator's generic result text.

Errors and warnings name the sheet and row like the other sheets (e.g.
`property_shapes row 3: path: 'ex:Room' is a class, not a property`).

### Validate instance data against the shapes

When the user has instance data (an ABox file) and asks whether it fits the
shapes, add `--validate-data` to the generate command:

```bash
uv run <skill-dir>/scripts/generate.py <project.xlsx|.json> <output.ttl> --validate-data <data.ttl>
```

- The input must be the JSON project or workbook with the shapes; the output
  is written as usual (use an output the user wants, or `--force` to replace
  one they agreed to replace).
- The data file may be `.ttl`, `.nt`, `.n3`, `.jsonld`, `.rdf`, `.owl` or
  `.xml`. Nothing is downloaded: `owl:imports` are not followed.
- By default the ontology is added to the data graph, so a target class also
  reaches instances of its sub-classes. Pass `--data-only` only when the user
  wants the file checked on its own.
- Exit status `0`: the data conforms. `3`: it does not; stdout lists each result
  as `severity: focus node path = value: message (constraint; sheet row N)`.
  `1`: an error on stderr (bad data file, no shapes in the project); nothing is
  written.

Report the verdict and the counts, then group the results by shape row and
explain what each shape expects. Fix the data or the shapes only as the user
asks: a result can mean wrong data or a shape that is too strict.

## Domain, range and restrictions

`rdfs:domain`/`rdfs:range` are global: every use of the property, on any
subject, is affected, and several values are an intersection unless
`domain_mode`/`range_mode` is `union`. The generator flags two common
mistakes; explain them rather than silencing them:

- domain/range on a property outside the default term namespace (e.g.
  `schema:author`) changes that vocabulary's meaning for everyone; one `info:`
  line lists every such property. It may be intended, so ask. To say what
  values one class allows, use a `restrictions` row instead; several values in
  `value`, `onClass` or `onDataRange` become an `owl:unionOf` filler ("a
  Publication's author is a Person or an Organization").
- several domain/range values without a mode default to intersection; ask
  whether the user meant "any of" (`union`).

Do not substitute `schema:domainIncludes`/`rangeIncludes`; they are not OWL.

## Imports

`importsOnto` adds `owl:imports`; `metadata.prefixes` binds term namespaces.
When the imported ontologies are local files, pass `--import-map IRI=PATH`
(repeatable) or `--catalog FILE`;
the generator then writes or merges `catalog-v001.xml` next to the output so
Protégé resolves them locally. `--no-catalog` skips that. Details:
[references/imports.md](references/imports.md) (its "Server" and "Editor"
sections concern the repo's GUI and do not apply here).

## New ontologies

JSON is the primary format; prefer it unless the user wants a spreadsheet.
`assets/` holds two templates, each as a JSON project and as the same project in
a workbook:

- `template.json` / `template.xlsx`: empty. The JSON has every metadata key and
  an empty list per sheet; the workbook has every sheet and column, no rows.
  Copy one next to where the user wants it, fill it with the user's terms
  (each JSON row uses the keys shown in `example.json`), then generate as above.
- `example.json` / `example.xlsx`: a small building ontology that uses every
  sheet and column and builds without warnings, including a node shape for
  `ex:Room` with one shared and two inline property shapes. Read it to see how
  a value is written (lists, unions, restrictions, annotations, shapes); do not
  copy its terms into the user's ontology.

Keys and columns follow
[references/project-format.md](references/project-format.md); empty values,
unused columns and blank rows may be left out. The templates are only a starting
point; any valid workbook or project works.

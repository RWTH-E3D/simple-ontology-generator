---
name: simple-ontology-generator
description: Generate and validate an OWL ontology (TBox) from a JSON project or a filled Excel workbook (classes, object/data/annotation properties, restrictions, annotations), convert a workbook to a JSON project, or import an existing ontology (TTL, OWL/RDF, N-Triples, JSON-LD) into a JSON project. Use when a user supplies an ontology project or spreadsheet and wants Turtle/RDF output, wants to start a new ontology from a template, or wants an ontology turned into an editable project.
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
| `.xlsx` / `.json` | `.ttl` (or another rdflib format via `--format`) | generate the ontology |
| `.xlsx` | `.json` | convert a workbook into a JSON project |
| `.ttl`, `.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld` | `.json` | import an ontology into a JSON project |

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
   With `pandas`, `openpyxl` and `rdflib` installed, `python <skill-dir>/scripts/generate.py ...`
   works too.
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
  sheet and column and builds without warnings. Read it to see how a value is
  written (lists, unions, restrictions, annotations); do not copy its terms into
  the user's ontology.

Keys and columns follow
[references/project-format.md](references/project-format.md); empty values,
unused columns and blank rows may be left out. The templates are only a starting
point; any valid workbook or project works.

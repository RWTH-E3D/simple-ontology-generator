# Help and technical guide

This guide covers the Canvas workflow and the command-line tools. For every
field in a project, see the [JSON and workbook format](json-format.md).

## Requirements and start-up

Use Python 3.12, [uv](https://docs.astral.sh/uv/), and a modern browser. From
the repository root:

```bash
uv run python scripts/gui-server.py
```

Open <http://127.0.0.1:8765>. The local server binds to `127.0.0.1` on port
`8765`; pass `--port` to choose another port. A project with no external
imports needs no import map. To resolve a local import while editing, start the
server with a mapping from the imported ontology IRI to its file:

```bash
uv run python scripts/gui-server.py --import-map core=path/to/core.ttl
```

This example mapping serves the terms of the ontology bound to the `core`
prefix, from a local file. The
server reads mapped files on your machine; a project's JSON stores ontology
IRIs, not local paths. See [Local imports](imports.md) for maps and catalogs.

The HTML page can be opened directly from `gui/index.html` to edit JSON and
work with imports already open in another Canvas tab. Turtle export, RDF-file
import, and mapped imports need the local server.

## A first ontology in the Canvas

1. Click the ontology title in the header. Enter an absolute **Ontology IRI**
   and a **Default term prefix**. Set a title, description, and language tags
   if you need them. The default term prefix uses the Ontology IRI plus `#`
   unless the IRI already ends in `#`, `/`, or `:`, or an explicit binding
   overrides it.
2. Double-click an empty area to add a class. Select it to edit its ID, labels,
   definitions, superclass, and other fields in the inspector. Use the tools
   near the lower left to add a class or object property and to arrange the
   graph. Drag a class's blue handle onto another class to connect them.
3. Use the left sidebar to find classes, object properties, data properties,
   annotation properties, and datatypes. Select an item to edit it. The
   legend can show or hide edge types; the zoom controls fit the graph to the
   canvas.
4. Open **Problems** in the status bar to review invalid references and
   modeling warnings. Correct errors before exporting.
5. Click **Save JSON** to keep the editable project. Click **Export TTL** to
   download the current ontology. Saving JSON also preserves canvas layout;
   the layout does not affect the OWL axioms.

**Open JSON** accepts a saved JSON project and supported RDF files (`.ttl`,
`.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld`). An RDF file opens as a new
editable JSON project; the source file is not changed. Review any `not
imported` notes after conversion, because some source triples may not fit the
editable project format.

### Check instance data with SHACL shapes

SHACL shapes describe what instance data must look like, for example "every
room has exactly one identifier such as RM-101". The ontology says what the
terms mean; the shapes check a data file that uses them.

1. Click **Shapes** in the header. The Shapes view replaces the canvas until
   you click **Canvas**; the sidebar lists node shapes and shared property
   shapes first.
2. Click **+ Node shape**, or **+ Node shape** in a class's inspector to start
   with that class as the target. A node shape picks its focus nodes: the
   instances of classes, specific nodes, or the subjects or objects of a
   property.
3. In a node shape's card, click **+ Property constraint**. Each constraint
   checks the values of one property: how many (min/max count), their
   datatype, class or node kind, a range (greater than, at most, …), a
   pattern and length, allowed values (`sh:in`) or a required value. Severity
   and a message in one or more languages are optional.
4. To use the same constraint in several node shapes, select it and click
   **Make shareable…**, which gives it an id. In another node shape, click
   **Reuse a shared shape…**.
5. Click **Validate data…**, choose or drop an instance data file (`.ttl`,
   `.nt`, `.n3`, `.jsonld`, `.rdf`, `.owl` or `.xml`), and click **Validate**.
   Keep **Add this ontology to the data** checked (the default) when the data
   uses sub-classes: the ontology's sub-class axioms then let a target class
   reach instances of its sub-classes. Clear it to check the file alone.
6. The report under the shapes says whether the data conforms and lists each
   result with its severity, focus node, path, value and message. Click a
   result to select the shape it came from. The report says when the shapes
   have changed since the run; click **Validate again**.

![The Shapes view with the example's ex:RoomShape and its node shape inspector](images/shacl-shapes-view.png)

*Steps 1–2: the Shapes view and a node shape's inspector.*

![The inspector of the ex:area property constraint: path, counts, datatype and range](images/shacl-property-constraint.png)

*Step 3: a property constraint's inspector.*

![A maxCount of "x" reported as an error in the Problems panel and the status bar](images/shacl-live-check.png)

*Live checks: an invalid value is reported in the status bar and the Problems panel before validation or export.*

![The class inspector of ex:Window with its SHACL shapes section and the + Node shape button](images/shacl-class-shapes.png)

*A class's inspector lists the shapes that target it; **+ Node shape** starts one for the class.*

![The Validate data with SHACL dialog with a chosen data file and the option to add the ontology](images/shacl-validate-dialog.png)

*Step 5: the validation dialog.*

![A validation report with 3 violations and 1 warning; the selected result shows its property constraint in the inspector](images/shacl-validation-report.png)

*Step 6: the report under the shapes. The selected result's constraint is open in the inspector, with the result counts per constraint in the table.*

The screenshots use `data/example.json` and the sample data file
[`tests/fixtures/shacl-rooms.ttl`](../tests/fixtures/shacl-rooms.ttl).

Validation runs on the local server with pySHACL (the command line can do the
same: see "Validate instance data from the command line"). The data file is sent only
to that server and is not saved in the project. The shapes are saved in the
JSON project and exported with the ontology by **Export TTL**. For the
columns, the supported SHACL subset and the checks, see
[JSON and workbook format](json-format.md#shacl-shapes-node_shapes-property_shapes).

### Work with several ontologies

Use **New** or **Open JSON** to create another tab. In one project's **Imports**
field, enter the other project's Ontology IRI. The Canvas uses the open
project's current terms for autocomplete and reference checks, including
unsaved changes. **Export TTL** still exports one ontology at a time.

**Export bundle** downloads all non-empty open projects as one ZIP. It includes
one Turtle file per project and a `catalog-v001.xml` beside them. The catalog
maps each bundled ontology IRI and version IRI to its Turtle file by relative
path. Extract the entire ZIP and open a Turtle file from the extracted folder
in Protégé. Imports between bundled files then resolve locally. An import of
an ontology outside the bundle is reported as a warning and needs a separate
resolution. Duplicate ontology or version IRIs, or an invalid project, block
the export. For tabs and draft recovery, see [Multiple projects](multi-project.md).

## Command-line generator

The generator takes an input and an output path:

```bash
uv run python scripts/simple-ontology-generator.py INPUT OUTPUT [options]
```

| Input | Output | Action |
|---|---|---|
| `.xlsx` or `.json` | RDF file | Generate OWL. Turtle is the default; `--format` selects another rdflib format. |
| `.xlsx` | `.json` | Convert a workbook into a JSON project. |
| `.ttl`, `.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld` | `.json` | Import an RDF ontology into an editable project. |

Examples:

```bash
uv run python scripts/simple-ontology-generator.py data/example.xlsx /tmp/example.json
uv run python scripts/simple-ontology-generator.py /tmp/example.json /tmp/example.ttl
uv run python scripts/simple-ontology-generator.py /tmp/example.ttl /tmp/imported.json
```

`--force` replaces an existing output. `--import-map KEY=PATH` maps an imported
ontology IRI to a local file and can be repeated. `--catalog FILE` reads an
existing XML catalog; `--no-catalog` skips catalog output. Use `--help` for
the full option list. The generator checks serialized RDF before writing it.
Errors name the sheet and row; OWL 2 DL warnings do not stop valid RDF from
being written. RDF import reports unsupported statements as `not imported`
notes. JSON-LD import requires inline contexts. See [Local imports](imports.md)
for catalog behavior and [Project format](json-format.md) for validation rules.

### Validate instance data from the command line

`--validate-data FILE` checks an instance data file (`.ttl`, `.nt`, `.n3`,
`.jsonld`, `.rdf`, `.owl` or `.xml`) against the input project's SHACL shapes,
the same check as **Validate data…** in the Canvas. The input must be a JSON
project or a workbook; the output is written first, as without the option:

```bash
uv run python scripts/simple-ontology-generator.py data/example.xlsx /tmp/example.ttl --validate-data tests/fixtures/shacl-rooms.ttl
```

```text
Wrote /tmp/example.ttl (146 triples)
Validated tests/fixtures/shacl-rooms.ttl (7 triples, ontology added): does not conform — 3 violations, 1 warning, 0 info
  violation: ex:room-12 ex:identifier: Give exactly one identifier such as RM-101. (MinCount; property_shapes row 2)
  violation: ex:room-14 ex:area = "-3.0"^^xsd:decimal: The area is one positive decimal number. (MinExclusive; property_shapes row 3)
  ...
```

Each result names its focus node, path, value, message, constraint and the
shape's row (the Excel row number for a workbook, the 1-based list position for
JSON). The exit status is `0` when the data conforms, `3` when it does not (any
result, also a warning, breaks conformance), and `1` for an error, in which case
nothing is written. The data file is parsed before the output is written.
By default the ontology is added to the data graph, so a target class also
reaches instances of its sub-classes; `--data-only` checks the file alone.
Up to 200 results are listed.

JSON is the primary project format: the Canvas saves it, and new features are
added there first. An Excel workbook is an alternative for people who prefer to
fill in a spreadsheet; it maps one-to-one onto the JSON format, and converting it
to JSON loses nothing. `data/` holds the starting points, each as JSON and as a
workbook:

- [`template.json`](../data/template.json) / [`template.xlsx`](../data/template.xlsx):
  empty; the workbook has every sheet and column, the JSON every metadata key
  and an empty list per sheet.
- [`example.json`](../data/example.json) / [`example.xlsx`](../data/example.xlsx):
  a small building ontology that uses every sheet and column.

The workbooks are generated from the JSON files (the empty workbook takes its
columns from the example); after editing one, run
`uv run python scripts/build-template.py`.

### Inspect a Turtle file

`scripts/tbox-parser.py` loads an RDF file with rdflib and prints it, which helps
when checking what a generated ontology contains:

```bash
uv run python scripts/tbox-parser.py /tmp/example.ttl --quiet           # re-serialized Turtle
uv run python scripts/tbox-parser.py /tmp/example.ttl --triples         # one triple per line
uv run python scripts/tbox-parser.py /tmp/example.ttl --json-out        # triples as JSON next to the file
```

`--in-format` and `--out-format` select other rdflib formats; `--help` lists
every option.

## Install the agent skill

The [bundled skill](../skills/simple-ontology-generator/SKILL.md) contains the
generator, the empty and example templates, and format references. Copy the whole directory,
including its `SKILL.md`, `scripts`, `assets`, and `references`. If your agent
scans `$HOME/.agents/skills`, run this from the repository root:

```bash
mkdir -p "$HOME/.agents/skills"
cp -R skills/simple-ontology-generator "$HOME/.agents/skills/"
```

The skill directory must contain `SKILL.md` directly, along with its support
files. Ask your agent to use `simple-ontology-generator` explicitly if it does
not select the skill automatically. Skill discovery locations and reload
behavior vary by agent; use the destination in that agent's documentation if
it differs from the example. See the
[Agent Skills specification](https://agentskills.io/specification) for the
portable skill format.

After updating the generator, template, or shared format documentation in
this repository, rebuild and check the skill copy before committing:

```bash
uv run python scripts/build-skill.py
uv run python scripts/build-skill.py --check
```

## Local server API

Every `POST /api/*` request requires the `X-Ontology-Canvas: 1` header. The
server is intended for local use.

| Endpoint | Request | Result |
|---|---|---|
| `POST /api/ttl` | JSON project | Turtle and warnings in `X-Ontology-Warnings` |
| `POST /api/validate` | JSON project | Validation result and warnings |
| `POST /api/import?format=ttl` | RDF text | Editable JSON project and import notes |
| `POST /api/imports` | JSON project | Status and terms of mapped imports |
| `POST /api/bundle` | A `projects` list of named JSON projects | ZIP of Turtle files and a relative-path catalog |
| `POST /api/validate-shacl` | `{"project": …, "data": "<RDF text>", "format": "ttl", "includeOntology": true}` | `conforms`, `counts` by severity, and `results` (severity, focus node, path, value, message, constraint, and the shape's sheet and row) |

The request and bundle limits are defined in
[`scripts/gui-server.py`](../scripts/gui-server.py). For import resolution and
catalog details, see [Local imports](imports.md).

## Tests and troubleshooting

Run the Python suite with `uv run pytest`. Browser tests also need Node.js,
Playwright, and Chromium:

```bash
cd tests/e2e
npm ci
npx playwright install chromium
```

The browser tests skip when those tools are absent locally. CI runs them in a
Playwright image. If **Export TTL** or **Export bundle** says it needs a server,
open the Canvas at `http://127.0.0.1:8765` after starting
`scripts/gui-server.py`, rather than opening `gui/index.html` as a file. If an
import says it is unmapped, start the server with `--import-map` or `--catalog`
for that ontology IRI. If **Validate data…** reports that pySHACL is not
installed, run `uv sync` and restart the server. If an imported TTL works in the Canvas but not in
Protégé, check that the `owl:imports` IRI exactly matches the catalog entry,
and keep the catalog next to the extracted Turtle files.

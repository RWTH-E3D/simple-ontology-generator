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
5. Click **Save** (the disk icon, Ctrl+S) to keep your changes in this
   browser: the project, its canvas layout and its instance datasets. Save
   never writes a file. Every file comes from **Export**:
   **Export ▸ Project · JSON** writes the editable project (Ctrl+Shift+S or
   Shift-click to choose a new file), **Export ▸ Ontology · TBox** downloads
   the ontology as Turtle and **Export ▸ Shapes · SHACL** its shapes. The
   layout does not affect the OWL axioms.

   The browser keeps every open project until you close its tab, also
   between saves, so a reload or a closed page loses nothing and does not
   ask. Two marks tell the states apart. A filled dot on the tab and
   "Unsaved changes" in the status bar: changed since the last Save. A
   hollow dot and "changed since <file>" or "not exported to a file":
   saved in the browser, but in no file yet. Closing a tab removes its
   project from the browser, so it asks first while the project or a
   dataset is not exported. If the browser refuses to store the project
   (storage full or disabled), the status bar says so and leaving the page
   asks again.

   In Chrome and Edge, **Export ▸ Project · JSON** writes the file you
   choose, and cancelling the dialog changes nothing. Other browsers export
   by downloading, and the page cannot tell whether the browser's dialog was
   cancelled: the status says "download not confirmed" and closing the tab
   asks first. Turtle and instance data exports are downloads and are
   treated the same.

**Open ▸ Open project…** (the folder icon, Ctrl+O) accepts a saved JSON project and supported RDF files (`.ttl`,
`.owl`, `.rdf`, `.xml`, `.nt`, `.n3`, `.jsonld`). An RDF file opens as a new
editable JSON project; the source file is not changed. Review any `not
imported` notes after conversion, because some source triples may not fit the
editable project format.

### Define a class with Manchester syntax

Select a class and enter an expression in **Equivalent class definition**. For
example, declare `ex:Person` and the object property `ex:hasChild`, then give
`ex:Parent` the definition `ex:Person and (ex:hasChild some ex:Person)`. The
condition determines exactly who belongs to the class. The **Restrictions**
rows below it give subclass conditions.

![Editing a Manchester definition with an alternative and a qualified minimum cardinality](images/manchester-expression.png)

Separate multiple definitions with a semicolon (`;`). Each definition is
independently sufficient for membership in the class.

The **Problems** panel identifies malformed expressions and missing or
incorrectly typed names. After exporting the ontology to Turtle, open that
file as a project to edit the definition again. See the supported syntax and
the corresponding JSON and Excel field in the [project format guide](json-format.md#equivalentclassexpression-classes).

### Browse instance data

**Open ▸ Open instance data…** reads a Turtle file of individuals (an ABox) and binds
it to the open project. It needs no ontology header, TBox or SHACL shapes, so a
dataset can also be opened alone in an empty tab. The file is checked on the
local server; a file that does not parse shows the error and leaves the
current data unchanged. Open more files to bind several datasets to the same
project.

Instances carry a round light-blue **I** mark and classes a square **C** mark, on the
canvas, on the class names in ABox cards and in the legend, so ABox and TBox nodes are told
apart in either view.

Dropping a `.ttl` file onto the **ABox** view binds it as instance data, like
**Open ▸ Open instance data**; in the other views a dropped file opens as a
project.

The **ABox** view shows one dataset at a time. The chip above the graph
and the dot in the **Datasets** list name the active dataset; click another
dataset to switch. Each dataset keeps its own focus, selection and view **×** on a dataset's row unbinds it from the project, with its undo steps;
it asks first when the dataset has changes that are not exported or not
confirmed as saved.

- The graph is laid out in layers like the TBox canvas. The focus instance
  sits in the middle row; what it links to is drawn a row above (as a
  superclass sits above its subclasses), what links to it a row below. Object
  links are labelled arrows, and three or more links with the same predicate
  into one card, or out of one card, share a single label such as
  `ex:locatedIn ×7`. Literal
  values sit inside the cards, under the classes the instance has
  (`rdf:type`). IRIs the dataset only refers to are drawn with a dashed border.
- Click a card to select it and see all its statements and incoming links in
  the inspector. Double-click it, or use **Set as focus**, to centre the graph
  on it. **2 hops** also shows the neighbours' neighbours.
- A node with more than eight neighbours folds the rest into **+N more**;
  click it to show the next eight.
- **All** in the depth menu draws the whole dataset without folding, with
  unconnected parts side by side. It is offered up to 500 nodes; larger
  datasets keep the neighbourhood view.
- Search the **Instances** list by name, IRI or type. Long lists page by 100.
- Drag the background to pan, Ctrl + wheel to zoom, **Fit** to show the whole
  neighbourhood again. Drag a card to move it; moved cards keep their place
  until the focus, depth or expansion changes, and **Re-layout** puts them
  back.
- Double-click empty space to create an instance there: fill in its IRI and
  class in the inspector. The new card stays where you made it and the focus
  does not change, until the layout changes or **Re-layout**.
- Hover a card and drag its blue dot onto another card to link them. A menu
  offers the object properties of the TBox whose domain and range fit the two
  instances' classes (marked **TBox**, super-classes included), then the
  predicates this data already uses between instances of those classes
  (**used**), and a field for any other property. Drop the dot on empty space
  to create the linked instance there; its class is taken from the chosen
  property's range. Each link is one undo step.

Instance data is not required to match the project's TBox, so it is checked
rather than refused. The classes (`rdf:type` objects) and predicates the
data uses are compared with the terms the TBox and its open imports define;
terms of RDF, RDFS, OWL, XSD, SKOS, DC terms and SHACL need no definition.
Undefined terms are listed as warnings in **Problems**, counted in the chip
under the graph, marked **not in TBox** in the inspector, and listed with
their uses when no instance is selected. A file that uses none of the
project's terms asks before it is bound. SHACL shapes remain the place for
rules about the data's content.

Cards and the instance list name each instance's classes; the
`owl:NamedIndividual` declaration is left off them (the inspector lists every
`rdf:type`). A class the project's TBox defines is marked **C** on a card and
opens in the TBox when clicked.

When the project defines an instance's class, its name on the card and **View class**
open that class on the canvas. The class inspector counts the class's
instances in each bound dataset and links to them; following a link, or
switching back to **ABox**, restores the graph's selection and view.

### Infer individual types and links

Choose a dataset in **ABox** and click **Run reasoning**. The local server
applies OWL 2 RL rules to the current ontology and the dataset's applied
statements. For example, if `Parent` is equivalent to `Guardian`, an individual
asserted to be a `Guardian` appears as a `Parent` on an orange line in its card
and under **Inferred types** in the inspector. A property chain such as
`hasChild o hasChild` can infer a `hasGrandchild` link. Inferred links appear
as dashed orange arrows in the neighbourhood and as navigable references under
**Inferred links**. The **Statements** editor and exports keep the asserted data.

![The family canvas shows inferred Parent types and links between ZhangSan and both grandchildren](images/family-inference.png)

Run again after editing the ontology, applying dataset edits, or switching
datasets. Each of these changes clears the results. The run uses the active
ontology and dataset only. It leaves imports unresolved and omits generic
types such as `owl:Thing` from the display. The reasoning request allows up to
10 MB for the ontology project and a separate 20 MB for the Turtle snapshot.

### Edit instance data

The inspector of a selected instance lists its statements as fields. Change a
value, its type (`decimal`, `string`, `date`, …, or **language** with a tag
such as `en` or `de-CH`), a class or a linked IRI; **×** marks a statement for removal; **+ Type**, **+ Value**
and **+ Link** add one. Write IRIs as `prefix:name` with the dataset's or the
project's prefixes, or in full as `<https://…>`.

Changes are drafts until you click **Apply N**: the fields turn amber, the
card on the graph shows the draft values, and the chip under the graph counts
what is not applied yet. A value that does not fit its type, such as
`24 m²` as a decimal, is red with a suggested fix, and while any field is red
nothing of the batch is applied. Amber notes, such as a predicate the data
does not use yet, do not block. **Discard** drops the drafts of the instance.

**+** next to **Instances** creates an instance from an IRI and a class. In a new row of **+ Value**, the predicate list starts
with the data properties whose domain fits the instance's classes, and
choosing one sets the value's type from the property's range (or from the
type the data uses most for it) until you pick a type yourself. **Also declare as owl:NamedIndividual** adds that type too, as OWL
editors such as Protégé write it; RDF and SHACL do not need it. It is ticked
when most named instances of the dataset already declare it.
To add instances to a TBox that has no instance data yet, use
**+** beside **Datasets**, **New instance data** in the empty ABox view,
or **+ New instance** in a class's inspector, which also fills in the class.
This binds an empty dataset named after the project (`building-abox.ttl`)
that uses the project's prefixes; its export declares only the prefixes it uses.
**Delete instance** removes every statement about it and every link to it.

Each applied field, created instance and deleted instance is one step of the
project's history. **Undo** and **Redo** (Ctrl+Z, Ctrl+Shift+Z, also in the
ABox view) walk the project's last 20 steps, TBox and ABox edits in the order
they were made, across all of its datasets; the button tooltip names the next
step. Undo and redo of instance data are checked first (see
[Undo checks the change too](#undo-checks-the-change-too)). Older steps stay applied but can no longer be undone. Every project tab
has its own history. Undo keeps unapplied drafts of fields it does not touch.

Datasets are not part of the JSON project. The browser keeps them with their
project (in IndexedDB), edits, unapplied drafts, selection and layout
included, so a reload or a crash brings them back and returns to the ABox
view; the undo history is not kept. Closing the project tab forgets them.
An edit writes only the part of the dataset it changed, so large datasets stay
quick to edit. When the browser refuses a write (storage full, or not
available) a message says so and the status bar shows **Not kept**: export
the data to a file before leaving the page. Export them to keep them anywhere
else. A dataset changed since its last export carries a dot in the
**Datasets** list and on its project tab. Closing the project tab asks
first, also when drafts are not applied yet; undoing back to the file clears the mark. **Export ▸ Instance data · ABox** downloads the active dataset:
its original file unchanged while it is not edited; after an edit, Turtle
written from its statements, where untouched literals keep their exact
spelling, datatype and language and blank nodes keep their links. Comments
and the file's layout are not kept then.

#### Change log and provenance

Every dataset keeps a log of what happened to it since it was opened or
created: each applied action, undo and redo with the statements it changed,
and each export with the SHA-256 of the exported bytes. Unlike the 20-step
undo history, the log is complete, and it is kept in the browser with the
dataset, so a reload keeps it. Closing the dataset or its project tab forgets
it.

**Export ▸ Provenance · PROV-O** downloads `<name>.prov.ttl`, a
[PROV-O](https://www.w3.org/TR/prov-o/) description of the dataset's exported
versions. The dataset file itself never holds provenance; its bytes are the
same with or without this file.

- Each version is a `prov:Entity` named by the SHA-256 of its bytes as an
  [RFC 6920](https://www.rfc-editor.org/rfc/rfc6920) `ni:` URI, so anyone can
  check that a file is the version described. The opened file is the first
  version; a dataset started with **New instance data** has none.
- Each exported version `prov:wasDerivedFrom` the version before it and
  `prov:wasGeneratedBy` a `prov:Activity`: the edits between the two exports,
  with their first and last time and a count of actions, undos and redos.
- The software is the `prov:SoftwareAgent` (Simple Ontology Generator and its
  version). No person is recorded.
- Exporting the same bytes again adds no version. Edits made after the last
  export are not described: export the instance data first, and the export
  message says how many actions are left out.

Which statements each action changed is logged but not written to the
provenance file yet.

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
5. Click **Validate data…**, choose the data to check and click **Validate**.
   When datasets are bound to the project, **Data to check** lists them and
   the active one is chosen: it is checked with the project's shapes and its
   bound rule files, and its report also marks the instances in the ABox view.
   With several datasets, **All bound datasets** checks each one; the Shapes
   view shows the first that does not conform. Choose **A data file**, or
   bind no dataset, to choose or drop a file (`.ttl`, `.nt`, `.n3`,
   `.jsonld`, `.rdf`, `.owl` or `.xml`) instead; a file is checked with the
   project's own shapes only.
   Keep **Add this ontology to the data** checked (the default) when the data
   uses sub-classes: the ontology's sub-class axioms then let a target class
   reach instances of its sub-classes. Clear it to check the data alone.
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
JSON project and exported by **Export ▸ Shapes · SHACL**, or with the ontology (see
[Separate and combined exports](#separate-and-combined-exports)). For the
columns, the supported SHACL subset and the checks, see
[JSON and workbook format](json-format.md#shacl-shapes-node_shapes-property_shapes).

### Rule files maintained elsewhere

A project can bind SHACL files that another team keeps, with **Open ▸ Bind SHACL
rules…** or **+ Rule file…** under **Rule files** in the Shapes view. A rule file
runs as written: it is never edited, rebuilt or exported here, and it needs no
`owl:Ontology` header. The project JSON records only its name, format and SHA-256
(`bound_rules`); the text is kept with the project in this browser. A project
opened from its JSON file elsewhere lists the rule file as *not in this browser*:
click **Bind file…** to choose it again. A different file than the one recorded is
bound with a notice that results may change.

In the ABox view, **Validate** checks the dataset shown against the project's
shapes and every bound rule file. Each runs on its own while a spinner shows the
step and the time so far. The report opens under the graph and belongs to that
dataset:

- It names the rule file of each result and the blank node it found (`_:b3`, not
  just "a blank node"). Click a result to open its instance.
- Instances with results carry a count in the list and on their card; **N with
  results** above the list shows only those. The inspector lists the selected
  instance's results under **Validation**.
- After an edit to the data, the shapes or the rule files, the report says it is
  out of date and the marks are hidden until you validate again.
- If a rule file is not available, or cannot be read or run, the report says
  **Incomplete check** rather than "conforms". Every result is listed.
- Closing the report leaves a **Report** button in the graph toolbar.

#### Apply checks the change

With shapes or bound rule files, **Apply** in the instance editor first checks
the dataset as it would be after the change, against the dataset as it is now
(the state after the last Apply). A spinner shows the check under the editor.

- A **new violation**, or a result that becomes a violation, blocks Apply. The
  panel lists what the change would break; change the draft or discard it.
- A check that is **incomplete** (a rule file not available or not runnable, or
  the server not reachable) also blocks Apply.
- **New warnings or info** are listed and applied only with **Apply anyway**.
- Violations and warnings that were there **before** the change are shown once
  per dataset and then accepted, since this change did not cause them.
- A change that adds nothing is applied at once; the toast says how many
  results it fixed. The checked version becomes the dataset's report.

Editing the draft after a check drops its outcome: Apply checks again. Without
shapes or rule files there is nothing to check and Apply is immediate. Creating,
linking and deleting instances on the canvas are not checked; validate the
dataset to see their effect.

#### Undo checks the change too

**Undo** and **Redo** of an instance-data step are checked the same way before
anything changes. First, each statement the step takes back (or puts back) must
still be as the step left it. Then, with shapes or rule files, the rules run
on the result: a new violation or an incomplete check blocks the step, and new
warnings need confirming. An ontology step is undone at once.

A blocked step changes neither the data nor the history. The **Undo history**
opens instead (also from the clock button next to Redo). It lists the last
steps, newest first, each with its number and time, and says why the step is
blocked: the rule it would break, or the later step that changed its statement.
Only the step you tried is selected. Select other instance-data steps to undo
with it, adjacent or not, then click **Check**: their combined change is
checked like a single step. **Undo N actions** applies only that selection;
the steps in between stay applied. Changing the selection needs a new check.
Ontology steps are project snapshots and are undone in order only.

For example: create Room101, rename a window, then add Room101's required
location. Undoing the location alone would leave a room without one, so it is
blocked. Select the creation as well: both are undone and the rename stays.
Redo is checked the same way, with the **Redo history**.

#### Ontology changes and bound datasets

An ontology edit, and its undo or redo, is never blocked, but the Canvas says
what it means for the project's datasets:

- **Rules changed.** A dataset's results depend on the shapes, the bound rule
  files, and the ontology's axioms and namespaces (the ontology is added to
  the data). When one of these changes, a dataset report from before is out of
  date: a toast names what changed, and so does the report, with **Validate
  again**. Labels, definitions and other annotations change no result, so they
  leave the report current. Undoing the change makes the report current again.
- **Terms no longer defined.** When a class or property the data uses is no
  longer defined in the TBox (deleted, renamed or changed in kind), a toast
  names it with its number of uses, and **Problems** lists it. The data keeps
  the term: instance data may use terms the TBox does not define.

**Check ontology** in the Shapes view runs the same rules on the ontology itself:
its classes and properties are the data. Its report stays in the Shapes view,
apart from any dataset's report.

### Open a file that mixes ontology, shapes and instance data

**Open ▸ Open project…** also opens a Turtle or other RDF file that holds an
ontology together with SHACL shapes and instance data, as in
[`tests/fixtures/mixed-building.ttl`](../tests/fixtures/mixed-building.ttl). The
file needs one `owl:Ontology` header; a file without one opens with **Open
instance data** or **Bind SHACL rules**. Each statement goes to one part:

| Part | Holds | Opens as |
|---|---|---|
| Ontology · TBox | The classes, properties, restrictions and annotations the project can hold | A new project tab |
| Shapes · SHACL | The shapes the Shapes view can hold | The project's shapes, editable |
| Instance data · ABox | Statements about individuals: their types, values and links, with the blank nodes only they use | A dataset of the project, `<name>.instances.ttl` |
| Unassigned | Everything else, for example `owl:hasKey`, `owl:AllDifferent`, or a shape the Shapes view cannot hold | Nothing: not imported |

A subject typed with an RDF, RDFS, OWL or SHACL class (other than
`owl:NamedIndividual`) is schema, so its statements are never instance data.

When the file has instance data or unassigned statements, a preview lists the
parts and their statement counts before anything opens. It names every
unassigned statement and every statement the project holds but writes back
differently, and warns of this possible export loss. Clear **Instance data ·
ABox** to open only the project. After the import, the status bar keeps the
unassigned statements as import notes. Instance literals keep their exact
spelling (`007`, `"1"^^xsd:boolean`, `20.00`), datatype and language. An
ontology file without instance data opens at once, as before.

### Separate and combined exports

A new project, and one imported from RDF, exports each part to its own file:

| Export item | File | Holds |
|---|---|---|
| **Ontology · TBox** | `<name>.ttl` | The ontology |
| **Shapes · SHACL** | `<name>.shapes.ttl` | The project's shapes, without an ontology header |
| **Instance data · ABox** | the dataset's name | The active dataset |
| **Combined · one file** | `<name>.combined.ttl` | The ontology, its shapes and the active dataset |

Choose **Combined · one file** for a tool that expects a single mixed file;
opening that file again previews the same three parts. A project made before
separate exports keeps its shapes in the ontology file: the item then reads
**Ontology · TBox + shapes**. **Shapes in a file of their own**, at the end of
the Export menu, switches a project between the two and is saved with it
(`shapes_export` in the [JSON format](json-format.md#shapes_export-where-shapes-are-exported)).

### Work with several ontologies

Use **+** in the tab bar or **Open ▸ Open project…** to create another tab. In one project's **Imports**
field, enter the other project's Ontology IRI. The Canvas uses the open
project's current terms for autocomplete and reference checks, including
unsaved changes. **Export ▸ Ontology · TBox** still exports one ontology at a time.

**Export ▸ Bundle** downloads all non-empty open projects as one ZIP. It includes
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
| `POST /api/ttl?part=all` | JSON project | Turtle and warnings in `X-Ontology-Warnings`; `part=ontology` leaves the shapes out, `part=shapes` writes only them |
| `POST /api/combined` | JSON project, then a dataset's Turtle bytes; `X-Ontology-Project-Bytes` gives the project's length | One Turtle file with the ontology, its shapes and the dataset |
| `POST /api/validate` | JSON project | Validation result and warnings |
| `POST /api/import?format=ttl` | RDF text | Editable JSON `project`, `warnings`, statement `counts` per part (`ontology`, `shapes`, `instances`, `unassigned`, `loss`), the `instances` as Turtle, and the first 500 `unassigned` and `loss` statements |
| `POST /api/imports` | JSON project | Status and terms of mapped imports |
| `POST /api/bundle` | A `projects` list of named JSON projects | ZIP of Turtle files and a relative-path catalog |
| `POST /api/instance-data` | Turtle text | `triples`, `subjects` (each with its `statements` as predicate and value pairs; literals in N3 form, blank nodes as `_:bN`) and the file's declared `prefixes` |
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
Playwright image. If an **Export** item says it needs a server,
open the Canvas at `http://127.0.0.1:8765` after starting
`scripts/gui-server.py`, rather than opening `gui/index.html` as a file. If an
import says it is unmapped, start the server with `--import-map` or `--catalog`
for that ontology IRI. If **Validate data…** reports that pySHACL is not
installed, run `uv sync` and restart the server. If an imported TTL works in the Canvas but not in
Protégé, check that the `owl:imports` IRI exactly matches the catalog entry,
and keep the catalog next to the extracted Turtle files.

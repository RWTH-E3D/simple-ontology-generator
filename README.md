# Simple Ontology Generator

Simple Ontology Generator: a visual editor (Simple Ontology Canvas) and an
agent skill for building OWL ontologies.

- [Simple Ontology Canvas](#simple-ontology-canvas): draw classes and
  relationships in the browser and export Turtle.
- [Agent skill](#agent-skill): let an AI agent generate an ontology from a JSON
  project or an Excel workbook, or import an existing one.

Both use the same project format: JSON, or an Excel workbook with the same
structure for people who prefer spreadsheets.

## Simple Ontology Canvas

Simple Ontology Canvas is a visual editor for OWL ontologies. Draw classes and
relationships, edit their axioms and annotations, and export standards-based
Turtle. Projects are exported as JSON for later editing.

![The Canvas showing fictional demo classes, relationships, and the class inspector](docs/images/canvas-overview.png)

*Canvas overview: browse terms, follow class and property links, and edit the selected class.*

### Try the Canvas

Install [uv](https://docs.astral.sh/uv/) and run this from the repository root:

```bash
uv run python scripts/gui-server.py
```

Open <http://127.0.0.1:8765> in a browser. The project requires Python 3.12;
`uv` uses the version declared in `pyproject.toml` and installs the Python
dependencies. **Open ▸ Open project…** can load a JSON project or a supported RDF ontology.

### Work visually

- **Explore and arrange terms.** Search the left sidebar, select a class or
  property, drag nodes on the canvas, and use the zoom and layout controls.
- **Build the ontology.** Double-click the canvas to add a class. Use the canvas
  tools and class handles to create classes and relationships. Select a term or
  relation to edit its labels, definitions, properties, restrictions, and
  annotations in the right inspector.
- **Edit ontology metadata.** Click the ontology title to set the ontology IRI,
  version, default term prefix, title, description, namespace bindings, and
  imports. The default term prefix can use a namespace derived from the
  ontology IRI; add an explicit binding when the term namespace differs.
- **Check as you work.** The status bar and Problems panel report invalid
  references and modeling issues before export.
- **Browse and edit instance data.** The ABox view opens Turtle files of
  individuals beside the ontology, draws each instance's neighbourhood, and
  edits types, values and links as drafts that apply together. Undo covers the
  project's last 20 steps, TBox and ABox alike.
- **Check instance data with SHACL.** The Shapes view edits node shapes and
  their property constraints (counts, datatypes, classes, ranges, patterns,
  allowed values) and validates an instance data file against them, with a
  report that links each result to its shape.
- **Keep related ontologies together.** Open several projects in tabs. When one
  imports another open project, the Canvas can use its current terms, including
  unsaved edits.

The Ontology inspector focuses on identifiers, language-tagged text, namespace
bindings, imports, and version information:

![Close-up of the Ontology inspector with fictional example.org metadata](docs/images/ontology-settings.png)

The Shapes view lists each node shape with its property constraints and
validates an instance data file against them:

![The Shapes view with the example's ex:RoomShape, its three property constraints and the node shape inspector](docs/images/shacl-shapes-view.png)

*Shapes view: one card per node shape, shared property shapes below, the selected shape in the inspector.*

### Save and share

**Save** (Ctrl+S) keeps your changes in the browser, including canvas
positions and instance data; nothing is lost on reload. Every file comes from
**Export**: **Project · JSON** writes the editable project, **Ontology · TBox**
downloads the active ontology as Turtle. With several non-empty projects
open, **Export ▸ Bundle** downloads one ZIP with their Turtle files and a
`catalog-v001.xml` that maps imports between those files to local relative
paths. Extract the ZIP before opening a Turtle file in Protégé.

The Canvas also has a command-line generator for JSON projects and Excel
workbooks. See the [Help guide](docs/help.md) for the complete workflow, CLI
commands, import mappings, and troubleshooting.

## Agent skill

The [simple-ontology-generator skill](skills/simple-ontology-generator/SKILL.md)
lets an AI agent turn a JSON project (or an Excel workbook) into OWL, or import
an existing RDF ontology as editable JSON. It runs on its own, without the
Canvas server, and bundles:

- the generator script;
- an empty template and an example project, each as JSON and as a workbook;
- the project format and import references.

### Install the skill

Copy the skill directory into the skills directory configured for your agent.
For agents that use `$HOME/.agents/skills`, run this from the repository root:

```bash
mkdir -p "$HOME/.agents/skills"
cp -R skills/simple-ontology-generator "$HOME/.agents/skills/"
```

If your agent uses a different path, replace that destination with its
configured skills directory. Ask the agent to use the
`simple-ontology-generator` skill on a file; reload its skills if the new one
does not appear. See the
[installation guide](docs/help.md#install-the-agent-skill) and the
[Agent Skills specification](https://agentskills.io/specification).

## More information

- [Help and technical guide](docs/help.md): setup, Canvas workflow, CLI, API,
  testing, and troubleshooting.
- [Project format](docs/json-format.md): JSON and Excel fields, ontology
  metadata, restrictions, and annotations.
- [Local imports](docs/imports.md): import maps and XML catalogs.
- [Multiple projects](docs/multi-project.md): tabs, drafts, open imports, and
  bundle export.
- [Changelog](CHANGELOG.md): release notes.

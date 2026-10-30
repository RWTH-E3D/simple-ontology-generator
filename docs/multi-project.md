# Working with several projects

The editor can keep several JSON projects open in tabs. Use **+** to create a
project or open a file. **Open JSON** also accepts supported RDF files and
imports each one into a new JSON project. An empty, unchanged tab is reused;
otherwise the file opens in another tab. Close a tab with **×**. The editor asks
before closing one with unsaved changes.

Use Alt+PageDown and Alt+PageUp to switch tabs. Each tab keeps its own selection,
canvas view, undo history and import results. A dot beside its name means it has
unsaved changes.

## Draft recovery

The browser saves unsaved changes as a separate local draft for each project.
Reloading a page restores its drafts. After a browser tab closes or crashes, a
later editor session can recover its orphaned drafts. Saving or closing a
project removes its draft. Saved files must be opened again by the user; the
editor cannot reopen them automatically from browser storage. Browser storage
may be unavailable, so use **Save JSON** for work you need to keep.

## Open projects as imports

When a project's `metadata.importsOnto` includes the ontology IRI of another
open project, the editor uses the open project's current terms, including
unsaved edits. The Ontology panel marks that import **open in editor**. Switching
back after changing an imported project updates autocomplete and reference
checks. The editor resolves imports of that open project through the local
server when mappings are configured.

The open-project behavior also works when `gui/index.html` is opened directly.
Other imports need the local server and its import map; see
[Local imports](imports.md). Each project's import and prefix settings stay in
its own JSON file.

## Export a local ontology series

With at least two non-empty projects open, choose **Export bundle** while using
the local server. The ZIP contains one Turtle file per open project and a
`catalog-v001.xml` in the same directory. It uses each tab's current contents,
including unsaved edits. Extract the entire ZIP, then open a Turtle file from
the extracted directory in Protégé. The catalog maps the ontology IRIs and
version IRIs of the included files to relative paths, so imports between those
files resolve without network access. Keep the catalog beside the Turtle files
when moving the series.

The bundle preserves `owl:imports`; it does not copy imported axioms into the
importing file. Imports of ontologies outside the open projects are reported as
warnings and need their own resolution. Projects with the same ontology or
version IRI, or with generation errors, prevent the bundle export. **Export
TTL** still exports only the active project.

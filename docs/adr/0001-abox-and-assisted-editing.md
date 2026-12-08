# Deliver standalone ABox editing before MCP-assisted editing

Accepted · 2026-12-06

SOG will support instance RDF as an independently loadable, editable and exportable dataset. Deliver the manual ABox workflow before MCP so model-driven changes can reuse the same editing, validation and history behavior as the canvas. A modeler can begin with a Turtle dataset alone and attach an ontology and rules later.

## Resource boundaries

A project exposes distinct TBox, ABox and Shapes views. Users can navigate between a class and its instances while retaining the context of each view. Ontology axioms describe domain semantics; SHACL rules check a selected graph for a specific use. The same ontology can serve projects with different delivery rules. Keep independent datasets and rule bindings, default to separate exports for new projects and retain explicit combined export for exchange with mixed-file consumers. Execute external read-only rules from the original shapes graph. Independent data and shape loading must accept RDF without an ontology header.

## Editing boundary

The browser owns the user's live drafts, including unsaved edits across tabs. MCP submits ordered, previewable operations to a paired editor session. The user confirms a candidate only after applicable checks finish. Commit the whole batch against the reviewed revisions so dependent changes succeed or fail together. Retain one history entry per recognizable action so unrelated changes in the same instruction can be undone independently.

A single inverse edit can violate a constraint even when the original batch was valid. Preserve the current state, explain the violation and let the user preview an explicit selection of history entries, including nonadjacent entries. Validate that selection before applying it. This requires operation-level history and conflict checks because restoring an old project snapshot could also erase intervening work.

## Progressive repair and retention

Compare SHACL violations at the current revision with those in the proposed graph. A new or worsened violation blocks the batch. Remaining baseline violations can be acknowledged so a user can repair an existing dataset in stages. An unavailable mandatory check still blocks application.

Keep a bounded history of 20 editing actions per project tab, shared across manual and model edits. Store operation deltas from the first ABox release. Dropping an old entry limits undo depth while preserving the applied data. Keep recoverable drafts in browser IndexedDB, committing related project changes together. Browser IndexedDB is the initial working store for ABox datasets. Revisit a backend-managed on-disk database if representative workloads demonstrate a storage bottleneck. Model-assisted editing requires an open, paired editor page.

## Consequences

The manual editor provides the first end-to-end acceptance boundary. Model providers share its operation contract. The current design target is the bottom-floating frosted panel from review board 7b. Each instruction uses the live workspace and retains its draft and pending edits when hidden. The editor keeps applied operations available for undo independently of the command display. See the [feature specification](../specs/abox-and-assisted-editing.md) for delivery order and acceptance scenarios.

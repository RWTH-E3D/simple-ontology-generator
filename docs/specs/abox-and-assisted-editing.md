# ABox editing and MCP-assisted ontology editing

## Problem Statement

A modeler with only a building instance dataset cannot open it as an editable graph in SOG. The project importer expects a named ontology, and the Shapes view accepts instance data for validation. A modeler working across several open projects also needs a way to ask for changes to the current drafts, inspect their effects and undo individual edits.

## Solution

Deliver standalone instance import, visualization and manual editing first. Add validation and guarded history, then expose the same editing operations through MCP. Keep ontology structure (TBox), instance assertions (ABox) and constraints (Shapes) in distinct views of a project. A model proposes changes to the user's live workspace. The user sees the effects as each action arrives and confirms the validated batch in the editor.

## User Stories

1. As a modeler, I want to open an instance Turtle file without an ontology declaration, TBox or shapes so I can work with data as received.
2. As a modeler, I want to bind several datasets to an open ontology and choose the active dataset so I can keep different buildings separate.
3. As a modeler, I want to search instances and expand their local neighborhoods so I can navigate a large graph.
4. As a modeler, I want to jump from an instance to its class and from a class to its instances while keeping each view's selection and viewport so I can compare assertions with definitions.
5. As an editor, I want to create and delete individuals and change types, literal values and object links so I can maintain the ABox by hand.
6. As an editor, I want to export and reopen an edited dataset with its other triples, language tags and datatypes intact so I can exchange RDF reliably.
7. As a rule owner, I want to bind a standalone shapes graph without an ontology header so my team can reuse its original rules.
8. As a modeler, I want to edit project-owned shapes and see which rules are externally managed so I can distinguish data repairs from rule changes.
9. As a reviewer, I want to select rules that check the ontology graph and rules that check a bound instance dataset so each result identifies what was actually checked.
10. As an editor, I want to choose a configured model endpoint and key, Codex plan access or an official Claude Code session so I can use my chosen account.
11. As an editor, I want a hideable conversation integrated with the canvas so I can recover screen space without losing my draft or pending proposal.
12. As an editor, I want the model to inspect current unsaved projects, switch tabs and change existing GUI-editable ontology content or bound instance data so one instruction can span related projects.
13. As a reviewer, I want an incremental preview grouped by project and dataset so I can see exactly which facts, axioms or constraints would change.
14. As a reviewer, I want blocking errors and warnings linked to the affected item so I can correct a proposal or explicitly accept a warning.
15. As an editor, I want to confirm a cross-project change once so all affected projects advance together.
16. As an editor, I want a separate history entry for each recognizable edit so changing ten instances allows ten independent undo steps.
17. As an editor, I want to preview a selection of nonadjacent history entries when a single undo is invalid so I can preserve intervening work.
18. As an editor, I want to choose when to save, export separately by default and explicitly choose a combined export so I control how files are exchanged.

## Implementation Decisions

- **Delivery order.** Review frontend designs before production frontend work. Deliver ABox import, local graph navigation, inspector, manual editing and RDF round-trip before MCP development. Build validation, revision handling and guarded undo on the shared operations. Then integrate MCP, chat transports and provider-specific interfaces.
- **Design ownership.** Claude Code receives the Claude Design brief. The review covers independent import, empty dataset, selection, editing, unbound rules, validation failure, proposal and blocked undo. Use review board 7b as the current design target: a command panel floating at the bottom of the canvas with a 78% opaque frosted surface and 18px backdrop blur. Support collapse and hide/reopen while preserving the active draft and proposal. Review legibility over a populated graph and access to selected nodes and inspector controls. Use SOG typography, controls and status styles.
- **Command scope.** Show the current instruction, any clarification it needs, its proposed edits, validation and outcome. While a preview is pending, new input revises that preview by default. Provide an explicit discard-and-start-new action. Revising a proposed area from 24 to 26 leaves a single pending change from the original 20 to 26 and creates one history entry only upon application. When a new independent command begins, take its context from the live workspace. Keep prior conversations out of the panel and of the context SOG supplies for the new command. Applied operations remain available through editor undo/redo.
- **Resources.** A browser session owns its open drafts. Address projects, datasets, rule sets and revisions explicitly. A workspace can start from an ABox alone. Keep unresolved IRIs visible. Bind datasets and rules per project for reuse during the session. A tab switch preserves the conversation, independent view positions and per-project history.
- **File boundaries.** Load ABox and external shapes as RDF without the ontology-project header check. Keep external rules read-only and use their original RDF for execution. Mixed Turtle import supports representable content and reports unsupported content and possible export loss. New projects default to separate ontology, shapes and instance exports. Keep combined export available explicitly. Applying edits marks resources dirty and saving remains explicit.
- **Operations.** Cover ontology metadata, namespaces and imports, classes, datatypes, properties, relationships, restrictions, axioms, annotations and project-owned SHACL within current GUI capabilities. Support ABox type, literal and relationship edits. Preserve unaffected RDF, including blank-node structures. Record target, previous value, forward and inverse change for each user-visible action.
- **Session and MCP.** Pair tools to one browser session. Allow listing, selecting and reading projects, entities, datasets and rules, submitting ordered proposals and reading diagnostics. Use the active target by default and ask when a requested name or dataset is ambiguous. Reads and explicitly requested tab switches can take effect immediately. Formal writes require user confirmation in SOG.
- **Validation and confirmation.** Resolve cross-project references against a consistent candidate containing all operations. Run structural and reference checks plus each applicable mandatory validation on affected projects and open dependents. Identify data graph, shapes graph, focus, path and severity. Missing required input or checker failure blocks application. No configured SHACL allows ordinary ABox editing. Compare the complete baseline and candidate SHACL results for the reviewed revision, matching graph, shape, focus, path, constraint and value with stable blank-node identities. Block any new or worsened violation even if the total falls. Show remaining baseline violations and warnings for explicit confirmation. Paginate details while retaining full counts. Apply this policy to edits, undo and redo. Mandatory checks must complete and structural errors must be resolved. Report changes to editable rules explicitly.
- **Concurrency.** Preview complete actions as they arrive. Recheck revisions at confirmation. Rebuild stale previews from current drafts and require fresh confirmation. Confirmed batches apply atomically across tabs, with idempotent retry. Cancellation or disconnect before confirmation leaves drafts intact.
- **History.** Undo/redo in the current tab checks affected dependents and inverse-operation preconditions. Normally undo one action. If invalid, keep data and history intact and identify the constraint or later edit. Let the user select nonadjacent entries in a history preview, validate their combined inverse and apply only the explicit selection. Never automatically expand it. Keep the latest 20 applied editing actions per project tab across manual and model edits, including its bound datasets. Use forward and inverse deltas from phase one. Undo/redo moves existing entries. Drafting, viewing and revising a proposal consume no slots. Evicting the oldest entry preserves its applied data. Show the limit, including before confirming a batch that exceeds it.
- **Providers.** Offer endpoint, protocol, model and API-key configuration in the local backend. Keep credentials outside project files, exports and chat history. Codex plan access uses a supported user authorization flow. Claude subscription access uses the original user-authenticated Claude Code client with SOG MCP. Prototype the embedded terminal for login, Chinese input, resize and reconnect. Make billing mode explicit and require user choice before switching to a paid API key.

### Delivery and review requirements

1. **Phase one, RDF and drafts.** Store ABox triples independently. Preserve the lexical form, datatype and language of every untouched literal and the identity relationships of blank nodes. For mixed Turtle, identify supported TBox, Shapes and ABox content and list any unassigned triples before a potentially lossy export. Keep content revisions separate from selection, viewport and display settings. Use browser IndexedDB for the working ABox and recoverable drafts. Index instance and neighborhood lookups, page large neighborhoods and write only affected records and indexes on edit. Surface write failures. Preserve discoverability of existing browser drafts during migration.
2. **Phase two, editor integration.** Pair a deterministic MCP client with a browser session, stream proposals and persist the reviewed batch, affected drafts and batch ID in one IndexedDB transaction. Bind the local service to loopback, validate Host and Origin and authenticate paired clients before adding credentials. Then validate each provider independently. Keep a revision-keyed validation graph for the session, preview edits promptly and perform final full checks with progress and cancellation. Refresh requires re-pairing, rebuilding and revalidating the proposal against current drafts.
3. **Design review.** Keep the expanded 7b panel within 40% of canvas height and 260 px, with internal scrolling. Pan to keep the changed node visible at the user's zoom. Show the complete old and new values in both preview and inspector. Provide keyboard access to full identifiers, an opaque surface option and focus-aware Escape behavior. Keep the existing canvas controls reachable. Show stale, disconnected and incomplete-check states. Open history selection directly from a blocked undo. Mark superseded alternatives on the review board.

## Testing Decisions

Use the editor and local service as the primary acceptance boundary. Extend the existing browser multi-project and Shapes workflows, RDF import/export fixtures and service validation tests. Use a deterministic MCP client for repeatable proposals and errors. Verify user-visible results and RDF graph equivalence, allowing equivalent Turtle serialization and blank-node identifiers.

| Scenario | Observable result |
|---|---|
| Open an ABox alone, edit an area and export | Reload shows the new area and all unaffected triples. No TBox or SHACL was needed. |
| Bind headerless shapes, then submit violating data | The original rule runs, identifies the focus and path, and blocks application. A missing mandatory file reports an incomplete check. |
| Repair one of three existing SHACL violations | Two are shown as remaining. Explicit confirmation applies the repair. A new violation blocks the batch even when two others were fixed. A missing mandatory checker still blocks it. |
| Apply 21 distinct area edits in one project | The latest 20 are individually undoable. After undoing all 20 the first edit remains in the data. Another project's history is unaffected. |
| Export untouched typed literals and blank nodes | Reopening preserves the lexical forms of integer 007, boolean 1 and decimal 20.00, their RDF datatypes, language tags and blank-node relationships. |
| Recover drafts after a failed cross-tab write | Both projects recover at the same batch boundary, and a storage failure is visible. |
| Review 7b with Chinese text and the real canvas toolbar | The selected node, full changed value, apply action and canvas controls remain legible and reachable at the original zoom. |
| Validate ontology and instance targets independently | Each report identifies the correct target graph. Warnings are displayed before the user decides. |
| Propose coordinated edits across two tabs | The preview includes both live drafts. A failure changes neither. A successful confirmation updates both exactly once. |
| Manually edit after preview, cancel, disconnect or retry | Stale proposals require review, unconfirmed edits stay unapplied and retry does not duplicate changes. |
| Create Room101, rename Window, add Room101's mandatory location | Undoing location alone is blocked. Manually selecting creation and location removes Room101 and preserves the Window rename. |
| Hide chat, navigate to the corresponding class, reopen chat | Selection context, conversation draft and pending proposal survive. Canvas space is reclaimed while chat is hidden. |
| Finish one command and start another | The new command sees the updated workspace. The panel shows only the current command; the previous edits remain individually undoable. |
| Profile an 80,000-triple baseline and a representative large dataset when available | Measure import to first usable view, indexed instance lookup, edit to visible preview and draft recovery. Time full SHACL validation separately. Consider backend disk storage only if measurements identify a storage bottleneck. |
| Cross-provider smoke test | Each supported mode can read a draft, preview an edit, receive a validation error and show an applied correction in SOG. |

## Out of Scope

This specification covers local SOG sessions. Hosted multi-user collaboration, automatic disk saves, arbitrary file operations via model instructions and a general-purpose OWL reasoner are outside this release.

## Further Notes

The first acceptance milestone is standalone ABox editing with no model or validator attached. The embedded Claude terminal integration still requires a working provider prototype. See [ADR 0001](../adr/0001-abox-and-assisted-editing.md) for the architectural rationale.

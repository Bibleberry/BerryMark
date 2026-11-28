# BerryMark Studio Build 04 — Architecture and API Integration

## Design constraints

Build 04 extends the Build 03 document engine and local application with richer transient text editing, keyboard and structural authoring productivity, engine-owned safe block duplication, long-document navigation, responsive workspace behavior, and practical accessibility improvements. It retains graphical CB1–CB9 authoring, atomic operation groups, exact applied-session history, additive diagnostic targets, read-only compilation preflight, and Build 02 save/recovery protections. It does not introduce another browser manuscript parser/serializer, production frontend framework, database, or runtime dependency.

The implementation is vanilla HTML, CSS, and JavaScript in Chromium, served by a small Node.js HTTP server. The existing CLI, parser, compiler, import planners, and administrative draft tooling remain independent. `@playwright/test` is pinned to `1.65.1` as a **development-only** dependency; no production dependency was added.

## Responsibility map

| Path | Responsibility |
| --- | --- |
| `src/studio/document-engine.js` | Sole authority for manuscript structure, semantic identity, mutations, validation, source serialization, review-state transitions, rich-header repair, and exact checkpoint restoration |
| `src/studio/rich-text.js` | Server-side projection of supported source into a bounded graphical model and serialization of submitted models back to source |
| `src/studio/application/document-sessions.js` | In-memory sessions, revision and target-digest checks, atomic groups, operation dispatch, undo/redo checkpoints, rich projections, compilation, and structured request errors |
| `src/studio/application/server.js` | Loopback HTTP transport, fixed browser-asset allowlist, JSON API, origin controls, request limits, and security headers |
| `src/studio/studio-cli.js` | Single-command startup, port selection, startup diagnostics, and shutdown |
| `src/studio/browser/app.js` | Presentation and draft state, selected screen, file-handle lifetime, dirty state, confirmations, diagnostic navigation, history/preflight requests, and focus restoration |
| `src/studio/browser/block-operations.js` | Pure creation specs, field normalization, and bounded atomic operation-group construction for every block/nested editor |
| `src/studio/browser/block-editor.js` | Safe graphical CB1–CB9 rendering, optional-field state, nested draft manipulation, and transient rich-editor DOM projection |
| `src/studio/browser/block-view.js` | Read-only rendering fallback for unsupported documents and complete interpreted structure |
| `src/studio/browser/files.js` | Chromium picker handles, fatal UTF-8 decoding, SHA-256, permission checks, external-change checks, writes, and read-back |
| `src/studio/browser/review-state-file.js` | Shared review-companion validation, two-file save transaction, and interrupted-save recovery |
| `src/studio/browser/api-client.js` | Same-origin JSON transport with the required application header |

The browser never computes an edited manuscript on its own. Every applied mutation is sent to the server-side engine, and the returned engine snapshot replaces the displayed snapshot. File handles, selection, dialog state, unapplied drafts, and the last saved digest are host state, not an alternative manuscript representation.

## Session, target, and mutation model

`StudioDocumentSessions` creates independent in-memory sessions. A snapshot contains the session ID, monotonically increasing revision, filename, status, editability, source digest, metadata, ordered screens, engine/review diagnostics, newline mode, per-block/nested `targets`, server rich-text `richText` projections, and `canUndo`/`canRedo` flags.

Supported manuscript operations are:

- `metadata.set`, `metadata.delete`
- `screen.add`, `screen.update`, `screen.move`, `screen.remove`
- `block.add`, `block.update`, `block.move`, `block.duplicate`, `block.remove`
- `nested.add`, `nested.update`, `nested.move`, `nested.remove`
- `richText.update`, `richText.repairHeader`

The operations endpoint also accepts `history.undo` and `history.redo` as session-history requests. It receives either `{ revision, operation, payload }` or `{ revision, operations: [{ operation, payload }, ...] }`. Groups are bounded to 1–1000 operations.

Every request carries an expected revision. Block Apply payloads additionally carry the target's `expectedTargetDigest`. Before a group starts, every supplied target precondition is checked against the original pre-transaction document. The group then runs on an isolated engine fork. Any failure leaves the session, source, review state, and revision unchanged. A successful nonempty group advances the revision once when exact serialized source changes and returns ordered `results`.

Block/nested creation discards any browser-supplied persistent `id`; only the engine allocates semantic IDs. Browser nested drafts use temporary `draftKey` values solely for local control identity.

`block.duplicate` accepts a block ID and the normal optional `expectedTargetDigest` precondition. The engine obtains the applied parsed snapshot, allocates fresh top-level and repeatable nested IDs, reuses its existing preparation/serializer/insertion machinery, and inserts the copy immediately after the unchanged original. CB2 and nested CB8 Scripture `Usage Rights Confirmed` values are omitted, and configured practice resets to `notConfigured`. The browser explicitly describes duplication as applied-only: an original unapplied draft remains on the original and is never copied. Duplication does not create editorial approval, publication metadata, or rights assertions.

## Exact history

Before each applied source-changing mutation, the session records the exact serialized manuscript and serialized review state. Undo/redo restores those checkpoints through the engine rather than reconstructing source from an AST or graphical model. The session retains at most 100 undo checkpoints, clears redo on a new mutation, and increments the revision for every history restoration. Undo/redo therefore changes source and review state exactly while remaining subject to normal revision conflict checks.

Unapplied browser drafts are deliberately outside this checkpoint history. They are captured before busy rerenders and retained across unrelated snapshots, history operations, cancelled saves, and target conflicts. A conflict requires explicit rebase or reset. The browser compares the original baseline, draft and current snapshot at the editable field level. Nested fields are matched by semantic ID, and membership and relative order are reconciled separately. Overlapping changes require a per-conflict choice before Apply. Rich-text regions reconcile as whole models. A current removal or read-only region can require copying the conflicting draft value before accepting the current value. A global draft indicator aggregates metadata and block draft state without changing either manuscript digest or saved state.

Applied-history shortcuts run only outside native inputs, textareas, contenteditable regions, and dialogs. Native local editing undo therefore remains distinct from exact applied-document undo/redo. Scroll restoration records both internal workspace and page positions, using a visible block anchor and relative offset when rerendering; per-screen positions survive navigation.

## Rich-text boundary

The server projects CB1, CB4 left/right, and CB8 bodies independently. Supported models contain paragraphs, level 2/3 headings, single-paragraph block quotations, flat ordered/unordered lists starting at 1, text segments, bold, italic, inline code, absolute HTTP(S) links, and representable breaks. Unsupported block/inline constructs and ambiguous combinations return an explicit read-only projection with a reason.

The browser's `contenteditable` region is only a transient graphical editor. It reads known DOM nodes and text into that model; it does not parse Markdown or serialize manuscript source. Paste is forced to plain text. Selection bookmarks are cloned before focus restoration, structural Enter manipulates only the transient model, and toolbar/dialog interactions restore selection or caret position before local capture. On Apply, `richText.update` sends the model to the server, which validates and serializes it. The serializer groups contiguous segments with the same link URL into one hyperlink. Before committing, the server checks both the serialized Markdown projection and the resulting manuscript projection against the submitted model. A mismatch returns `422 BM_STUDIO_RICH_TEXT_INVALID`, preserves the draft and rolls back the operation or group. Untouched rich regions keep their exact source.

`richText.repairHeader` inserts only a required missing blank line before a rich body when needed; it does not otherwise reflow the block.

### Rich-text client compatibility

The operation names, request and snapshot shapes, and rich-text model remain compatible with the original Build 03 delivery. Callers of `richText.update` should handle `BM_STUDIO_RICH_TEXT_INVALID` for models whose text, whitespace, formatting, links, or block structure cannot round-trip. In the graphical model, consecutive linked segments with the same URL represent one link. Alternate rich editors should preserve the original draft baseline until rebase completes and honor per-conflict choices before retrying Apply.

## Workspace navigation and accessibility state

The block-jump selector is generated from the authoritative selected-screen snapshot and contains position, registered type/name, and semantic ID. Choosing an entry only focuses and scrolls the existing article; it does not mutate the document or reconstruct drafts. Read-only articles are programmatically focusable as well.

At widths above 1020px, the navigator and inspector are sticky, independently scrollable grid items. At narrower widths they return to normal flow; the inspector is not sticky below the workspace. Mobile rules reflow block toolbars, nested-item controls, and rich-list item actions, bound the screen list, and retain visible focus and 44px editing targets. Native dialogs retain browser focus trapping, Escape dismissal, and invoker-focus restoration.

Validation uses a polite atomic status region. Informational/success notices remain polite status messages; errors switch to an assertive alert, and dismissing the notice restores its default semantics. These are practical accessibility measures, not a formal screen-reader or standards certification.

## Compilation preflight

`POST /api/documents/:id/compile` requires the current revision. The session serializes exact current source, validates through the engine, and calls the existing pure compiler with that source. The response binds the compilation to the session ID, revision, and source SHA-256.

Preflight does not mutate the document or session history, write files, perform network I/O, contact Sanity, or change approval/publication state. The browser invalidates the displayed preflight when the applied revision changes. A successful candidate remains subject to the compiler's established review report and does not imply schema completeness, import readiness, rights verification, editorial approval, or publication readiness.

## HTTP API

All API requests require `X-BerryMark-Studio: 1`. Mutation requests use JSON bodies and are limited to 5 MiB.

| Method and path | Result |
| --- | --- |
| `GET /api/health` | Local application/build health |
| `POST /api/documents` with `action: "new"` | Create an incomplete document |
| `POST /api/documents` with `action: "open"` | Open exact source and optional engine review state |
| `GET /api/documents/:id` | Read the current engine snapshot |
| `POST /api/documents/:id/operations` | Apply one operation, an atomic group, or exact session undo/redo at the expected revision |
| `POST /api/documents/:id/compile` | Run revision- and source-digest-bound read-only compilation preflight |
| `POST /api/documents/:id/serialize` | Obtain exact engine source, source digest, and serialized review state, with an optional revision check |

Recognized operations with invalid values produce structured 422 errors. Target/revision conflicts and read-only mutations retain explicit 409 behavior. Top-level malformed operation requests retain their established 400 behavior. Unexpected internal errors return a generic message rather than a raw stack trace.

There are no server routes for reading, writing, listing, or deleting user files; no shell execution route; no remote fetch route; no Sanity integration; and no manuscript static directory. Local files move between Chromium and the in-memory engine only through explicit JSON open/serialize calls after user picker authorization.

## Local security boundary

- The CLI binds to `127.0.0.1`; `listenStudio` rejects non-loopback hosts.
- `Host` must match the active loopback origin and port.
- API requests require the application header. Supplied `Origin` and `Sec-Fetch-Site` values must be same-origin. No CORS permission is emitted.
- Only fixed browser assets are served, including the two graphical-editor modules. Unknown paths, traversal attempts, filesystem-looking routes, and unsupported methods are rejected.
- Responses use `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Opener-Policy: same-origin`, and `Referrer-Policy: no-referrer`.
- Content Security Policy defaults to self, disallows objects, base-URL changes, framing, and cross-origin connections.
- Authored strings are inserted with DOM `textContent`/text nodes, not HTML parsing. Markdown links and script-like source are not activated outside the bounded rich editor; generated rich links are restricted to absolute HTTP(S) URLs.
- Browser saves use user-authorized Chromium handles. Permission and expected-digest checks precede ordinary overwrites.

These controls reduce accidental and cross-origin exposure; they do not make the server suitable for a public or multi-user deployment.

## Source fidelity and dirty state

Chromium reads bytes with fatal UTF-8 decoding. A UTF-8 BOM is retained rather than silently stripped. The engine preserves original line endings, final-newline state, unrelated source, and unchanged documents. Targeted edits use the concrete source index; ASTs are never used to regenerate unchanged manuscript source.

Dirty state compares the current engine `sourceSha256` with the digest of the last verified save. Unapplied block/metadata drafts have separate explicit warning state. A newly created document is dirty because it has no saved destination. An opened unchanged document is clean even if review recovery information needs later companion finalization.

Save success requires the shared two-file transaction, manuscript read-back digest equality, finalized companion recovery status, and reopening the serialized source through the engine. Only then does Studio replace the working session and clear the unsaved indicator. The manuscript and companion writes remain recoverable, not atomic as a pair.

## Additive diagnostic targeting

Parser diagnostics retain their established string `target` for compiler/import compatibility. Build 03 adds an optional structured `studioTarget` containing semantic block/nested IDs, comparison section, field, and useful source location where available. The browser uses it to select a screen and focus the relevant graphical control. Missing fields can therefore target the actual incomplete structure rather than a generic document location.

## Test architecture

- `test/studio-build-03-application.test.js` exercises real sessions across all block/nested operation families, rollback, pre-transaction target checks, conflicts, exact history, compile preflight, rich updates, and header repair.
- `test/studio-diagnostic-targets.test.js` verifies additive block, nested, section, and Scripture diagnostic targets.
- `test/studio-rich-text.test.js` verifies supported round trips, escaping, links/code, unsupported read-only behavior, malformed models, and empty content.
- `test/studio-block-operations.test.js` verifies all creation specs, nested add/update/remove/reorder operation shapes, rich/footer repair behavior, and literal plain-text fields.
- `test-browser/studio-authoring.spec.js` drives actual Chromium through all-block construction/population/formatting/saving, sustained rich-text interaction, indexed insertion, safe duplication, keyboard navigation, scroll/focus/draft preservation, history/preflight safety, conflict/rebase/atomic rejection, diagnostic/move/remove behavior, long-document jump/sticky panels, mobile overflow/control layout, live-region semantics, native dialogs, and an integrated multi-screen compile/save/reopen/continue workflow.
- Existing application and real-filesystem tests retain API security, exact-byte, review-state, and interrupted-save coverage; `test-browser/studio.spec.js` retains the accepted Build 02 workflows.
- `playwright.config.js` starts Studio on an isolated test port and permits an environment-selected Chromium binary through `BERRYMARK_CHROMIUM_PATH`.

## Build 04 boundary

Build 04 is not a general WYSIWYG Markdown editor. Rich-text support is intentionally bounded and unsupported source remains read-only. Publishing/editorial fields remain read-only. There is no CMS synchronization, publication control, approval-certification workflow, account system, cloud storage, translation selection, Bible lookup, AI authoring, manuscript generation, collaboration, hosting, or Build 05 implementation. Validation and compilation never imply approval or publication readiness. Native target-platform qualification and actual author evaluation remain separate responsibilities.

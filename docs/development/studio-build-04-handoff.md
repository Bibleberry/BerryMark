# BerryMark Studio Build 04 — Implementation and Successor Handoff

**Current accepted position (November 30, 2026):** [PR #28](https://github.com/Bibleberry/BerryMark/pull/28) merged November 28 at [`1a463cbdd370f4325fce813a7cf431933c332650`](https://github.com/Bibleberry/BerryMark/commit/1a463cbdd370f4325fce813a7cf431933c332650), with final reviewed candidate `200277f94bc823fb701bc2455a9d9303713bedf0` and successful [post-merge CI](https://github.com/Bibleberry/BerryMark/actions/runs/46195123037). Final corrected-candidate local verification recorded 280/280 Node and 27/27 Chromium tests passing; the earlier integrated and original delivery results below are distinct historical runs. [Owner-directed development suspension](https://github.com/Bibleberry/BerryMark/pull/28#issuecomment-7259434434) remains in force; Build 05 is not authorized. Use current accepted main when a successor assignment is authorized, not the original bundle or old PR branch.

## Repository position

- Repository: `https://github.com/Bibleberry/BerryMark`
- Local branch: `feature/studio-authoring-experience`
- Original Build 03 prerequisite: `710ca5133e0db06b47acd0dd32a17afaf71d5141`
- Rich-text checkpoint: `03d1769db883b7e18904d6a04393ad64895c1d5c`
- Structural-authoring checkpoint: `b204e0dc70daf4e598b38422062b775303419e03`
- Workspace-usability checkpoint: `bd905bbeff16c3a48172cc2f23f39e5311d1b17b`
- Original Build 04 delivered HEAD and cumulative bundle head: `3f6df12fec4656aaa903580d0eb01f801d725d18`.
- Accepted Build 03 baseline on main: `f66f325d54ebf9e9656c3c6b8943c7b7fb95fd89` ([PR #27](https://github.com/Bibleberry/BerryMark/pull/27), [passing post-merge CI](https://github.com/Bibleberry/BerryMark/actions/runs/46190483471)).
- Accepted Build 02 merge and first parent of that baseline: `255cc53c08e38f77564792db9cce9e537d20f0a9`.
- Accepted Build 03 corrective commit and second parent of that baseline: `984d807deb875e8dc8816db23dbfce48663d6352`. Its parent is the original Build 03 prerequisite above.
- Tested integration checkpoint: `3b983e359fe143d7675c6668c8f6331d79a44c85`. Its first parent is the original Build 04 delivery and its second parent is accepted main. The subsequent handoff commit changes this document only. PR #28 tracks the reviewed integration and the focus-restoration correction.

Kimi's original delivery was local. The two-parent integration merge preserves the original commits and brings in the accepted corrective commit through main. General Administration owns independent technical review of Build 04. Aaron retains merge authorization.

## Integration decisions

1. Keep the accepted three-way comparison of the draft baseline, authored edits, and current editable values. Match nested items by semantic ID and reconcile membership and relative order separately. Overlap requires a choice for each conflict. Keep the Build 04 global draft indicator, keyboard navigation, and focus and scroll behavior.
2. Reuse the accepted server-side semantic checks before and after manuscript insertion. Extend the canonical model and serializer to Build 04 quotations and flat lists. Both standalone rich-text Apply and grouped Apply use a fork before commit. Failures preserve the applied source, review state, revision, and history, and the browser retains the rejected draft.
3. Group contiguous segments sharing a URL in both Markdown and the graphical DOM, including inside list items. The browser regression uses the Build 04 link dialog. It checks that the resulting anchor spans plain, bold, and italic text, including intervening spaces.
4. Preserve both suites and the regression intent of their fixtures. The compiler fixture's flat lists are now editable, so the unsupported rich-region test uses a code fence. The quotation/list check exercises a mixed-format link inside a list item. The keyboard history check exercises local field undo and redo alongside exact applied undo and redo.
5. Keep Build 02 save code and regressions intact. The compiler, both committed goldens, the dependency manifests, and the CI workflow match both merge parents.

## What is implemented

### Rich-text authoring

- Selection-safe bold, italic, inline code, and absolute HTTP(S) hyperlink editing in the existing transient contenteditable projection.
- Ctrl/Cmd formatting and link shortcuts, accessible formatting toolbars, structural Enter, plain-text paste, and focus/caret restoration.
- Graphical paragraphs, level 2/3 headings, single-paragraph quotations, and flat ordered/unordered lists through the one existing server-side rich-text projection/serialization boundary.
- Exact read-only preservation of unsupported or ambiguous rich source.

### Structural productivity

- Explicit insertion before/after an existing block, remembered insertion type, and quick insertion shortcuts.
- Engine-owned applied-block duplication with fresh top-level and nested semantic IDs.
- Scripture-rights confirmation removal and practice reset on CB2/CB8 duplicates; no copied unapplied drafts or fabricated approval/publication/rights claims.
- Keyboard navigation between screens and blocks, visible block positions, direct block jump, and clear applied-only undo/redo behavior.
- Focus, internal/page scroll, selected-screen, and unapplied-draft preservation across rerenders and sustained editing.

### Workspace and practical accessibility

- Persistent global unapplied-draft state distinct from unsaved applied changes.
- Sticky, independently scrollable wide-screen navigation and inspector panels.
- Responsive block, nested-item, and rich-list controls with no tested 375px horizontal page overflow and 44px mobile editing targets.
- Polite validation/status announcements, assertive error alerts, native dialog focus/Escape behavior, visible focus, and keyboard-operable controls.
- Actual desktop/mobile Chromium captures and a sustained multi-screen compile/save/reopen/continue workflow.

## Important implementation decisions

1. **The server document engine remains authoritative.** Browser drafts and contenteditable DOM are transient input projections, never another manuscript model.
2. **There is one rich-text boundary.** `src/studio/rich-text.js` performs server projection, validation, and serialization. The browser does not parse or serialize BerryMark.
3. **Unsupported source is not repaired silently.** Unsupported structures remain read-only and byte-preserved.
4. **Identity belongs to the engine.** Duplication uses the existing parsed snapshot, ID allocator, serializer, transaction, and insertion machinery.
5. **Duplication is applied-only.** An original unapplied draft remains only on the original. New Scripture entries require explicit rights/practice review.
6. **History has two deliberate scopes.** Applied-document undo/redo restores exact source/review-state checkpoints; native fields retain browser local-editing undo.
7. **Drafts and saved state are different.** The global draft indicator does not mean applied source changed, and a save writes only applied state after explicit warning.
8. **Scrolling is host state.** Visible block anchors and relative offsets preserve both page and internal workspace positions without moving manuscript semantics into the browser.
9. **Build 02 protections remain intact.** Two-file save preparation, expected-digest overwrite checks, read-back, recovery, and external-change refusal were not bypassed.
10. **No new production capability or dependency was introduced.** The server remains loopback-only with restrictive asset/API boundaries.

## Orientation map

Start with:

1. `docs/development/studio-browser-application.md` for the current author workflow and shortcuts.
2. `docs/development/studio-application-architecture.md` for Build 04 module, state, navigation, API, security, and rich-text boundaries.
3. This handoff for integration evidence and `docs/development/studio-build-04-verification.md` for Kimi's original runs, captures, corrected defects, and limitations.
4. `docs/development/studio-document-engine-api.md` for the engine API, including safe duplication.
5. `docs/development/studio-review-companion.md` for the unchanged save/recovery contract.
6. `src/studio/document-engine.js`, `src/studio/application/document-sessions.js`, and `src/studio/rich-text.js` for authoritative behavior.
7. `src/studio/browser/block-editor.js` for transient editing and conflict UI, `src/studio/browser/block-operations.js` for draft reconciliation, and `src/studio/browser/app.js` for draft, navigation, focus, and scroll state.
8. `test/studio-rich-text.test.js`, `test/studio-block-operations.test.js`, `test/studio-build-03-application.test.js`, and `test-browser/studio-authoring.spec.js` for authoring and integration regressions. See `test-browser/studio.spec.js` and `test/studio-review-state-file.test.js` for Build 02 file and recovery protections.

## Verification commands

```sh
npm ci
node --test
BERRYMARK_CHROMIUM_PATH=/path/to/chromium npm run test:browser
npm run check
npm run preview
npm run compile
npm run compile:rejoice
npm run plan
npm run plan:artifact
npm audit --audit-level=low
```

Byte-identical compiler checks:

```sh
node src/compiler-cli.js examples/compiler-all-blocks.berry.md > /tmp/all-blocks.actual.json
cmp examples/compiler-all-blocks.compiled.json /tmp/all-blocks.actual.json

node src/compiler-cli.js examples/rejoice-always/rejoice-always.berry.md > /tmp/rejoice.actual.json
cmp examples/rejoice-always/rejoice-always.compiled.json /tmp/rejoice.actual.json
```

### Original delivery verification

Kimi reported **273/273 Node tests** and **21/21 Chromium tests** at original delivery. Both goldens compared byte-identical, the listed CLI/planner checks passed, and npm audit reported zero vulnerabilities. Kimi inspected four Chromium captures on Debian 12 with Node 20.20.2, npm 11.19.0, and headless Chromium 151.0.7922.108. [Original verification record](studio-build-04-verification.md)

### Independent integrated verification

The complete suites ran from the clean merge checkpoint above on Arch Linux with Node 24.22.3, npm 12.2.2, headless Chromium 157.0.8103.38, and Playwright 1.65.1.

| Check | Integrated result |
| --- | --- |
| Dependency installation and continuity | `npm ci` succeeded. Both manifests match both parents. The locked production dependencies are marked 18.1.3 and yaml 2.9.1, with Playwright 1.65.1 for tests. |
| Complete Node suite | **280/280 passed**, 0 failures, cancellations, skips, or todos. |
| Complete Chromium suite | **26/26 passed**, including 11 Build 02 workflows, 10 original Build 04 workflows, and 5 corrective Build 03 workflows. |
| Build 02 protections | Exact save and read-back, digest-bound review state, cancellation, denied permission, external-change refusal, interrupted writes, recovery, and unsupported-source byte preservation passed. |
| Build 03 corrective regressions | Field-aware and nested-ID rebase, explicit overlap choices, untouched Boolean fields, mixed-format links, and atomic rejection with draft retention passed. Node coverage includes rejection after the engine reinterprets the candidate body. |
| Build 04 authoring and workspace | All nine Content Block types, indexed insertion, fresh block and nested IDs, CB2/CB8 Scripture rights and practice handling, rich text and keyboard formatting, local and applied history, focus, scroll, draft retention, and responsive controls passed. The sustained multi-screen workflow compiled, saved, reopened, continued editing, and saved again. |
| Independent duplication probe | Duplicated CB1 through CB9 in the all-block fixture. All serialized IDs remained unique, original blocks were unchanged, and a synthetic provided CB2 passage retained its text while the copy cleared rights and reset practice. The Node and Chromium regressions verify the nested CB8 case. |
| CLI and compiler | Hello World and Rejoice Always validation, preview, both compilation commands, and both offline planner modes passed. All-block and Rejoice Always compiler outputs matched their committed goldens byte-for-byte. |
| Dependency audit | `npm audit --audit-level=low` returned 0 vulnerabilities. |
| Diff and ancestry | `git diff --check` passed. Both parent identities and the accepted corrective ancestry were verified. |

The Chromium suite uses a real loopback Studio server and emulated picker handles. Node separately exercises real temporary files and recovery. The headless Arch run adds automated platform evidence. Interactive target-platform qualification remains open.

## Focus restoration correction

General Administration identified a focus collision while reviewing `338add7468d9d52656c2d59fc54a50b4c155f91c`. The Chromium regression on that revision split a paragraph in the second CB1, then failed because the new paragraph was inactive. Both teaching blocks used the same local focus key.

Every Content Block focus request now resolves its semantic block ID before looking up the local control. Rich-text keys identify the region, paragraph or list, and list item. Nested field and presence keys include the applied nested ID or stable draft key. Browser field selections and rich-text caret offsets are restored on the resolved control. Diagnostic targets use the same block scope.

The new Chromium regression covers structural Enter and subsequent typing in the second CB1 paragraph and list item, block-type changes, local removal, focus and caret across a preflight rerender, a repeated nested Scripture field, draft retention, Apply, and exact saved manuscript bytes. The three rich-text round-trip limitations below are deferred to Build 05 evaluation. [Correction verification](studio-build-04-verification.md#focus-restoration-correction)

## Recovery artifacts

The delivery contains three coherent incremental bundles and one cumulative Build 04 bundle:

| Artifact | Prerequisite | Delivered head |
| --- | --- | --- |
| `berrymark-studio-build04-checkpoint-1-rich-text.bundle` | `710ca5133e0db06b47acd0dd32a17afaf71d5141` | `03d1769db883b7e18904d6a04393ad64895c1d5c` |
| `berrymark-studio-build04-checkpoint-2-structural-authoring.bundle` | `03d1769db883b7e18904d6a04393ad64895c1d5c` | `b204e0dc70daf4e598b38422062b775303419e03` |
| `berrymark-studio-build04-checkpoint-3-workspace-usability.bundle` | `b204e0dc70daf4e598b38422062b775303419e03` | `bd905bbeff16c3a48172cc2f23f39e5311d1b17b` |
| `berrymark-studio-build04-complete.bundle` | `710ca5133e0db06b47acd0dd32a17afaf71d5141` | `3f6df12fec4656aaa903580d0eb01f801d725d18` |

The complete Build 04 bundle includes every Build 04 commit on top of the delivered Build 03 baseline. Recovery requires the original Build 03 prerequisite. The original archive is `~/Downloads/Kimi_Agent_BerryMark Build 04.zip` with SHA-256 `e53fd44ad48edd96500609205c8c60419ab22ec6b5c7c506961049abeed76e50`. All four entries verified against the included `berrymark-studio-build04-bundles.sha256`, and `git bundle verify` confirmed each prerequisite in the recovered repository.

```text
735377eb9d8c9c523adcf5c22a1659e6a9ca2885d340eefb46931e59db134492  berrymark-studio-build04-checkpoint-1-rich-text.bundle
38c94894f7ad1711ac1d582852d26c16aa06e2905e6ab801eff8e7ce38aff3dd  berrymark-studio-build04-checkpoint-2-structural-authoring.bundle
1f8e1909cafa946007b454509d11d5f8849327d35280341fcaeb64c623299d7f  berrymark-studio-build04-checkpoint-3-workspace-usability.bundle
c752e644f053a5f84e8ca5e86da0be2e04fe3b94bd0d635e8afd71ad6f73d7f1  berrymark-studio-build04-complete.bundle
```

The resumed worktree at `/tmp/berrymark-continuity/build04` held the original Build 04 delivery plus an interrupted cherry-pick of the corrective commit. Before aborting, the integration saved the changed working files, diffs, index stages, status and commit identities under `/tmp/berrymark-build04-recovery.Jho6Cx`. The working-file archive has SHA-256 `5c5fce3135ec0c6d420762ba72fa4d9c5fa993f386ceacaef9d6cd04b52818fc`. The abort restored a clean worktree at the verified bundle head. Local scratch evidence may expire. The source archive, checksum manifest, and Git history are the durable recovery inputs.

Inspect before recovery:

```sh
git bundle verify /path/to/berrymark-studio-build04-complete.bundle
git bundle list-heads /path/to/berrymark-studio-build04-complete.bundle
```

For original-delivery recovery, use a separate checkout containing `710ca5133e0db06b47acd0dd32a17afaf71d5141`. Fetch the archived branch into an unused local ref so the integrated branch remains available:

```sh
git fetch /path/to/berrymark-studio-build04-complete.bundle \
  refs/heads/feature/studio-authoring-experience:refs/heads/recovery/studio-build-04-original
git switch recovery/studio-build-04-original
git rev-parse HEAD
npm ci
node --test
BERRYMARK_CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

Compare the recovered HEAD with `3f6df12fec4656aaa903580d0eb01f801d725d18` before testing or distribution. For historical integrated-candidate recovery, use the final PR #28 head and merge commit identified in the current accepted position above. For future authorized implementation, fetch current accepted `main` and verify ancestry from the merged Build 04 baseline. Do not resume work on the historical PR branch.

## Known limitations and intentional exclusions

- No formal accessibility certification, screen-reader audit, production packaging, installer, cross-browser qualification, native target-OS verification, or actual author acceptance is claimed.
- The original delivery used headless Debian Chromium. The integration also exercised headless Arch Chromium. Interactive Arch Linux Chromium and macOS Chrome qualification, native picker behavior, browser-to-disk access, and Cmd shortcuts remain open.
- Browser file pickers are emulated in interaction tests; real temporary-file behavior is covered separately in Node tests.
- Rich text remains bounded and unsupported source stays read-only. Independent serializer probes reproduced safe rejection for a blank interior paragraph between two populated paragraphs, two adjacent same-kind flat lists submitted as separate blocks, and a bold span ending in a marked space. The current projection cannot recover those submitted structures or marks from the emitted Markdown. Apply retains the draft so the author can revise it.
- Native field undo and redo were verified while the same control stayed mounted. Native history is control-local and may reset when an editor is rebuilt. Applied history stores up to 100 exact session checkpoints.
- Drafts and history are in-memory. The two save destinations are recoverable but not atomic as a pair.
- No AI-assisted authoring, external services, hosting, database, accounts, collaboration, Sanity synchronization, authenticated Sanity operations, or publication actions were added.
- Neither verification run used `plan:online` or `apply:draft`. The original and integrated local runs do not establish hosted CI results; see the final PR #28 disposition and post-merge CI linked above.

## Build 05 successor responsibilities

Build 05 was **not started**. A later explicitly authorized assignment should:

1. Perform native target-platform qualification on current Chrome for macOS and Chromium for Arch Linux, including native picker permissions, direct writes, external modification, cancellation, interrupted-save recovery, Cmd/Ctrl shortcuts, contenteditable selection, and unsaved-close behavior.
2. Exercise sustained real-author workflows with disposable synthetic fixtures before using any actual manuscript; collect author feedback separately from automated correctness evidence.
3. Conduct manual keyboard and screen-reader/accessibility review, including toolbar announcements, dialogs, live regions, focus order, zoom/reflow, and long-document navigation. Do not convert the current practical checks into a certification claim.
4. Qualify long-manuscript responsiveness and browser-specific rich-text behavior on target machines without weakening source-fidelity or server-authority constraints.
5. Resolve any target-platform or author-evaluation findings through small regression-tested changes on a newly authorized branch.
6. Start from current accepted main containing the merged Build 04 baseline once explicitly authorized. Build 03 acceptance, corrective integration and the Build 04 merge are complete. General Administration retains the special-project independent review role; Aaron retains merge authorization. No Build 05 work is authorized by this record.

Local crash recovery for unsaved manuscripts and unapplied drafts is a future investigation candidate only. The current interrupted-save recovery applies to the two save destinations.

Do not begin these activities merely because they are listed here; they require the successor authorization.

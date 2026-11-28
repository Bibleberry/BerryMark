# BerryMark Studio Build 04 — Implementation and Successor Handoff

## Repository position

- Repository: `https://github.com/Bibleberry/BerryMark`
- Local branch: `feature/studio-authoring-experience`
- Build 03 baseline: `710ca5133e0db06b47acd0dd32a17afaf71d5141`
- Rich-text checkpoint: `03d1769db883b7e18904d6a04393ad64895c1d5c`
- Structural-authoring checkpoint: `b204e0dc70daf4e598b38422062b775303419e03`
- Workspace-usability checkpoint: `bd905bbeff16c3a48172cc2f23f39e5311d1b17b`
- Final integrated HEAD: use the exact value supplied with the final delivery report and cumulative bundle head listing.

The implementation preserves the Build 03 ancestry. No remote branch, push, pull request, merge, deployment, Sanity operation, or Build 05 work was performed. Aaron alone holds merge authority.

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
3. `docs/development/studio-build-04-verification.md` for actual results, captures, defects corrected, and limitations.
4. `docs/development/studio-document-engine-api.md` for the engine API, including safe duplication.
5. `docs/development/studio-review-companion.md` for the unchanged save/recovery contract.
6. `src/studio/document-engine.js`, `src/studio/application/document-sessions.js`, and `src/studio/rich-text.js` for authoritative behavior.
7. `src/studio/browser/block-editor.js`, `block-operations.js`, and `app.js` for transient editing and host state.
8. `test/studio-rich-text.test.js`, `test/studio-build-03-application.test.js`, and `test-browser/studio-authoring.spec.js` for executable expectations.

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

Final executed counts were **273/273 Node tests** and **21/21 Chromium tests**. Both goldens compared byte-identical, all listed CLI/planner checks passed, and audit reported zero vulnerabilities. See the verification record for environment and scope details.

## Recovery artifacts

The delivery contains three coherent incremental bundles and one cumulative Build 04 bundle:

| Artifact | Prerequisite | Delivered head |
| --- | --- | --- |
| `berrymark-studio-build04-checkpoint-1-rich-text.bundle` | `710ca5133e0db06b47acd0dd32a17afaf71d5141` | `03d1769db883b7e18904d6a04393ad64895c1d5c` |
| `berrymark-studio-build04-checkpoint-2-structural-authoring.bundle` | `03d1769db883b7e18904d6a04393ad64895c1d5c` | `b204e0dc70daf4e598b38422062b775303419e03` |
| `berrymark-studio-build04-checkpoint-3-workspace-usability.bundle` | `b204e0dc70daf4e598b38422062b775303419e03` | `bd905bbeff16c3a48172cc2f23f39e5311d1b17b` |
| `berrymark-studio-build04-complete.bundle` | `710ca5133e0db06b47acd0dd32a17afaf71d5141` | Exact final integrated HEAD in the delivery report |

The complete Build 04 bundle includes every Build 04 commit on top of the delivered Build 03 baseline. Like the earlier recovery bundles, it is incremental against its stated prerequisite rather than a duplicate of the entire upstream repository. SHA-256 values are supplied in the delivery report and checksum file.

Inspect before recovery:

```sh
git bundle verify /path/to/berrymark-studio-build04-complete.bundle
git bundle list-heads /path/to/berrymark-studio-build04-complete.bundle
```

In a repository containing baseline `710ca5133e0db06b47acd0dd32a17afaf71d5141`:

```sh
git fetch /path/to/berrymark-studio-build04-complete.bundle \
  feature/studio-authoring-experience:feature/studio-authoring-experience
git checkout feature/studio-authoring-experience
git rev-parse HEAD
npm ci
node --test
BERRYMARK_CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

Compare the recovered HEAD with the exact delivery SHA before testing or distribution.

## Known limitations and intentional exclusions

- No formal accessibility certification, screen-reader audit, production packaging, installer, cross-browser qualification, native target-OS verification, or actual author acceptance is claimed.
- Only Debian headless Chromium was exercised. Native Chrome on macOS and Chromium on Arch Linux remain unverified.
- Browser file pickers are emulated in interaction tests; real temporary-file behavior is covered separately in Node tests.
- Rich text remains bounded; unsupported source remains read-only. No general WYSIWYG Markdown system was added.
- Drafts and history are in-memory. The two save destinations are recoverable but not atomic as a pair.
- No AI-assisted authoring, external services, hosting, database, accounts, collaboration, Sanity synchronization, authenticated Sanity operations, or publication actions were added.
- `plan:online` and `apply:draft` were not run. No remote CI result is claimed.

## Build 05 successor responsibilities

Build 05 was **not started**. A later explicitly authorized assignment should:

1. Perform native target-platform qualification on current Chrome for macOS and Chromium for Arch Linux, including native picker permissions, direct writes, external modification, cancellation, interrupted-save recovery, Cmd/Ctrl shortcuts, contenteditable selection, and unsaved-close behavior.
2. Exercise sustained real-author workflows with disposable synthetic fixtures before using any actual manuscript; collect author feedback separately from automated correctness evidence.
3. Conduct manual keyboard and screen-reader/accessibility review, including toolbar announcements, dialogs, live regions, focus order, zoom/reflow, and long-document navigation. Do not convert the current practical checks into a certification claim.
4. Qualify long-manuscript responsiveness and browser-specific rich-text behavior on target machines without weakening source-fidelity or server-authority constraints.
5. Resolve any target-platform or author-evaluation findings through small regression-tested changes on a newly authorized branch.
6. Handle formal Build 03/Build 04 acceptance and any independent Build 03 correction integration separately; Aaron retains sole merge authority.

Do not begin these activities merely because they are listed here; they require the successor authorization.

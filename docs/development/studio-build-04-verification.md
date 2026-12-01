# BerryMark Studio Build 04 — Implementation and Verification Record

**Record scope:** The original delivery results below are historical, not a statement that Build 04 is still local-only. [PR #28](https://github.com/Bibleberry/BerryMark/pull/28) merged the corrected Build 04 on November 28, 2026; see the [focus correction](#focus-restoration-correction), [accepted successor handoff](studio-build-04-handoff.md) and [post-merge CI](https://github.com/Bibleberry/BerryMark/actions/runs/46195123037). Preserve the distinction between the original, integrated and final corrected-candidate runs.

- **Date:** 2026-11-29
- **Branch:** `feature/studio-authoring-experience`
- **Build 03 baseline:** `710ca5133e0db06b47acd0dd32a17afaf71d5141`
- **Scope:** Rich-text authoring, structural productivity, long-document workspace usability, practical accessibility, and sustained author-workflow verification

## Executed automated verification

All results below are actual local executions, not anticipated results.

| Check | Actual result |
| --- | --- |
| Clean temporary-copy dependency installation | `npm ci` completed with the existing pinned manifests |
| Complete Node suite | **273/273 passed**; 0 failed, cancelled, skipped, or todo |
| Complete Chromium suite | **21/21 passed**: 10 Build 04 authoring workflows plus all 11 accepted Build 02 workflows |
| New workspace/mobile Chromium scenarios | **2/2 passed** independently before the complete run |
| Integrated sustained multi-screen scenario | **1/1 passed** independently before the complete run |
| `npm run check` | Passed; existing hello-world validation and diagnostics retained |
| `npm run preview` | Passed; existing structural preview retained |
| `npm run compile` and `npm run compile:rejoice` | Both compiler demonstrations completed successfully |
| All-block compiler output versus committed golden | **Byte-identical** (`cmp`) |
| Rejoice Always compiler output versus committed golden | **Byte-identical** (`cmp`) |
| `npm run plan` and `npm run plan:artifact` | Both passed; existing offline dry-run behavior retained |
| `npm audit --audit-level=low` | **0 vulnerabilities** |
| `git diff --check` | Passed |
| Dependency manifests | `package.json` and `package-lock.json` unchanged from the Build 03 baseline |
| Desktop/mobile real-Chromium visual inspection | Four captures inspected; zero runtime/console errors and no horizontal document overflow at 375px |

No authenticated online Sanity read or write was attempted. `plan:online` and `apply:draft` were not run; they are outside Build 04 and no credential or write authorization was supplied or used. No remote push, pull request, CI result, merge, deployment, or publication action is claimed.

## Implementation checkpoints

| Checkpoint | Delivered commit | Verified result |
| --- | --- | --- |
| Rich-text and keyboard interactions | `03d1769db883b7e18904d6a04393ad64895c1d5c` | Supported quotations/flat lists, selection-safe formatting, links, structural Enter, safe paste, and caret restoration |
| Structural authoring and productivity | `b204e0dc70daf4e598b38422062b775303419e03` | Indexed insertion, safe applied-block duplication, keyboard navigation, applied-history clarity, and focus/scroll/draft preservation |
| Workspace usability and accessibility | `bd905bbeff16c3a48172cc2f23f39e5311d1b17b` | Block jump, global draft state, sticky wide-screen panels, responsive controls, and live-region semantics |
| Integrated verification and delivery | Exact commit supplied with the final bundle head listing | Documentation, visual evidence, sustained workflow, final checks, and cumulative recovery artifacts |

The full suites were rerun after the workspace changes and again after adding the integrated sustained-authoring scenario. The 273/273 and 21/21 results above are from that final complete run.

## Rich-text and structural coverage

The executable coverage demonstrates:

1. Paragraph, level 2/3 heading, single-paragraph quotation, and flat ordered/unordered-list projection and round trips through the existing server-side rich-text boundary.
2. Bold, italic, code, and absolute HTTP(S) links; hyperlink creation, editing, and removal; selection-safe Ctrl/Cmd shortcuts; structural Enter; plain-text paste; and exact saved BerryMark source.
3. Read-only preservation of nested/task/loose/multi-block lists, ordered lists not starting at 1, multi-paragraph quotations, comments, code fences, HTML, images, level-one headings, and ambiguous inline-code combinations.
4. Before/after indexed insertion, remembered block type, quick insertion, and block-position feedback.
5. Engine-owned duplication immediately after the original, with fresh top-level/nested semantic IDs and no copied unapplied draft.
6. CB2/CB8 duplicate rights confirmations omitted and configured practice reset to `notConfigured`, while the original rights and practice values remain unchanged.
7. Exact source/review-state undo and redo across duplication and other applied mutations.

## Sustained real-browser workflows

`test-browser/studio-authoring.spec.js` launches the real loopback server and drives actual Chromium. Its ten workflows cover:

1. Constructing, populating, organizing, and saving all nine Content Block types graphically.
2. Compilation preflight, exact applied history, unapplied-draft preservation, and save cancellation.
3. Target conflicts, explicit rebase, atomic rejected groups, and draft retention.
4. Diagnostic focus, stable cross-screen movement, and confirmed removal.
5. Sustained rich authoring with formatting shortcuts, hyperlink editing, structural Enter, lists, quotations, safe paste, and exact saved output.
6. Indexed insertion and applied-only duplication with fresh identities and Scripture-rights reset.
7. Keyboard screen/block navigation and applied-history shortcuts with focus, drafts, and page scroll preserved.
8. Direct block jump, global draft indication, validation/notice live-region semantics, and sticky desktop panels.
9. A 375px authoring layout with bounded navigation, 44px editing controls, no horizontal overflow, preserved drafts, and native dialog Escape/focus behavior.
10. A sustained multi-screen workflow that organizes a substantial synthetic manuscript, moves between screens with drafts, applies and undoes/redoes edits, compiles, saves, reopens the manuscript and companion, continues authoring, and saves again with read-back verification.

The accepted 11 workflows continue to cover metadata rollback, unsupported-source byte preservation, cancellation, interrupted saves, permissions, external modification, malformed companions, inert authored HTML/script-like text, and the established open/edit/organize/save/reopen path.

Expected 409/422 protocol responses are asserted explicitly. Other browser console errors and all uncaught page errors fail the Build 04 suite.

## Defects found and corrected

Verification led to concrete fixes without weakening acceptance assertions:

- Chromium selection loss during formatting was fixed by cloning the saved `Range` before focusing the editable and restoring the selection.
- Structural Enter and list editing now retain the correct transient model and focus the new paragraph or item.
- A missing browser `BLOCK_NAMES` import found by the indexed-insertion scenario was corrected; browser error collection prevented a silent false pass.
- Duplication tests distinguish an omitted rights field (`undefined` after reopening) from an explicit null and preserve the parser's existing string-valued Scripture flags rather than changing engine semantics.
- Scroll testing avoids automation-induced inspector scrolling and measures the actual page position immediately around Apply.
- Deep desktop scrolling now retains sticky access to screen navigation and diagnostics; narrow nested and rich-list controls reflow instead of competing for horizontal width.
- Error notices now use assertive alert semantics while informational and success notices retain polite status semantics.

## Real filesystem versus browser handles

`test/studio-review-state-file.test.js` continues to use real temporary files for exact encoding, review history, and interrupted-transaction recovery. Playwright's memory harness emulates Chromium picker handles for deterministic interaction, permission, and write-failure tests. It is not represented as native browser-to-disk proof.

The Chromium save scenarios inspect exact manuscript bytes exposed through that memory save harness. This proves the graphical-to-engine-to-save workflow in Chromium; separate Node tests retain real-filesystem verification.

## Actual environment

| Component | Tested version |
| --- | --- |
| Operating system | Debian GNU/Linux 12 (bookworm), x86_64 |
| Runtime | Node.js 20.20.2; npm 11.19.0 |
| Browser | Chromium 151.0.7922.108, headless, Debian build |
| Browser automation | `@playwright/test` 1.65.1, development-only |
| Desktop capture viewport | 1440 × 1000 |
| Mobile capture viewport | 375 × 812 |

The mounted persistent workspace cannot reliably create ordinary npm executable links, so clean installation and test execution used an ordinary-filesystem temporary copy synchronized from the persistent repository. No dependency, lockfile, package-script, or repository-runtime change resulted.

## Actual Chromium captures

- `docs/development/images/studio-build-04-desktop.png` — top of the all-block graphical workspace with direct block navigation.
- `docs/development/images/studio-build-04-long-document.png` — deep in the same long screen with both wide-screen panels still available.
- `docs/development/images/studio-build-04-mobile-navigation.png` — 375px toolbar and bounded screen-navigation layout.
- `docs/development/images/studio-build-04-mobile-authoring.png` — 375px block and rich-text controls reflowed within the viewport.

The captures were generated from the real local application using the synthetic all-block fixture and were visually inspected. They are evidence of the tested Chromium layout, not native target-platform or assistive-technology certification.

## Known defects and limitations

- No known failing automated regression remains in the delivered implementation.
- Native macOS Chrome and Arch Linux Chromium behavior remains unverified here. File System Access picker permission prompts and real browser-to-disk interactions require target-machine qualification.
- Actual author evaluation, formal accessibility audit, screen-reader testing, and any target-platform performance qualification remain Build 05 responsibilities. Practical keyboard/focus/responsive improvements are not a formal accessibility certification.
- Rich text remains deliberately bounded. Unsupported structures stay read-only; Build 04 is not a general Markdown WYSIWYG editor.
- Browser contenteditable behavior can vary between browser engines. Only the stated Debian Chromium build was exercised.
- Unapplied drafts and applied-session history are in-memory. Drafts are not included in manuscript or review-companion saves; history is session-only and capped at 100 checkpoints.
- Duplication intentionally copies only last applied block content. Authors must explicitly review new Scripture rights/practice state.
- Native input/textarea/contenteditable undo is separate from applied-document undo/redo by design.
- Manuscript and companion writes remain recoverable but are not atomic as a pair. Source-only reopening cannot reconstruct earlier stale-approval history.
- Sessions remain single-user, in-memory, and per server process. No collaboration, hosting, external service, AI authoring, Sanity synchronization, or publication workflow was added.

## Original delivery boundary

This was local implementation and verification only. No remote branch was created, no pull request was opened, no merge or deployment occurred, and no Sanity content was read or modified. Build 03 ancestry, compiler fixtures, compiler goldens, language semantics, save/recovery protections, and loopback security boundaries were preserved. Build 05 was not started.

## Focus restoration correction

Reviewed revision `338add7468d9d52656c2d59fc54a50b4c155f91c` on [PR #28](https://github.com/Bibleberry/BerryMark/pull/28).

- Before the correction, the new Chromium regression failed at the focus assertion immediately after structural Enter in the second CB1. The new paragraph shared its local focus key with a paragraph in the first CB1.
- After the correction, the regression checks paragraph and list-item focus, insertion at the restored caret, rich-text type changes and removal, and focus and caret through compilation preflight. The Scripture translation field appears at the top level and in both nested Scripture items. The test verifies restoration in the second nested item.
- Applying the second CB1 and saving through the picker harness produces an exact full-manuscript match. The expected bytes change only that block.
- Test environment was Debian 13 with Node 24.22.3, npm 11.19.1, headless Chromium 156.0.8078.79, and Playwright 1.65.1.
- The complete Node suite passed 280/280 with `node --test`. The complete Chromium suite passed 27/27 with `BERRYMARK_CHROMIUM_PATH=/usr/bin/chromium npm run test:browser`. Existing diagnostic navigation, shortcuts, screen selection, scroll preservation, and draft retention regressions passed. `git diff --check` passed.

# BerryMark Studio Build 03 — Verification Record

- **Date:** 2026-11-28
- **Branch:** `feature/studio-content-block-authoring`
- **Accepted base:** `255cc53c08e38f77564792db9cce9e537d20f0a9`
- **Foundation:** `5c347b2d896c631e52c396692159b49341385806`
- **Scope:** Graphical CB1–CB9 authoring, atomic operations, exact history, diagnostic targeting, minimal rich text, and read-only compilation preflight

## Executed automated verification

All results below are actual local executions, not anticipated results.

| Check | Actual result |
| --- | --- |
| Clean temporary-copy `npm test` | Clean `npm ci` completed; **271/271 passed**; 0 failed, cancelled, skipped, or todo |
| Complete Chromium `npm run test:browser` | **15/15 passed**: 4 new Build 03 workflows plus all 11 accepted Build 02 workflows |
| New graphical authoring Chromium suite | **4/4 passed** independently before the complete browser run |
| `npm run check` | Passed; existing hello-world validation and diagnostics retained |
| `npm run preview` | Passed; existing structural preview retained |
| All-block and Rejoice Always compiler demonstrations | Both completed successfully |
| All-block compiler output versus committed golden | **Byte-identical** (`cmp`) |
| Rejoice Always compiler output versus committed golden | **Byte-identical** (`cmp`) |
| `npm run plan` and `npm run plan:artifact` | Both passed; existing offline dry-run behavior retained |
| `npm audit --audit-level=low` | **0 vulnerabilities** |
| `git diff --check` | Passed |
| Desktop/mobile real-Chromium visual inspection | 9 editors rendered; no runtime/console errors, missing assets, or horizontal document overflow at 1440px or 390px |

No authenticated online Sanity read or write was attempted. `plan:online` and `apply:draft` were not run; they are outside Build 03 and no credential or write authorization was supplied or used. No remote CI result is claimed.

## Build 03 Node coverage

The 271-test repository total includes new focused coverage for:

1. Every block and nested operation family, including first/middle/last group failure rollback.
2. Pre-transaction target-digest checks, stale target conflicts, and atomic revision behavior.
3. Exact source/review-state undo/redo, redo invalidation, monotonic revisions, and bounded history.
4. Compilation success, stale-revision conflict, invalid input, source-digest binding, and zero writes.
5. Supported rich-text application, unsupported read-only behavior, header repair, and no-op handling.
6. Additive diagnostic targets for blocks, nested items, comparison sections, and Scripture fields without replacing existing compiler target strings.
7. Rich round trips, escaping, URL/backtick handling, surrounding whitespace, malformed models, unsafe links, and empty content.
8. All nine creation specs, nested add/update/remove/reorder operation construction, CB4 repair/rich/footer behavior, CB6/CB7/CB8 operation shapes, and CB3/CB9 literal plain text.

Existing engine, compiler, import, application-security, real-filesystem, and review-recovery suites remained in the run.

## New real-browser workflows

`test-browser/studio-authoring.spec.js` launches the real loopback server and drives actual Chromium DOM interactions. It verifies:

1. Create a document/screen, add every CB1–CB9 type through the graphical dialog, populate required and optional fields, apply graphical bold formatting, add/reorder/remove nested cards, populate comparison/sequence/reflection/study structures, Save As, and inspect the actual saved BerryMark source.
2. Detect unsupported rich source as read-only, update a block, run successful compilation preflight, verify its non-publication report, undo/redo exact applied source while preserving an unrelated unapplied draft, cancel the draft warning, and confirm no file write occurred.
3. Inject a stale target digest, receive 409, preserve the draft, explicitly rebase and apply, then inject an invalid operation, receive 422, and verify atomic rejection with the second draft preserved.
4. Navigate a diagnostic to its precise target control, move a block across screens while preserving its semantic ID, and remove it after confirmation.

The accepted 11 workflows continue to cover document/screen organization, metadata rollback, unsupported source byte preservation, cancellation, interrupted saves, permissions, external modification, malformed companions, and inert HTML/script-like authored text.

Expected 409/422 protocol responses in the conflict/atomicity test are asserted explicitly. Other browser console errors and all uncaught page errors fail the new suite. The complete accepted browser suite retains its independent request/runtime assertions.

## Real filesystem versus browser handles

`test/studio-review-state-file.test.js` continues to use real temporary files and rename-based single-file writes for exact encoding, review-history, and interrupted-transaction recovery. Playwright's `test-browser/memory-file-harness.js` emulates Chromium picker handles in memory for deterministic interaction, permission, and write-failure tests. The memory harness is **not** represented as native browser-to-disk proof.

The new all-block browser test inspects the exact manuscript bytes exposed through that memory save harness. This proves the graphical-to-engine-to-save workflow in Chromium; it does not replace the separate real-filesystem tests or target-OS native-picker checks.

## Defects found and corrected during Build 03

Automated verification led to concrete corrections without weakening acceptance assertions:

- Recognized operation validation errors now retain explicit 409 behavior or become 422 as appropriate instead of accidentally falling back to 400; top-level malformed request behavior remains unchanged.
- Marked escape tokens are projected safely, and reserved prose escaping includes ordered-list prefixes and unsupported strikethrough markers.
- Rich serialization places surrounding whitespace outside delimiters and corrects URL escaping so ordinary URL characters are not corrupted.
- Inline code combined with unsupported mark ambiguity remains read-only rather than creating an unserializable graphical model.
- Browser assertions were corrected to inspect input values rather than element text, expect precise diagnostic-field focus, and distinguish intentionally asserted 409/422 protocol responses from unexpected runtime errors.

## Actual environment

| Component | Tested version |
| --- | --- |
| Operating system | Debian GNU/Linux 12 (bookworm), x86_64 |
| Runtime | Node.js 20.20.2; npm 11.19.0 |
| Browser | Chromium 151.0.7922.108, headless, Debian build |
| Browser automation | `@playwright/test` 1.65.1, development-only |
| Desktop capture viewport | 1440 × 1000, full-page capture |
| Mobile capture viewport | 390 × 844, full-page capture |

The mounted workspace cannot reliably perform ordinary dependency replacement, so clean installation and test execution used an ordinary-filesystem temporary copy synchronized from the persistent repository. No dependency or lockfile change resulted.

## Screenshots

Actual Chromium application captures are stored in:

- `docs/development/images/studio-build-03-all-blocks.png`
- `docs/development/images/studio-build-03-mobile.png`

The captures show the real all-block fixture in the graphical editor at desktop and mobile widths. Automated layout inspection found document width equal to viewport width at both sizes and recorded zero browser errors.

## Outstanding manual verification

The execution environment was Debian, not macOS or Arch Linux. Native Chrome/Chromium picker permission dialogs were emulated in automated tests. The following checks remain required on target machines and have **not** been independently demonstrated here.

### Chrome on macOS

1. Install with Node.js 22, run `npm run studio`, open the printed address, and confirm loopback-only startup and Ctrl+C shutdown.
2. Open a real `.berry.md` and companion together in the native multi-file picker; cancel once and confirm no document or draft replacement.
3. Exercise every CB1–CB9 editor, nested add/remove/reorder, rich-text selection formatting, target conflict recovery, and diagnostic focus using disposable fixtures.
4. Save As to real manuscript/companion destinations, grant native read/write permission, verify both files/read-back, then edit and Save directly.
5. Externally modify the manuscript and confirm Studio refuses to overwrite it. Deny/revoke permission and confirm understandable errors with applied and unapplied state retained.
6. Exercise Cmd shortcuts, native unsaved-close protection, keyboard focus, contenteditable selection behavior, long labels, and desktop resizing.
7. Reopen after manually interrupting a test-copy save and confirm the documented prepared-transaction recovery message.

### Chromium on Arch Linux

Repeat the equivalent workflow with Ctrl shortcuts, native file permission behavior, direct writes, external modification, cancellation, interrupted-save recovery, and graphical rich-text selection behavior. Confirm the selected Arch Chromium build exposes the required File System Access API on the local loopback origin.

A screen-reader/manual accessibility audit remains recommended. Build 03 verifies keyboard-operable controls, visible focus, textual status, semantic dialogs, targeted field focus, and responsive layout, but does not claim assistive-technology certification.

## Delivery boundary

This was local implementation and verification only. No remote branch was created, no pull request was opened, no merge or deployment occurred, and no Sanity content was read or modified. Compiler fixtures and goldens remained byte-identical; no dependency, lockfile, language-contract, or compiler-contract change was made. Build 04 remains unauthorized and unimplemented. The exact final local HEAD is reported with the recovery artifacts.

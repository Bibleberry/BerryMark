# BerryMark Studio Build 03 — Implementation Handoff

## Repository position

- Repository: `https://github.com/Bibleberry/BerryMark`
- Local branch: `feature/studio-content-block-authoring`
- Accepted Build 02 base: `255cc53c08e38f77564792db9cce9e537d20f0a9`
- Verified foundation commit: `5c347b2d896c631e52c396692159b49341385806`
- Final local HEAD: run `git rev-parse HEAD` in the recovered branch; the exact value is supplied with the delivery report and bundle head listing.

The implementation was created locally from accepted main. No remote branch, push, pull request, merge, deployment, Sanity read/write, or Build 04 work was performed.

## What is implemented

- Comprehensive graphical editors for CB1–CB9, including nested cards, comparison sides, steps, choices, and Scripture references.
- Add, populate, edit, remove, reorder, and cross-screen move controls with engine-generated stable semantic IDs.
- One bounded, digest-bound atomic operation group per block Apply; pre-transaction target checks and explicit conflict/rebase/reset behavior.
- Server-side minimal rich-text projection/serialization for CB1, CB4 bodies, and CB8, with safe plain-text paste and read-only unsupported regions.
- Exact source/review-state session undo/redo with monotonic revisions and bounded history.
- Additive structured parser diagnostic targets and graphical navigation to the affected block, nested item, section, or field.
- Revision- and source-digest-bound read-only compilation preflight using the existing pure compiler.
- Draft-safe rerenders, history, compilation, save cancellation, conflict handling, and unsaved-work protection.
- Substantial Node and real-Chromium regression coverage plus desktop/mobile visual verification.
- Updated author workflow, architecture, verification, and recovery documentation.

## Important implementation decisions

1. **The document engine remains authoritative.** Do not add a browser-side BerryMark parser, Markdown/YAML serializer, or competing manuscript model. Browser drafts are transient inputs to explicit engine operations.
2. **Source fidelity uses exact source and the concrete source index.** Unchanged source is never regenerated from an AST. History restores exact source/review-state checkpoints.
3. **Semantic identity belongs to the engine.** Browser nested drafts use temporary `draftKey` values; creation requests cannot supply persistent IDs. Existing IDs survive field edits, reorder, and cross-screen moves.
4. **Block Apply is atomic.** Target digests are checked against the original pre-transaction document, then the whole bounded group runs on an isolated fork. Failure leaves source, review state, and revision unchanged.
5. **Conflicts never silently discard drafts.** A 409 target conflict preserves authored values, refreshes the authoritative snapshot when possible, and requires explicit rebase or reset.
6. **Rich text has one serialization boundary.** The browser reads only its known transient DOM into the approved model. `src/studio/rich-text.js` performs server projection/validation/serialization; unsupported or ambiguous source stays read-only.
7. **No production dependency was added.** The UI remains vanilla modules and the server uses Node HTTP APIs. `@playwright/test@1.65.1` remains development-only.
8. **The Node server has no arbitrary filesystem or network capability.** Chromium owns user-authorized file handles; the server holds only in-memory source supplied by explicit open calls.
9. **Review persistence remains a two-file transaction.** Prepared state supports recovery, but manuscript and companion writes are not claimed to be atomic as a pair.
10. **Compilation is not approval.** Preflight does not write, contact Sanity, certify rights, establish editorial approval, or establish import/publication readiness.

## Orientation map

Start with:

1. `docs/development/studio-browser-application.md` for the author workflow.
2. `docs/development/studio-application-architecture.md` for modules, routes, security, targets, history, and rich-text boundaries.
3. `docs/development/studio-build-03-verification.md` for executed evidence and outstanding manual checks.
4. `docs/development/studio-review-companion.md` for the save/recovery contract.
5. `src/studio/application/document-sessions.js` and `src/studio/rich-text.js` for server behavior.
6. `src/studio/browser/block-operations.js`, `block-editor.js`, and `app.js` for graphical authoring and draft behavior.
7. `test/studio-build-03-application.test.js`, `test/studio-rich-text.test.js`, `test/studio-block-operations.test.js`, and `test-browser/studio-authoring.spec.js` for executable Build 03 expectations.

The accepted engine and Build 02 protocols remain documented in `studio-document-engine-api.md`, `studio-document-engine-architecture.md`, `studio-build-02-handoff.md`, and `studio-build-02-verification.md`.

## Verification commands

```sh
npm ci
npm test
npm run test:browser
npm run check
npm run preview
npm run compile
npm run compile:rejoice
npm run plan
npm run plan:artifact
npm audit
```

For an existing Chromium binary:

```sh
BERRYMARK_CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

Compiler golden checks:

```sh
node src/compiler-cli.js examples/compiler-all-blocks.berry.md > /tmp/all-blocks.actual.json
cmp examples/compiler-all-blocks.compiled.json /tmp/all-blocks.actual.json

node src/compiler-cli.js examples/rejoice-always/rejoice-always.berry.md > /tmp/rejoice.actual.json
cmp examples/rejoice-always/rejoice-always.compiled.json /tmp/rejoice.actual.json
```

The actual Build 03 counts and environment are in `studio-build-03-verification.md`. Native macOS Chrome and Arch Linux Chromium checks remain outstanding; do not convert the Debian headless result into target-OS verification.

## Change discipline for the next coding agent

- Read the current assignment and governing `docs/ai-development-protocol.md` before coding. Confirm the branch/base and inspect current files rather than assuming this handoff is latest.
- Preserve existing CLI, compiler, importer, fixtures, goldens, language syntax, and accepted engine behavior unless a later assignment explicitly authorizes a change.
- Add a regression test for every defect. Keep real-filesystem assertions distinct from emulated picker behavior.
- Do not add dependencies without authorization. Do not weaken the server asset allowlist, origin controls, CSP, request limit, safe DOM insertion, or file-overwrite checks.
- Do not silently repair unsupported source, normalize read-only rich text, overwrite an externally changed file, discard unapplied drafts, fabricate metadata, or report save success before verified writes.
- Never grant editorial/theological/publication approval or treat an author Scripture rights assertion as independent license verification.
- Aaron alone holds merge authority. Do not deploy, publish, mutate Sanity, or begin Build 04 without explicit current authorization.

## Known limitations and intentional exclusions

- Rich text is deliberately minimal. Lists, blockquotes, tables, unsupported marks, editorial comments, and ambiguous inline-code combinations remain read-only in rich regions.
- Undo/redo is session-only, limited to 100 checkpoints, and is not persisted in the review companion. Unapplied drafts are also in-memory and are not included in manuscript/companion saves.
- Native picker permission prompts and real browser-to-disk behavior still need target-OS manual verification. Browser automation uses memory handles; separate Node tests use real temporary files.
- Two file writes are recoverable but not atomic. A prepared companion must be retained and interpreted by digest, not deleted as stale noise.
- Source-only reopening cannot reconstruct earlier stale-approval history.
- Sessions are in-memory and per server process. This is a single-user local tool, not a collaborative or multi-user service.
- No screen-reader certification, production packaging, installer, cross-browser support, public-hosting hardening, or native target-OS verification is claimed.
- Authenticated Sanity operations were neither needed nor executed. `plan:online` and `apply:draft` were not run.
- Build 04, Sanity synchronization, publication, approval certification, AI-assisted authoring, accounts, and hosting remain unimplemented.

## Recovery and transfer

The delivery includes a graphical-checkpoint increment and a complete Build 03 history bundle:

```sh
# Incremental graphical checkpoint; requires the foundation commit.
git bundle verify berrymark-studio-build03-graphical.bundle
git bundle list-heads berrymark-studio-build03-graphical.bundle

# Complete Build 03 branch history; requires accepted Build 02 main.
git bundle verify berrymark-studio-build03-complete.bundle
git bundle list-heads berrymark-studio-build03-complete.bundle
```

To recover the complete implementation in a repository that already contains accepted base `255cc53c08e38f77564792db9cce9e537d20f0a9`:

```sh
git fetch /path/to/berrymark-studio-build03-complete.bundle \
  feature/studio-content-block-authoring:feature/studio-content-block-authoring
git checkout feature/studio-content-block-authoring
git rev-parse HEAD
npm ci
npm test
BERRYMARK_CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

For a standalone clone, first recover accepted main from the existing repository or accepted Build 02 bundle, then fetch this complete Build 03 bundle. Git bundles with prerequisites intentionally do not duplicate the entire upstream repository. Compare the recovered HEAD with the exact SHA in the delivery report.

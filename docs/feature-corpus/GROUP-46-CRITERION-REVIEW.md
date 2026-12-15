# Group 46 criterion review

Reviewed 2026-11-11 against public `main` at `cc204079b836091a69330432a116dfd4bdad8a93` and draft PR [#33](https://github.com/smart-tinker/arkita/pull/33), application-code head `7bfe50b8daeea5e3a54971ad1a4885920273726d`; the criterion-ledger follow-up is `28ad225aca1bbd14eea2a1ef7d13c9312844b373`. The change in this report is documentation-only and does not change that application code.

This is a source and evidence map, not a release acceptance. The historical
2026-11-11 snapshot had 16 `acceptance-pending` criteria and empty
`closed_criteria`; the later A-EDITOR-022 review accepted one in renderer scope.
The current group has 8 accepted in their documented source/renderer scope and
8 `acceptance-pending`. Installed Windows/native acceptance remains `UNRUN`.

On application-code head `7bfe50b`, required Ubuntu/Windows CI and the aggregate gate passed in [run 42937444208](https://github.com/smart-tinker/arkita/actions/runs/42937444208); CodeQL passed in [run 42937444333](https://github.com/smart-tinker/arkita/actions/runs/42937444333), and Dependency Review passed in [run 42937444205](https://github.com/smart-tinker/arkita/actions/runs/42937444205). Extended CI [run 42937491020](https://github.com/smart-tinker/arkita/actions/runs/42937491020) passed on Ubuntu. Windows failed the maximum native inventory capacity test at `electron/test/directory-update.test.mjs:218`: the test captured its initial snapshot, then its disjoint update exceeded the configured 900,000 ms timeout. TAP reported 291 PASS, 0 assertion failures, 1 cancelled timeout, and 3 SKIP. This stress case remains unverified on this head; it is not evidence of a typical-model failure. The RC candidate includes a separate 1,500,000 ms allowance, but that does not change the result for this `main`-based PR head. The listed Actions runs have zero uploaded artifacts. Earlier on code head `8e04541`, the aggregate `node scripts/test.mjs`, the 469-file `node scripts/check-platform.mjs` check, `git diff --check`, and focused core/production-DOM regressions passed; those local results are not substituted for the current exact-head CI. A real-browser check was unavailable because Playwright is not installed. The packaged app was not installed and exercised by a user on `userVM`.

| Criterion | Current route and retained checks | Assessment / remaining work |
| --- | --- | --- |
| A-EDITOR-010 | `schemka-model-ui/src/demo.js`, `file-actions.js`; `test/file-actions.test.js` | Blank model with a first view and guarded replacement have implementation and regression coverage. Record the criterion-specific acceptance result against the reviewed candidate. |
| A-EDITOR-011 | `schemka-model-ui/src/catalog-tree.js`, `catalog-folders.js`; `test/catalog-tree.test.js`, `test/catalog-tree-app.test.js` | Typed catalogue route and tests exist. Criterion-level renderer acceptance is not recorded. |
| A-EDITOR-012 | `schemka-model-ui/src/catalog-folders.js`, `app.js`, `context-actions.js`; `test/context-actions.test.js`, `test/catalog-tree-app.test.js` | Added in PR #33: tree action creates an unplaced element using the current catalogue registry and supports folder placement. Focused tests and required CI passed on the code head; independent review and installed-user acceptance are pending. |
| A-EDITOR-013 | `schemka-model-ui/src/catalog-folders.js`, `schemka-model-core/src/native-v4-commands.js`; `test/catalog-tree-app.test.js`, `test/native-v4.test.js` | Tree catalog creation now offers compatible specialization profiles by base type and stores the profile application on the new model-only concept. The core command rejects unknown, non-specialization and incompatible profiles. Focused tests and the aggregate suite pass; real-browser/native criterion acceptance remains pending. |
| A-EDITOR-014 | `schemka-model-ui/src/catalog-tree.js`, `catalog-folders.js`; `test/catalog-folders.test.js`, `test/catalog-tree.test.js` | Folder hierarchy, create/edit, and cycle-safe placement routes exist. Criterion-level acceptance is not recorded. |
| A-EDITOR-015 | `schemka-model-ui/src/catalog-folders.js`, `catalog-selection.js`; `test/catalog-folders.test.js`, `test/catalog-selection-app.test.js`, `test/browser-context-drag.mjs` | Cut/paste and drag/drop routes have tests. Real packaged Windows interaction is not recorded. |
| A-EDITOR-016 | `schemka-model-core/src/store.js`, `schemka-model-ui/src/app.js`, `controller.js`; `test/core.test.js`, `test/concept-endpoints.test.js`, `test/catalog-tree-app.test.js` | Impact calculation, guarded delete and undo routes exist. Criterion-level acceptance is not recorded. |
| A-EDITOR-017 | `schemka-model-ui/src/rename.js`, `inline-editor.js`, `catalog-folders.js`; `test/rename.test.js`, `test/inline-editor.test.js`, `test/catalog-folders.test.js` | Identity-preserving rename routes exist for concepts and folders. Criterion-level acceptance is not recorded. |
| A-EDITOR-018 | `schemka-model-core/src/native-v4-commands.js`, `schemka-model-ui/src/catalog-folders.js`; `test/catalog-folders.test.js` | Independent concept duplication route exists. Verify the full source metadata/dependency bullets before acceptance. |
| A-EDITOR-019 | `schemka-model-core/src/store.js`, `schemka-model-ui/src/view-actions.js`; `test/duplicate-view.test.js`, `test/duplicate-order-app.test.js` | Shared concepts and independent view/drawing duplication have implementation and tests. Criterion-level acceptance is not recorded. |
| A-EDITOR-020 | `schemka-model-core/src/store.js`, `schemka-model-ui/src/catalog-folders.js`; `test/catalog-selection.test.js`, `test/catalog-folders.test.js` | Group type-change impact checks exist. Criterion-level acceptance of the complete affected graph remains unrecorded. |
| A-EDITOR-021 | `schemka-model-ui/src/object-properties.js`, `metadata-ui.js`, `app.js`; `test/object-properties-app.test.js`, `test/context-properties-app.test.js` | Tree/context inspector routes and explicit owner scope have tests. Criterion-level acceptance is not recorded. |
| A-EDITOR-022 | `schemka-model-ui/src/catalog-folders.js`; `test/unused-tree-app.test.js`, `test/browser-smoke.mjs` | Renderer scope accepted on the exact tested tree in merged PR #171; the two criterion bullets are recorded in program.json. Installed Windows/native acceptance remains `UNRUN`. |
| A-EDITOR-023 | `schemka-model-ui/src/catalog-selection.js`, `catalog-folders.js`; `test/catalog-selection.test.js`, `test/catalog-selection-app.test.js` | Linked tree/view selection routes have tests. Criterion-level acceptance is not recorded. |
| A-EDITOR-024 | `schemka-model-ui/src/catalog-folders.js`; `test/catalog-folders.test.js`, `test/catalog-tree-app.test.js` | Saved Chromium receipts in PR [#68](https://github.com/smart-tinker/arkita/pull/68) cover navigation, selection, and moved/deleted-folder recovery on historical main `3a4a58a`. Receipt hashes and scope are recorded below. Current-main renderer re-review and installed Windows/native acceptance remain UNRUN. |
| A-EDITOR-098 | `schemka-model-core/src/format.js`, `native-v4-commands.js`; `schemka-model-ui/src/metadata-ui.js`, `documentation-editor.js`, `visual-drawings.js`, `catalog-folders.js`; `test/context-properties-app.test.js`, `test/catalog-folders.test.js`, `test/catalog-tree-app.test.js` | PR #48 is merged in `main` as `62aa163`. Folder documentation and persisted child-label templates now have direct-edit, move, reopen, and bounded-render regressions. Required PR checks passed before merge. The source and CI evidence do not substitute for installed Windows acceptance; the criterion remains pending. |

## Result

The catalog route is substantially implemented, but group 46 is not complete. PR [#48](https://github.com/smart-tinker/arkita/pull/48) merged A-EDITOR-098 implementation into `main` as `62aa163`; its criterion remains acceptance-pending until installed Windows acceptance is recorded. A-EDITOR-013 now has a tested implementation route; it remains acceptance-pending until its criterion bullets receive scoped rendered results on the reviewed source. Other rows with implementation/test routes also stay pending until their criterion bullets receive scoped results; DOM/unit evidence is not native Windows acceptance. This report does not close issue #12, approve a release, or change the 0.7.1 RC scope.

## Exact-source refresh — 13 Nov 2026, 10:43 UTC

- Public `main` is `a8a145cbe903ba80d74afd20ab6e1cd8a590105b`. PR #33 is open and unmerged at `f1a406dce2ffa23bb4394d9197a2723f5cb59071`; it implements A-EDITOR-012/013.
- Required CI [run 43350873840](https://github.com/smart-tinker/arkita/actions/runs/43350873840) passed Ubuntu and Windows validation plus the gate. CodeQL [run 43350873897](https://github.com/smart-tinker/arkita/actions/runs/43350873897) and Dependency Review [run 43350873899](https://github.com/smart-tinker/arkita/actions/runs/43350873899) passed.
- Full Extended CI [run 43406746555](https://github.com/smart-tinker/arkita/actions/runs/43406746555) passed on the exact PR head. Windows completed 292/295 tests with 0 failures and 3 skips; Ubuntu completed 287/295 with 0 failures and 8 skips. `npm run check` passed on both runners with 469 JavaScript files.
- A-EDITOR-012/013 remain `acceptance-pending`; all 16 group-46 criteria remain pending, `closed_criteria` stays empty, issue #12 remains open, and installed-user Windows GUI acceptance is `UNRUN`. No independent GitHub review is recorded.

## Current exact-source refresh — 12 Nov 2026, 10:36 UTC

- Current `main`: `62aa1639752be2d4d345c97f4610e3673f0e5767`; PR #48 is merged.
- A-EDITOR-098 implementation and its direct edit/move/reopen/boundary tests are present. Required CI, CodeQL and Dependency Review passed on PR head `3e712412bb82a6c85359a9d8a99b297ef2ab79de`; post-merge CI `43201799027` is still running and CodeQL `43201799295` passed.
- All 16 group criteria remain `acceptance-pending`; `closed_criteria` remains empty. Installed Windows GUI acceptance is `UNRUN`.
- PR #33 implements A-EDITOR-012/013 and is being synchronized to the new main; its prior checks are not current-base evidence.

## Exact-source refresh — 11 Nov 2026, 08:13 UTC

- Public `main` is `a34b405408e5bc6fb5a501e770971aa441bc41bb`; PR #33 application
  code is at `d077c1542e40fecf7ee156211c1397022ccf8007`, refreshed on that base.
  The refreshed source map includes the intervening Electron, SVG validator,
  Windows timeout, and minimatch changes.
- Required Ubuntu/Windows CI and aggregate gate passed on the exact PR #33 head
  in [run 42983715968](https://github.com/smart-tinker/arkita/actions/runs/42983715968).
  CodeQL [42983715953](https://github.com/smart-tinker/arkita/actions/runs/42983715953)
  and Dependency Review
  [42983715948](https://github.com/smart-tinker/arkita/actions/runs/42983715948)
  also passed. Extended CI was not run on this exact head.
- A-EDITOR-012/013 implementation and tests remain scoped to PR #33; all 16
  criteria remain `acceptance-pending`, `closed_criteria` stays empty, and
  A-EDITOR-098 remains pending in draft PR #48. No independent review or
  installed-user Windows acceptance is recorded.


## A-EDITOR-024 evidence update (2026-11-27)

Current public `main` is [`9659f3ceff29dabdf9e09d1ab66ca893a07dfbbf`](https://github.com/smart-tinker/arkita/commit/9659f3ceff29dabdf9e09d1ab66ca893a07dfbbf), tree `36d0649aea1d8e0b19b0c04f1a1de68ac7dcbd3c`. Main CI [run 45926069910](https://github.com/smart-tinker/arkita/actions/runs/45926069910) and CodeQL [run 45926069967](https://github.com/smart-tinker/arkita/actions/runs/45926069967) passed on this SHA. These are source checks, not a new browser run.

The saved Chromium receipts in [PR #68](https://github.com/smart-tinker/arkita/pull/68) are scoped to historical public main `3a4a58afe154ab88cd8bcd4383d0d6b0fa47b40b`, tree `04d0cc509e93c19471182f00c4ec30553008e07f`:

- Selection/move/delete receipt SHA-256 `b33fb31cae36f45be88270111845e7e947b10594fd34508f84cd6b4ad7e1de69` (Chromium 158.0.8127.18): after switching models, the target Overview row was selected and the source marker ID was absent; moving/undoing and deleting the current folder used the nearest valid parent or section-root context.
- Navigation/bytes/history receipt SHA-256 `8ab3b1e9e8184714e724e2a242b9236ed42330d884702ce6d1e1484c3965ea08` (Chrome 157.0.8103.38): it records `A Parent / A Child`, Back, Home, and reset after loading Folder B. Exported bytes remained 1,769 bytes with SHA-256 `2039ffaf7ad94879b836cd6f68575ff6329a6bb450426557caf4083a79bb97ba`; history was unchanged.

GitHub compare from `3a4a58afe154ab88cd8bcd4383d0d6b0fa47b40b` to `9659f3ceff29dabdf9e09d1ab66ca893a07dfbbf` is 59 commits ahead with 26 changed paths. `catalog-folders.js`, `catalog-folders.test.js`, and `catalog-tree-app.test.js` are unchanged. `app.js` does have additional selection/visual refresh and inspector/contour changes, so the historical receipts are not represented as an exact-current-main Chromium run. This docs-only update did not rerun Chromium.

PR #8's checksum evidence remains tied to its historical snapshot; it retained no reproducible Chromium receipt and is not used as renderer evidence here. PRs #8 and #68 remain open drafts; this successor does not replace or close them pending independent verification.

All 16 group-46 records remain `acceptance-pending`, with empty `closed_criteria`; issue #12 remains open. This criterion's current-main renderer re-review and installed Windows/native acceptance remain `UNRUN`. No corpus status, exclusion, alias, order, or count was changed.


## Current-main evidence update — A-EDITOR-022 and PR #68 reconciliation — 28 Nov 2026

Current public `main` is [`344e8000138c7c118beda9aaa25e4de18b1ff855`](https://github.com/smart-tinker/arkita/commit/344e8000138c7c118beda9aaa25e4de18b1ff855), tree `56b0d6d414781063133f06e7f4953d42eab9ecbb`. PR [#171](https://github.com/smart-tinker/arkita/pull/171) merged the renderer regression on exact head `c902f557ccf44df5271461b23ae832e8332e55e3`; the merge tree is byte-for-byte the same Git tree as that tested head. The independent read-only review found the test covers both A-EDITOR-022 bullets:

- All-view use state across multiple element drawings and relationships; removing one use keeps the marker used, while removing the last use shows the unused marker.
- Add from the tree creates one occurrence, verified by Save Blob readback; Undo restores the marker and original model bytes.

Exact PR CI [46193431570](https://github.com/smart-tinker/arkita/actions/runs/46193431570), CodeQL [46193431571](https://github.com/smart-tinker/arkita/actions/runs/46193431571), and Dependency Review [46193431480](https://github.com/smart-tinker/arkita/actions/runs/46193431480) passed on the tested PR head. Post-merge main CI [46195686113](https://github.com/smart-tinker/arkita/actions/runs/46195686113) and CodeQL [46195686159](https://github.com/smart-tinker/arkita/actions/runs/46195686159) passed on the exact merge SHA. A-EDITOR-022 is accepted in renderer scope only; installed Windows/native acceptance remains `UNRUN`. Issue #12 stays open for its other 15 group-46 criteria.

### Historical PR #68 evidence — current-main disposition

PR #68's Chromium summaries/receipt hashes apply to historical main `3a4a58afe154ab88cd8bcd4383d0d6b0fa47b40b`; raw receipts were not available through GitHub for independent inspection. The exact-main transferability review supports only these scoped results, not full current acceptance:

| Criterion | Transferability finding | Current status |
| --- | --- | --- |
| A-EDITOR-012 | Tree creation route remains, but the reported scenario does not cover the complete type/placement/cancel criteria; relevant catalog code changed. | Pending |
| A-EDITOR-013 | The described specialization flow remains on unchanged relevant source paths; raw receipt and full current-main/native acceptance are unavailable. | Pending |
| A-EDITOR-014 | Reported docked-tree folder operations transfer; detached-catalog behavior is outside that receipt. | Pending |
| A-EDITOR-015 | Reported positive move/grouped-insert/cancel/no-op/Undo results transfer; required Windows drag/cut-paste and invalid-drop acceptance is unrun. | Pending |
| A-EDITOR-024 | Folder route code is unchanged, but app.js selection/detached-catalog integration changed since the receipt; current renderer behavior is not established. | Pending |
| A-EDITOR-098 | Child-label refresh result transfers; folder-owned documentation/properties and full template/inheritance scope are not established. | Pending |

This refresh supersedes neither the dated historical receipts nor the 2026-11-27 A-EDITOR-024 note; it records the current-main decision and keeps unsupported claims pending.

## A-EDITOR-010/011/012/016/018/019/098 — source review, 2026-12-15

Reviewed main `ca5459e5abd7d8b45c25667fa09b2bd1b333cd10`. PR #295 head `9877abd5ddcb853853a02773bbd9ffbe523bd9b2` and its merge have identical trees; [PR CI](https://github.com/smart-tinker/arkita/actions/runs/49487143569) passed. Its delta from the preceding main only changes automation paths. [Main CI](https://github.com/smart-tinker/arkita/actions/runs/49491145368) passed on the exact main SHA (Ubuntu, Windows and gate); [CodeQL](https://github.com/smart-tinker/arkita/actions/runs/49491145481) passed. The source and regression evidence below supports the two original clauses per criterion in source/renderer scope. Installed Windows/native acceptance remains UNRUN. No issue is closed by this review.

| Criterion | Evidence and boundary |
| --- | --- |
| A-EDITOR-010 | createProject allocates a project ID; createBlankModel creates one separately identified empty view. Guarded New tests cover confirmation, active view and Cancel/Close with unchanged bytes, dirty and both histories. `schemka-model-core/src/format.js`, `schemka-model-ui/test/file-actions.test.js`. |
| A-EDITOR-011 | catalogTreeIndex groups elements by notation family and relationships/views separately; the catalogue test checks one row per filed ID, section counts and view scope without changing bytes. `schemka-model-ui/src/catalog-tree.js`, `schemka-model-ui/test/catalog-tree-app.test.js`. |
| A-EDITOR-012 | Tree creation tests cover supported type selection, required name, Cancel without an orphan, creation without a view, folder placement and Undo. `schemka-model-ui/src/catalog-folders.js`, `schemka-model-ui/test/catalog-tree-app.test.js`. Historical [PR #33](https://github.com/smart-tinker/arkita/pull/33), [CI](https://github.com/smart-tinker/arkita/actions/runs/43411461037). |
| A-EDITOR-016 | Deletion preview tests distinguish equal names across views, relationships and drawings; Cancel preserves bytes, deletion targets the chosen ID, and Undo restores bytes. Core fixed-point tests check transitive relationship cleanup and graph restoration. `schemka-model-core/src/store.js`, `schemka-model-core/test/concept-endpoints.test.js`, `schemka-model-ui/test/delete-impact-app.test.js`. Historical [PR #69](https://github.com/smart-tinker/arkita/pull/69), [CI](https://github.com/smart-tinker/arkita/actions/runs/46202165157). |
| A-EDITOR-018 | The duplicate preview counts retained drawings/relations. Cancel is read-only; the copy has a fresh ID, type, documentation and properties, no moved drawings, and edits do not change the original. Undo restores bytes. `schemka-model-ui/src/catalog-folders.js`, `schemka-model-ui/test/catalog-folders.test.js`. Historical [PR #67](https://github.com/smart-tinker/arkita/pull/67), [CI](https://github.com/smart-tinker/arkita/actions/runs/46173500770). |
| A-EDITOR-019 | Core tests verify fresh view/drawing/connection IDs, remapped local endpoints, shared concepts, geometry and paint order; moving either layout leaves the other unchanged and shared renames affect both. The catalogue deletion test retains shared model objects; Undo restores bytes. `schemka-model-core/src/store.js`, `schemka-model-core/test/duplicate-view.test.js`, `schemka-model-ui/test/delete-impact-app.test.js`. Historical [PR #201](https://github.com/smart-tinker/arkita/pull/201), [CI](https://github.com/smart-tinker/arkita/actions/runs/48789168766). |
| A-EDITOR-098 | The folder-properties handler test roundtrips documentation on the folder. The catalogue test checks immediate-child templates without inheritance and moving a child with ID, name, documentation and properties preserved through reopen. These are JSDOM/source checks; a separate browser renderer scenario for folder properties was not run. `schemka-model-ui/src/catalog-folders.js`, `schemka-model-ui/test/context-properties-app.test.js`, `schemka-model-ui/test/catalog-tree-app.test.js`. Historical [PR #48](https://github.com/smart-tinker/arkita/pull/48), [CI](https://github.com/smart-tinker/arkita/actions/runs/43195998294). |

Group 46: 8 accepted in source/renderer scope, 8 acceptance-pending. A-EDITOR-022 retains its earlier evidence; A-EDITOR-023 remains pending for the separate #200 decision. Windows acceptance and all other records are unchanged. Issue #12 stays open.

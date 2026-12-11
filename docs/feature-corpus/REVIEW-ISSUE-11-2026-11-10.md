# Issue #11 — current evidence review

Reviewed repository: public `smart-tinker/arkita`, `main` at
`f648a7570ea29fea4ea5a4166e0c741d68191886` (2026-11-10). The source cards and
`coverage.json` retain their historical baseline; this report records the
current review without rewriting that history.

`npm test`, `npm run check`, Chromium renderer smoke, Windows NSIS build and
in-runner package smoke passed on that exact `main` SHA in
[CI run 42764693605](https://github.com/smart-tinker/arkita/actions/runs/42764693605).
This is source/runner evidence, not installed-Windows GUI acceptance. The
maximum native-inventory Extended CI case remains `UNVERIFIED` after its
900-second timeout in [run 42801101567](https://github.com/smart-tinker/arkita/actions/runs/42801101567).

| Criterion | Current implementation and test evidence | Assessment and remaining check |
| --- | --- | --- |
| A-EDITOR-001 | `package.json` declares `.arkita` file association; `electron/document-registry.mjs` parses launch paths; `electron/test/document-registry.test.mjs` and `electron/test/startup.test.mjs` cover argv, spaces, Cyrillic and startup delivery. | Source and runner checks present. Clean installed/portable association, uninstall, and model preservation remain Windows `UNRUN`. |
| A-EDITOR-003 | `schemka-model-ui/src/workspace-ui.js`; `schemka-model-ui/test/workspace-ui.test.js` covers pane order, resize, keyboard sizing, hide and stored widths. | Partial: layout and a detached palette exist, but general panes cannot detach/reattach. Windows second-monitor recovery is `UNRUN`. |
| A-EDITOR-004 | `schemka-model-ui/src/view-tabs.js`; `schemka-model-ui/test/view-tabs.test.js` covers ID deduplication, reorder, close without model deletion, selection/history, and bounded opening. | Code/tests cover tab lifecycle. Native switching and camera/selection continuity remain `UNRUN`. |
| A-EDITOR-005 | `electron/document-registry.mjs` gives each model its own window/session; `electron/test/document-registry.test.mjs` verifies identity reuse and separation of files with equal names and IDs. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-EDITOR-006 | `schemka-model-ui/src/controller.js`; `schemka-model-ui/test/controller.test.js` covers shared per-model undo/redo; `schemka-model-ui/test/workbench.test.js` covers physical shortcuts and text/IME boundaries. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-EDITOR-007 | `schemka-model-ui/src/project-session.js` and `file-actions.js`; `schemka-model-ui/test/file-actions.test.js` covers dirty, undo/redo, save acknowledgement, cancellation and failed writes. | Source/tests present. Visible dirty-state acceptance in the installed Windows app remains `UNRUN`. |
| A-EDITOR-041 | `schemka-model-ui/src/detached-palette.js`, `electron/palette-service.mjs`; `schemka-model-ui/test/palette-window.test.js` and `electron/test/palette-service.test.mjs` cover owner-bound detached palette actions and stale requests. | Source/tests present. Native detach, reattach and context switching remain `UNRUN`. |
| A-ADV-036 | `electron/document-registry.mjs` validates file identity before reuse/open; `electron/test/document-registry.test.mjs` covers invalid input, same identity and queued duplicate opens. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-ADV-037 | `schemka-model-ui/src/file-actions.js` routes one `.arkita` drop through `openDroppedFile`; `electron/preload.cjs` obtains its native path and `electron/main.mjs` calls the shared `documents.open` route. This PR adds renderer regressions for opened/focused/cancelled/error results and rejection of unsupported/multiple files. | Implementation was already in `main`; the corpus card saying “absent” is stale. New focused tests pass locally; native Windows drag/drop is `UNRUN`. |
| A-ADV-038 | `package.json` declares file association; `electron/main.mjs` handles `open-file` and second-instance argv; registry/startup tests cover paths with spaces/Cyrillic and duplicate identity. | Code/tests present. Windows Shell association, second activation and uninstall behavior remain `UNRUN`. |
| A-ADV-039 | `file-actions.js`, `electron/file-service.mjs`, and `electron/document-preferences.mjs`; file/session and preference tests cover acknowledged save, conflict, backup and recovery behavior. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-ADV-040 | Save As uses the same native file service; `electron/test/export-native-guard.test.mjs`, `electron/test/files.test.mjs`, and file-action tests cover guarded destination writes, retained source and readback. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-ADV-041 | `electron/window-guards.mjs`, `electron/main.mjs`, and `file-actions.js`; `electron/test/boundaries.test.mjs` and `schemka-model-ui/test/file-actions.test.js` cover close guard, active writes, save, discard and cancel paths. | Code/tests present. Native behavior was UNRUN in this historical review. See the [RC6 acceptance update](#2026-12-11--a-adv-041-installed-rc6). |
| A-ADV-042 | The document registry creates independent windows and rejects a second writer for the same identity; its tests cover equal-name/ID isolation and duplicate opens. | Native behavior was UNRUN in this historical review. See the [installed RC6 follow-up](#2026-12-11--six-additional-criteria-on-installed-rc6). |
| A-ADV-043 | `electron/print-service.mjs` creates a validated static print document; `electron/test/clipboard-print.test.mjs` covers native print/PDF options, tiling, cancellation and disposal. | Service and simulated Electron tests present. Actual Windows printer output, DPI and page clipping remain `UNRUN`. |
| A-ADV-150 | `schemka-model-ui/src/view-tabs.js`; `schemka-model-ui/test/view-tabs.test.js` covers no-auto-open, bounded opening, cancel and deduplication. | Guarded opening exists. Responsiveness and cancellation on a representative large model in installed Electron remain `UNRUN`; the maximum stress timeout is not a user-facing failure diagnosis. |
| A-ADV-151 | `electron/document-preferences.mjs`; `electron/test/document-preferences.test.mjs` covers previous readable version, rotation, opt-out persistence, restore, backup failure and external conflict. | Source/tests present. Installed Windows backup/restore acceptance remains `UNRUN`. |
| A-ADV-152 | `electron/document-preferences.mjs` and preload/main recent-file route; preference tests cover canonical distinct paths, configurable limit, disabled state and restart persistence. | Source/tests present. Native recent-menu reopening with Unicode paths remains `UNRUN`. |
| A-EXT-017 | `view-tabs.js` and `view-tabs.test.js` provide bounded, cancellable opening and avoid duplicate tabs. | Functional guard exists; no measured threshold/large-view responsiveness evidence in installed Electron. This performance criterion remains `UNRUN`. |

## Historical outcome (2026-11-10)

The source review found broad implementation and automated coverage already
present; older “absent” notes describe the historical baseline, not current
`main`. It found one concrete source gap in this group: general pane detachment
under A-EDITOR-003. Native multi-monitor behavior remains unverified. The
remaining material blocker for acceptance is native Windows verification. No criteria are marked
closed: `program.json` keeps all 19 as `acceptance-pending` with an empty
`closed_criteria` list until exact-source Windows evidence is reviewed.

The new A-ADV-037 tests are focused renderer-harness coverage only; they do not
claim native drag/drop acceptance. They pass locally (57/57). The full local
aggregate could not start: `npm` is unavailable in this environment, and direct
`node scripts/test.mjs` stops when two legacy test files cannot import missing
`jsdom`; dependencies were not installed. PR CI is the full-suite check for
this candidate. No application code, package, release tag or binary changed in
this review.

## 2026-12-11 — A-ADV-041 installed RC6

Both numbered clauses passed in the installed Windows app for #176. The package
was built from `76a567c808fe834e9a3c276cbca1e7ff73ece011` by
[Windows package run 48728352461](https://github.com/smart-tinker/arkita/actions/runs/48728352461). The
[installed QA receipt](https://github.com/smart-tinker/arkita/issues/176#issuecomment-7612488614)
records the installer SHA-256 on GitHub and userVM, and the results with an
isolated profile and synthetic models.

1. **Save, Discard and Cancel — PASS.** Stay (Cancel) retained the draft and
   both file hashes. Save and Close wrote the new Service and closed only its
   window. Reopen through Windows Open found the saved Service. Discard after
   a second edit closed the window while preserving both file hashes.
2. **Failed save and fresh reopen — PASS.** An external-modification error
   kept the window open with its draft and one history item. The external
   bytes and neighboring model were preserved. Reopening the saved model in
   the separate reopen step produced a clean document with zero history.

[PR #179 CI](https://github.com/smart-tinker/arkita/actions/runs/48725615372)
covered the native-dialog boundary regression on Ubuntu and Windows with
checkout `a57c7c7c97b6cef306fa9305bbad8af5c16339e7`, whose tree matches RC6.
Pending-operation and stale-document guard coverage is source-test evidence.

**Source portability.** Main includes the close fix from [PR #177](https://github.com/smart-tinker/arkita/pull/177), backported to RC6 in [PR #179](https://github.com/smart-tinker/arkita/pull/179). Main `75121735af30eb19b89c22c26a65a96b7bf833c5` retains the
RC6 file-action, leave-state, project-session, window-guard, document-registry
and file-service blobs. The `electron/main.mjs` and `electron/preload.cjs`
changes wire the detached catalog, including catalog cleanup on window close.
Installed acceptance applies to RC6. Installed main and wider #11 scenarios
remain UNRUN. Issue #11 stays open with its other 18 criteria pending.

## 2026-12-11 — six additional criteria on installed RC6

Independent review passed both clauses of each criterion below. Windows QA
used synthetic models in an isolated profile on installed RC6
`76a567c808fe834e9a3c276cbca1e7ff73ece011`. The
[package run 48728352461](https://github.com/smart-tinker/arkita/actions/runs/48728352461) produced installer SHA-256
`90461a88554c792b60e99228ef8c56db6a0cccdd4dc3a60e779e7cc519c542f5`.

| Criterion | Installed RC6 evidence |
| --- | --- |
| A-ADV-036 | The native Open picker rejected a malformed file while preserving the draft, history and original bytes. A case-equivalent path activated the same window and retained the draft without creating a second writer. |
| A-ADV-039 | First Save prompted for a path. Cancel retained the unbound dirty document and history. Retrying bound the exact written file, confirmed the saved revision and cleared dirty. Companion RC6 conflict and EBUSY scenarios preserved the in-memory draft and on-disk data, with the EBUSY recovery directory retained. |
| A-ADV-040 | Cancel kept the source binding. Successful Save As switched to a byte-identical copy. A sharing violation preserved the active path, draft, undo item and all file hashes. In the attached-fixture follow-up, the source and copy matched byte for byte, including the embedded SVG and its payload and IDs. A fresh process reopened the copy with its image annotation. |
| A-ADV-042 | Two same-name models with shared local IDs kept separate drafts, dirty state, paths and history. Saving A and Undo/Redo in B affected only their own documents. Discard closed only B and preserved A and both final file hashes. |
| A-EDITOR-005 | Two same-name models with shared local IDs kept distinct selections, confirmed through each window’s inspector. A draft started in A stayed in A after switching to B. Save, dirty close and final file bytes remained document-specific. |
| A-EDITOR-006 | History stayed with the active model. Ctrl+Z in a text field undid text only. A grouped create undid concept and occurrence together. Cancel and a no-op rename made no history entry and retained Redo. A new command cut the redo branch, and Undo restored the baseline. |

The A-ADV-039 external-write refusal also appears in the
[public #176 QA receipt](https://github.com/smart-tinker/arkita/issues/176#issuecomment-7612488614). The five retained scenario receipts
are identified by SHA-256 in the ledger.

**Main source review.** Main `dc51360429a38a9c186c17f32a638009ce2201f5` shares the RC6
document registry, file service, file actions, project session, window guards
and workbench blobs. Electron main and preload add detached-catalog wiring.
For A-ADV-039, `project-session.test.js` covers acknowledgments of older
snapshots and confirms that newer revisions stay dirty. The racing write
case was not injected on userVM.

**A-EDITOR-006 action names.** RC6 used generic captions. Localized Undo/Redo
feedback is covered by [main PR #92](https://github.com/smart-tinker/arkita/pull/92), merged as
`bf2171688e9d987b19187613ae92aa8e26febcdf`, and [PR CI 48642580296](https://github.com/smart-tinker/arkita/actions/runs/48642580296).
Native verification of localized feedback and other behavior on installed
main remains UNRUN.

Issue #11 stays open. With the previously accepted A-ADV-041, seven records
are accepted and 12 remain pending.

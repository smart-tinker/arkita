# Issue #19 — current evidence review

Reviewed 2026-11-15 against public `main` at
`3a4a58afe154ab88cd8bcd4383d0d6b0fa47b40b`. The issue’s `historical-group-53`
is the corpus key, not the public issue number. This review updates current
source/test routes and remaining evidence for the eight listed criteria; it
does not rewrite the historical source cards. The 2026-11-25 refresh below
accepts only the two numbered A-EDITOR-089 criteria against the merged source;
the other seven issue #19 records were acceptance-pending at that review.

## Findings as of the November 25 review

| Criterion | Current source/test evidence | Current result and remaining gate |
| --- | --- | --- |
| A-EDITOR-089 | `viewpoints.js`, `viewpoint-ui.js`; `viewpoints.test.js`, `viewpoint-ui.test.js`, `notation-viewpoints-app.test.js` cover binding, filtering, undo/redo and native serialization. | Both numbered criterion bullets are accepted against merged source and exact-main Extended CI, based on the Chromium receipt below. Physical disk save and installed Windows acceptance remain `UNRUN`. |
| A-EDITOR-090 | The catalog tree previously kept excluded objects reachable without distinguishing them from deleted objects. [PR #75](https://github.com/smart-tinker/arkita/pull/75), merged as `ea59a8fed5e5f56afb6601ece106dc825f1bc576`, adds a visible/accessibility marker and explains the disabled add action. On historical feature head `64b4c6ae43e5a842a00f4822f08bb28e18907ad9`, `catalog-tree-app.test.js` passed locally 12/12 after RED→GREEN. [CI run 43674034236](https://github.com/smart-tinker/arkita/actions/runs/43674034236) passed Ubuntu and Windows validation, Windows installer verification/install/launch, and the aggregate gate; CodeQL and Dependency Review also passed. | The fix is merged. Installed Windows/viewpoint acceptance remains `UNRUN`; keep the criterion open. |
| A-EDITOR-093 | `rename.js`, `documentation-editor.js`, `store.js`, and `customization-ui.js`; `documentation-editor.test.js`, core `documentation.test.js`, and customization tests cover concept ownership, exact multiline text, shared views, profile compatibility, and Undo. | Source/test routes exist; no new code gap established. Installed Windows acceptance of the combined workflow remains `UNRUN`. |
| A-EDITOR-095 | `current-catalog.js` defines the current relationship IDs; `format.js` stores type, label, properties, optional raw endpoint multiplicities, junction role and profile applications. `multiplicity.test.js` rejects legacy `accessType`. | The per-type semantic-field mapping to an authoritative ArchiMate 4 contract is not established by this source review. Do not infer conformance or reintroduce Archi 3.2 `accessType`/`directed`/`strength`; resolve the exact contract before changing the format. |
| A-ADV-021 | `customization-ui.js`, `customization.js`, `store.js`; `customization-ui.test.js` and `customization.test.js`. Usage counts are by concept ID. Same-name specializations with overlapping targets require an explicit separate-ID choice; disjoint targets can keep the same name. | Current code and regression routes exist. Installed Windows acceptance of creation, rename and counts remains `UNRUN`. |
| A-ADV-022 | The inspector offers compatible profiles; core validation checks definition, target type and values. `customization-ui.test.js`, `customization.test.js`, and `native-v4.test.js` cover application, persistence and Undo. | Current code and regression routes exist under Arkita’s profile contract. Installed Windows acceptance remains `UNRUN`; this is not a claim of equivalence to Archi’s specialization semantics. |
| A-ADV-023 | `customization-ui.js` has an explicit detach-all-and-delete confirmation listing affected concept IDs, stating which profile values are removed, preserving base concepts/relationships and promising one Undo. `customization-ui.test.js` covers cancel and exact Undo. | The former “no bulk preview” description is stale. Current source/test routes exist; native Windows confirmation/cancel/Undo acceptance remains `UNRUN`. |
| A-ADV-024 | Profile image assets are stored and validated by `customization.js`/`format.js`; `visual-drawings.js` renders inherited icons while preserving local image overrides. `customization-ui.test.js` and `visual-drawings.test.js` cover selection, inheritance, override and used-asset protection. | The former “absent” description is stale. Current source/test routes exist; native Windows rendering and save/reopen acceptance remain `UNRUN`. |

## Renderer evidence refresh — 2026-11-25

The existing renderer scenarios used source
`3a4a58afe154ab88cd8bcd4383d0d6b0fa47b40b`. Extended CI evidence applies to
`fe1245a3d61612b15b78270e9f49fe9dc6467988`. A source comparison through
`0eb989fe37bbe7c25fd38c11059c8409b02b7b5e` found the `setViewpoint` command
unchanged. The store and viewpoint UI files have changed since the historical
checks. The Chromium results below apply to the recorded scenario source.

| Criterion | Evidence and provenance | Renderer result and boundary |
| --- | --- | --- |
| A-ADV-021 | The existing coordinator handoff summarizes independent Chromium QA on `3a4a58af`; no raw scenario receipt was available to this update. | Reported PASS: same-name specializations with overlapping targets require an explicit separate-ID choice; usage is counted by concept ID, not drawings. The installed Windows workflow remains `UNRUN`. |
| A-ADV-022 | Same handoff summary and source continuity above; the raw scenario receipt was not available to this update. | Reported PASS: a compatible application with explicit `false` appeared in both views, while an incompatible profile could not be applied. The installed Windows workflow remains `UNRUN`; no Archi equivalence is claimed. |
| A-ADV-023 | Same handoff summary and source continuity above; the raw scenario receipt was not available to this update. | Reported PASS: preview listed the affected concept, Cancel preserved bytes, bulk removal kept base concepts and relationships, and one Undo restored the definition and applications. Saved bytes matched before deletion, after Undo, and after open/save. Native confirmation, Cancel and Undo remain `UNRUN`. |
| A-EDITOR-089 | Saved Chromium receipt on source `3a4a58af`; receipt SHA-256 `9c2ebc05cfc107b51ceb6ed91ac2e12c9f5b402e047bed0466a04c973e3bc25d`. Synthetic fixture SHA-256 `88d0ff7749ab0af993da70489f576817e82fffbbd840894b86183062cb5ea070` (7,568 bytes). | PASS in Chromium for both numbered bullets: an unknown viewpoint was rejected without changing selection, dirty state or Undo; “Без viewpoint · ручной вид” was distinct. Unbinding changed only `view.viewpointId`, keeping occurrences, connections, images and geometry unchanged, and produced a 7,502-byte Blob. Undo restored state and bytes exactly. Merged bootstrap PR [#1](https://github.com/smart-tinker/arkita/pull/1), commit `bc4b413b052bf1fff43ed2d9c9022b67681eb3e7`, contains the inspected code; exact-main [Extended CI run 45178717375](https://github.com/smart-tinker/arkita/actions/runs/45178717375) passed on `fe1245a3`. Physical disk save and installed Windows acceptance remain `UNRUN`. |

## Evidence boundary for the November 25 review

The source and test files listed above were inspected; this documentation change
does not rerun them. The A-ADV-021/022/023 renderer observations above are
reported from the existing coordinator handoff, not backed here by raw receipts;
they are not new independent verification in this update. The A-EDITOR-089
receipt records Blob export and Undo, not a physical file save. The locally
executed 12/12 catalog-tree result and CI run apply only to PR #75’s exact
commit. Runner install/launch smoke is not installed user acceptance. In the
eight issue #19 records, A-EDITOR-089 is accepted for its two numbered bullets;
the other seven remain `acceptance-pending`. Windows acceptance remains
`unrun`. Issue #19 and the parent corpus issue #9 stay open.

The registry retains historical group 53 in `issues.profiles` and the criterion
`issue` fields. Public issue #19 tracks the group. A-EDITOR-089 links to this
report through `implementation_ledger`.
`validation.json` contains the updated `program.json` SHA-256.

No application code, version, release, tag, workflow or permission was changed.

## Installed Windows RC8 — 2026-12-11

Installed source `2cf2ba8859e05a5a330f0ca713a1d33065878fea` was built by
[Windows RC package 48786949267](https://github.com/smart-tinker/arkita/actions/runs/48786949267). The installed ASAR SHA-256
was `8cc09cefbda2857db7dca381bfa0ee2179094cce484078bc9c04c98c9727fdd6`.
The scenario used an isolated profile and a synthetic model. Receipt SHA-256
`b618b16803cb666b6a8e672b16cda3d1c5f001ca3ea396186ea311dda5b5ffbb`.

| Criterion | Numbered clause results on RC8 |
| --- | --- |
| A-ADV-021 | **1 PASS with the 0.7.1 edit check below.** A same-name profile with the same target required explicit confirmation to obtain a separate ID. Renaming retained that ID, and restoring the conflicting name without consent was rejected. The later missing-target creation check was rejected with no change to the model or history. The creation check is now included in the independent evidence review. Standard UI does not offer unknown type IDs. **2 PASS.** Two drawings of one concept counted as one application. |
| A-ADV-022 | **1 PASS.** The inspector offered no matching profile for an incompatible Device. **2 PASS.** Both drawings reflected the shared concept application. Save, detach, one Undo and reopen retained the assignment. |
| A-ADV-023 | **1 PASS.** Ordinary Delete refused and named the affected concept. Explicit detach-and-delete removed only the definition and its application, preserving base concepts and relationships. **2 PASS.** Cancel preserved state and history. One Undo restored the definition, application and an own String value. Before/after Undo saves matched at 8,541 bytes without the own value and 8,653 bytes with it. |

The byte comparisons and parsed model entries were checked from the saved
synthetic files. The 8,653-byte before/after SHA-256 was
`c3e4dbf709e2847ea4d2308053df4e6ac346ea355dff89846880784c67d3f5cc`.
The post-removal parsed model matched the baseline. Both clauses of A-ADV-022
and A-ADV-023 passed independent scoped RC8 QA.

### Applicability to main

At main `9f27fabd0dda5ee3c2b2a44a2850bc2bbade212b`, the manager/inspector, typed fields, core profile
validator, native-v4 codec and focused core/UI tests match RC8. The store
retains the create/update guards, shared concept application and delete
reference guard. The UI retains the draft validation and commits explicit
detach-and-delete as one snapshot for one Undo. The changed native-v4 command
routing adds adjacent creation/resource operations, and the app changes include
inspector layout and localized history labels. Installed main remains UNRUN.
[Main manager and inspector](https://github.com/smart-tinker/arkita/blob/9f27fabd0dda5ee3c2b2a44a2850bc2bbade212b/schemka-model-ui/src/customization-ui.js)
· [Core profile validation](https://github.com/smart-tinker/arkita/blob/9f27fabd0dda5ee3c2b2a44a2850bc2bbade212b/schemka-model-core/src/customization.js).

The group now has four accepted records (A-EDITOR-089 and A-ADV-021/022/023)
and four pending. Windows PASS applies to the listed installed RC8 and 0.7.1
scenarios.
Issue #19 remains open.

### A-ADV-021 edit guard on installed 0.7.1

Installed source `4244773aa68b1358a538e600dafed78d97557361` came from
[Windows package 48800697638](https://github.com/smart-tinker/arkita/actions/runs/48800697638). The installed ASAR SHA-256
was `b1d911af7fd403a33be95b0bf3cc914ee5eeaa075db0a4b347be49c5c3a20122`.
In a renamed RC8 synthetic copy, editing an unused specialization while
clearing its only concrete target was rejected. Cancel preserved the ID, name,
ApplicationComponent target, zero uses, clean state, zero history and active
view. The file stayed at 8,923 bytes, SHA-256
`b9ee2d0f0d6a06f93f1817f1d3a742b9344cdd6e374cdebf0e2cdc5b32ca9541`.
Receipt SHA-256 `5e4d8ef6bc5a603fe5e3fe559573f8acb04620db3d76c8f5a1647fd5c27b1b95`.

[Independent review](https://github.com/smart-tinker/arkita/issues/19#issuecomment-7628712113) covered both clauses across the installed RC8
and 0.7.1 scenarios. The manager and concrete-target validator match those
packages at main `162ebb9ad3161ddcb48c030490849d6714a68d76`. The overlap confirmation is the local authoring
policy for a normalized matching name and overlapping targets. Arbitrary
unknown type IDs are checked in core and cannot be entered through the standard
manager UI. Installed main remains UNRUN.

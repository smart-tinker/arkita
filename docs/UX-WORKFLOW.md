# UX Workflow

This workflow applies to changes to Arkita's interface and shared UX contracts. Keep the change proportional to the task; a small correction does not need a redesign process.

## 1. Establish the current contract

Before proposing UI behavior, read [`AGENTS.md`](../AGENTS.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), [`README.md`](../README.md), the issue's linked domain contract, [`PRODUCT.md`](../PRODUCT.md), and [`DESIGN.md`](../DESIGN.md). Check the current issue, related PRs, and exact base/head rather than relying on an older screenshot or PR description.

Use the project's Impeccable skill for context and the specific reference that fits the request. Choose the mode for the requested surface; record it only in a task-specific brief. Follow existing product decisions over generic heuristics. For UI code changes, read the skill's `reference/craft-floor.md` immediately before editing. Do not repair unrelated documentation drift as a side effect.

UX contract changes belong on the designated `chore/ux-design-process` branch and in a separately reviewed docs PR. Keep application changes in their assigned feature branch/PR. If a required contract is unavailable, record that blocker before doing dependent UI work.

## 2. Define the observable task

Write down the user, entry point, expected result, and the states that matter: keyboard and pointer input, focus, selection, empty or busy state, invalid input, cancellation, stale work, and failure. Include only the states relevant to the issue.

Separate confirmed behavior from requirements and assumptions. If an interaction changes model data, state which records, views, references, file bytes, and history may change. Do not invent a model or format contract; resolve uncertainty with the owning role before implementation.

## 3. Make the smallest complete change

Reuse current DOM/SVG components, CSS tokens, commands, and interaction patterns. Keep the change within the assigned issue and version scope. For a reported bug, establish a regression that fails for the stated reason, then make the smallest fix. For a new interaction, define its acceptance scenarios first and cover its observable behavior in the existing test layers.

Preserve stable IDs, cross-view references, model bytes, and Undo/Redo semantics unless the issue explicitly changes them. Test cancellation, invalid input, stale responses, and repeated actions where applicable. Use synthetic fixtures; do not copy private models or credentials into the repository.

## 4. Verify each layer separately

Run the focused and aggregate checks defined in [`CONTRIBUTING.md`](../CONTRIBUTING.md) through the repository's normal GitHub Actions. For `pull_request`, record the PR head, base, and actual checked-out merge SHA; for `workflow_dispatch`, record the selected branch commit and verify the run checked that commit. Do not run tests or builds in a local checkout. Report the tested commit(s), workflow, result, and any limitation.

| Evidence layer | What it can establish | What it does not establish |
| --- | --- | --- |
| Source tests and static checks | Covered logic and repository-level regressions | Rendered interaction or native platform behavior |
| Real renderer/browser check | Visual and interactive behavior in that renderer | Packaged Electron or installed Windows behavior |
| Packaged build and runner install/launch | Package construction and runner smoke | User installation, display setup, or complete native acceptance |
| Installed Windows/userVM acceptance | Only the exact installed scenarios actually exercised | Untested criteria or unrelated changes |

Extended CI (full `npm test`, including capacity tests) is needed only when the issue/acceptance plan or review requests it; run it by `workflow_dispatch` on the feature branch at the exact head or the PR label `extended-ci`, and record the checked SHA (a scheduled run on another SHA is not evidence).

Use `PASS`, `FAIL`, `UNRUN`, `INVALID`, or `BLOCKED` for each relevant acceptance row. A skipped or unavailable check is not a pass. Keep implementation, test, merge, publication, and acceptance statuses separate.

## 5. Deliver and review

Use one focused PR for the assigned scope and open it as a draft. Mark it ready for independent review when the implementation and required exact-SHA checks are ready. Its body should state the base and head, changed paths, evidence links, remaining `UNRUN` checks, and data or platform limits. Obtain independent review on the exact head. A ready or merged PR does not by itself complete a program criterion or authorize a release.

## Routes for current UI work

### #61 — A-EDITOR-003: detached model tree and palette

Start from the live [issue #11](https://github.com/smart-tinker/arkita/issues/11) and [PR #61](https://github.com/smart-tinker/arkita/pull/61); read their current exact refs and acceptance notes. Keep the owner window authoritative for the model, selection, history, and file operations. Review the detached-window snapshot and document/revision/view-bound command boundary, plus detach, dock, resize, close, and recovery behavior. Record source/renderer checks separately from installed Windows multi-monitor and DPI acceptance. Do not treat CI or PR status as acceptance of A-EDITOR-003.

### #126 — A-EDITOR-057: create an element and relationship from a connector

Start from [issue #126](https://github.com/smart-tinker/arkita/issues/126) and its direction-choice dependency [#104](https://github.com/smart-tinker/arkita/pull/104). Preserve the existing connector-to-existing-endpoint path. Cover both element-first and relationship-first choice orders and the correct endpoint direction; require the active verified profile to allow the ordered pair. Reuse the existing visible-container and placement rules. Confirm at an empty point or valid container; the pointer path retains the selected point/container, and the keyboard path remains operable without dragging through the existing keyboard activation and free-slot placement. Confirm one transaction creates the semantic element, occurrence, relationship, and connection, and that one Undo/Redo removes/restores the full change. Cancel, invalid, or stale input must leave model bytes and history unchanged. Keep the file format unchanged and report installed Windows acceptance separately; the parent criterion remains open until its own acceptance is complete.

### #264 — A-EDITOR-003: detach and recover the canvas pane

The workspace shell has three primary panes: the model tree/catalog, `.canvas-panel`, and the palette. The tree and palette already detach and dock under #61; their implementation stays out of scope. The only remaining detach unit is the complete `.canvas-panel`, including view tabs, toolbar and controls, diagram, and in-pane overlays. Application dialogs outside that pane remain owned by the model window.

- **Pointer and keyboard:** provide named “Отделить полотно” and “Вернуть полотно” actions in the canvas controls and меню «Вид» окна-владельца. Pointer activation and Enter/Space invoke the same actions; detaching never depends on dragging. On detach, move focus to the active canvas in the child; on return, restore it to the initiating control or the canvas fallback. The owner-menu return remains available if the child is off-screen.
- **Move and resize:** use the native window title bar and borders; on Windows, the standard system-menu Move/Size commands are the keyboard route. Verify this in the installed application.
- **Owner and state:** the model owner remains authoritative. Bind child commands to the current document, revision, and view. Across detach, resize, return, and display recovery, preserve the active view, selection, current zoom and pan, and the open state and context of in-pane controls and overlays (including the minimap and model analysis); do not refit or reset the canvas. Dialogs opened from the detached canvas are presented by the owner and return focus to the originating pane. These window changes affect workspace presentation only; model bytes, dirty state, and history stay unchanged.
- **Recovery and minimum size:** store detached bounds in workspace preferences. After display removal or metrics changes, move the child into the primary display's visible work area; clamp saved bounds on restore. Keep the owner-menu return action available throughout. Use 760 × 540 (the existing owner-window minimum) as the normal detached-canvas minimum. If the actual work area is smaller, never force the child off-screen: size it to the available work area and keep return plus core commands reachable through the compact layout or scrolling; if that cannot be maintained, reattach to the owner and explain why. Verify the normal and constrained cases in the installed application.
- **Acceptance:** exercise pointer and keyboard detach/return, move/resize, selection and data preservation, secondary-display removal, and minimum size with a synthetic model in the exact installed Windows application. Source and renderer checks are separate evidence and cannot establish this native acceptance.

Keep #214's detached-palette rendering out of this route, do not rework #61, and do not change #11 or the corpus ledger.

### Context hints: passive local help

Hints use the installed catalogue and model text locally. Selecting an object never runs scripts or grants content access to the desktop bridge. Canvas instructions use the closed Markdown renderer: raw HTML and external addresses remain text, and no remote content is fetched. The Hints preference disables the panel, including automatic instruction display; re-enabling restores access to local help offline.

Explicit link actions in properties and the documentation editor are separate from hints and follow their own URL and permission checks. An unavailable external address must not prevent inspection or local help.

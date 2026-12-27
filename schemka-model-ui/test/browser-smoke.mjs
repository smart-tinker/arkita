import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/index.js';
import { generateHtmlReport } from '../../schemka-model-io/src/report.js';
import { readTemplate } from '../../schemka-model-io/src/templates.js';
import { EXAMPLE_AUTOMATION } from '../../schemka-model-io/src/automation.js';
import { openFileDialog } from './browser-files.mjs';

class BlockedError extends Error {}

function canvasFixture() {
  const store = createStore(createProject('Canvas browser smoke'));
  const run = command => store.execute(command, store.revision).created;
  const { viewId } = run({ type: 'createView', name: 'Canvas' });
  const block = run({
    type: 'createVisualNode', viewId, kind: 'note', name: 'Instruction block', text: 'Card',
    instruction: '**Purpose**\n\n<script>window.canvasPwned = true</script>',
    bounds: { x: 40, y: 40, width: 220, height: 120 }
  }).visualNodeId;
  const target = run({
    type: 'createVisualNode', viewId, kind: 'group', name: 'Target',
    bounds: { x: 440, y: 40, width: 220, height: 120 }
  }).visualNodeId;
  const sourceConnector = run({
    type: 'createVisualConnector', viewId, name: 'Source label',
    properties: [{ key: 'owner', value: 'Team A' }],
    source: { kind: 'visualNode', id: block }, target: { kind: 'visualNode', id: target },
    style: { labelTemplate: '${name} · ${property:owner}' }
  }).visualConnectorId;
  const compatibleNode = run({
    type: 'createVisualNode', viewId, kind: 'group', name: 'Compatible target',
    bounds: { x: 440, y: 340, width: 220, height: 120 }
  }).visualNodeId;
  const compatibleConnector = run({
    type: 'createVisualConnector', viewId, name: 'Another line',
    source: { kind: 'visualNode', id: target }, target: { kind: 'visualNode', id: compatibleNode },
    routePoints: [], style: {}
  }).visualConnectorId;
  return { block, target, sourceConnector, compatibleConnector, bytes: Buffer.from(serializeProjectFile(store.snapshot)) };
}

function connectionDetailsFixture() {
  const store = createStore(createProject('Synthetic connection details'));
  const execute = command => store.execute(command, store.revision).created;
  const { viewId } = execute({ type: 'createView', name: 'Same-name endpoints' });
  const endpointName = 'Одинаковый компонент с длинным названием для различения концов '.repeat(2).trim();
  const relationshipLabel = 'Передача длинного описания данных между равными по имени компонентами '.repeat(2).trim();
  const source = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: endpointName, bounds: { x: 40, y: 120, width: 210, height: 90 } });
  const target = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: endpointName, bounds: { x: 560, y: 120, width: 210, height: 90 } });
  const relation = execute({ type: 'createRelationshipAndConnection', viewId, relationshipType: 'Flow', label: relationshipLabel, source: { kind: 'occurrence', id: source.occurrenceId }, target: { kind: 'occurrence', id: target.occurrenceId }, routePoints: [{ kind: 'bend', point: { x: 330, y: 240 } }] });
  const comparisonSource = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: 'Comparison source', bounds: { x: 40, y: 420, width: 210, height: 90 } });
  const comparisonTarget = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: 'Comparison target', bounds: { x: 560, y: 420, width: 210, height: 90 } });
  const comparison = execute({ type: 'createRelationshipAndConnection', viewId, relationshipType: 'Flow', label: 'Сравнительная связь', source: { kind: 'occurrence', id: comparisonSource.occurrenceId }, target: { kind: 'occurrence', id: comparisonTarget.occurrenceId } });
  const view = store.snapshot.views.find(entry => entry.view.id === viewId);
  const connection = view.connections.find(item => item.relationshipId === relation.relationshipId);
  const comparisonConnection = view.connections.find(item => item.relationshipId === comparison.relationshipId);
  assert.ok(connection, 'synthetic Flow connection is present');
  return {
    bytes: Buffer.from(serializeProjectFile(store.snapshot)), viewId, connectionId: connection.id, comparisonConnectionId: comparisonConnection.id, relationshipId: relation.relationshipId,
    endpointName, relationshipLabel, sourceElementId: source.elementId, sourceOccurrenceId: source.occurrenceId,
    targetElementId: target.elementId, targetOccurrenceId: target.occurrenceId
  };
}

async function verifyConnectionDetails(browser, url) {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  let settingsPage = null;
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    const fixture = connectionDetailsFixture();
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    settingsPage = await context.newPage();
    settingsPage.setDefaultTimeout(10_000);
    settingsPage.on('pageerror', error => errors.push('settings page: ' + error.message));
    settingsPage.on('console', message => { if (message.type() === 'error') errors.push('settings page: ' + message.text()); });
    await settingsPage.goto(url);
    await settingsPage.locator('#canvas .node').first().waitFor();
    await page.bringToFront();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'connection-details.arkita', mimeType: 'application/json', buffer: fixture.bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    const connection = page.locator(`#canvas [data-kind="connection"][data-id="${fixture.connectionId}"]`);
    await connection.waitFor({ state: 'visible' });
    const focusByKeyboard = async (target, description) => {
      await page.locator('#canvas').focus();
      for (let index = 0; index < 12; index++) {
        await page.keyboard.press('Tab');
        if (await target.evaluate(element => element === document.activeElement)) return;
      }
      assert.fail('Keyboard Tab did not reach ' + description);
    };
    const details = await connection.getAttribute('aria-label');
    assert.ok(details, 'connection exposes its complete accessible label');
    assert.ok(details.includes('Flow') && details.includes(fixture.relationshipLabel), 'full relationship type and long label are accessible');
    assert.ok(details.includes(fixture.endpointName), 'the same endpoint name is shown in full');
    for (const id of [fixture.sourceElementId, fixture.sourceOccurrenceId, fixture.targetElementId, fixture.targetOccurrenceId, fixture.relationshipId, fixture.connectionId]) {
      assert.ok(details.includes(id), `details distinguish endpoint/connection identity ${id}`);
    }
    assert.match(details, /Направление: источник → цель/);
    assert.match(details, /штриховая линия; маркер у источника — нет, у цели — закрытый наконечник/);
    assert.match(details, /нормативная допустимость не оценивалась/);
    assert.ok(!details.includes('…'), 'accessible details are not shortened');
    const tooltip = page.locator('#connection-details-tooltip');
    const readState = () => page.evaluate(() => ({
      dirty: document.querySelector('#file-state').dataset.dirty,
      history: document.querySelector('#history-state').textContent,
      undoDisabled: document.querySelector('#undo').disabled,
      redoDisabled: document.querySelector('#redo').disabled,
      selected: [...document.querySelectorAll('#canvas [aria-pressed="true"]')].map(item => `${item.dataset.kind}:${item.dataset.id}`).sort()
    }));
    const baseline = await readState();
    assert.equal(baseline.dirty, 'false');
    assert.equal(baseline.undoDisabled, true); assert.equal(baseline.redoDisabled, true);
    const pointerTarget = await connection.locator('.hit').evaluate(path => {
      const middle = path.getPointAtLength(path.getTotalLength() / 2);
      const point = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM());
      const group = path.closest('.connection[data-kind="connection"]');
      return { x: point.x, y: point.y, hitsConnection: document.elementFromPoint(point.x, point.y)?.closest('.connection[data-kind="connection"]') === group };
    });
    assert.equal(pointerTarget.hitsConnection, true, 'pointer coordinates hit the actual connection stroke');
    await page.mouse.move(pointerTarget.x, pointerTarget.y);
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), details, 'pointer hover shows the complete, same-name endpoint explanation');
    assert.equal(await connection.getAttribute('aria-pressed'), 'false', 'hover does not select or edit the connection');
    await page.mouse.move(1, 1);
    await tooltip.waitFor({ state: 'hidden' });
    await focusByKeyboard(connection, 'connection ' + fixture.connectionId);
    assert.equal(await connection.evaluate(item => item.matches(':focus-visible')), true, 'keyboard Tab focuses the actual connection');
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), details, 'keyboard focus shows the complete endpoint explanation');
    assert.deepEqual(await readState(), baseline, 'hover and keyboard focus preserve dirty, history, selection and model state');

    await page.keyboard.press('Enter');
    assert.equal(await connection.getAttribute('aria-pressed'), 'true', 'Enter selects the focused semantic connection');
    let selectedBaseline = await readState();
    assert.deepEqual(selectedBaseline.selected, ['connection:' + fixture.connectionId]);
    const comparison = page.locator('#canvas [data-kind="connection"][data-id="' + fixture.comparisonConnectionId + '"]');
    assert.equal(await comparison.getAttribute('aria-pressed'), 'false');
    await page.getByText('Правка', { exact: true }).click();
    await page.locator('[data-command="inspector-button"]').click();
    await page.locator('#inspector-panel').waitFor({ state: 'visible' });
    const layoutToggle = page.locator('#layout-edit-toggle');
    const advancedInspector = page.locator('#inspector-content details.inspector-advanced');
    const advancedInspectorSummary = advancedInspector.locator(':scope > summary');
    assert.equal(await advancedInspectorSummary.textContent(), 'Дополнительно', 'geometry controls are in the existing advanced inspector section');
    if (!await advancedInspector.evaluate(element => element.open)) await advancedInspectorSummary.click();
    await layoutToggle.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#stored-geometry').isChecked(), true, 'the synthetic bend uses the existing stored-route setting');
    await layoutToggle.click();
    assert.equal(await layoutToggle.getAttribute('aria-pressed'), 'true');
    const bendHandle = page.locator('#canvas .layout-handle[data-layout-kind="bend"]');
    await bendHandle.waitFor({ state: 'visible' });
    const ensureLayoutInspector = async () => {
      await page.bringToFront();
      const panel = page.locator('#inspector-panel');
      if (!await panel.isVisible()) {
        const trigger = page.locator('[data-command="inspector-button"]');
        const group = page.locator('.app-menu').filter({ has: trigger });
        const summary = group.locator(':scope > summary');
        if (!await group.evaluate(element => element.open)) await summary.click();
        await trigger.click();
      }
      await panel.waitFor({ state: 'visible' });
      if (!await advancedInspector.evaluate(element => element.open)) await advancedInspectorSummary.click();
      await layoutToggle.waitFor({ state: 'visible' });
    };
    const readLayoutUi = async () => page.evaluate(() => {
      const panel = document.querySelector('#inspector-panel');
      const toggle = document.querySelector('#layout-edit-toggle');
      const bends = [...document.querySelectorAll('#canvas .layout-handle[data-layout-kind="bend"]')];
      return {
        inspectorVisible: Boolean(panel?.getClientRects().length),
        toggleVisible: Boolean(toggle?.getClientRects().length),
        layoutMode: toggle?.getAttribute('aria-pressed') ?? 'missing',
        bendCount: bends.length,
        bendVisible: bends.some(item => item.getClientRects().length > 0),
        dirty: document.querySelector('#file-state')?.dataset.dirty ?? 'missing',
        undoDisabled: document.querySelector('#undo')?.disabled ?? null,
        redoDisabled: document.querySelector('#redo')?.disabled ?? null
      };
    });

    const openSelectionEffectSetting = async () => {
      const trigger = page.locator('#preferences-button');
      const group = page.locator('.app-menu').filter({ has: trigger });
      const summary = group.locator(':scope > summary');
      assert.equal(await summary.textContent(), 'Вид');
      if (!await group.evaluate(element => element.open)) await summary.click();
      await trigger.click();
      const dialog = page.locator('#preferences-dialog');
      const checkbox = dialog.locator('#preferences-behavior-selectionEffect');
      await dialog.waitFor({ state: 'visible' });
      const section = checkbox.locator('xpath=ancestor::details[1]');
      if (!await section.evaluate(element => element.open)) await section.locator(':scope > summary').click();
      return { dialog, checkbox };
    };
    const setSelectionEffect = async value => {
      const { dialog, checkbox } = await openSelectionEffectSetting();
      await checkbox.setChecked(value);
      await dialog.locator('#preferences-apply').click();
      await dialog.waitFor({ state: 'hidden' });
    };
    const exportSvg = async () => {
      await openFileDialog(page);
      const section = page.locator('#svg-export');
      if (!await section.evaluate(element => element.open)) await section.locator(':scope > summary').click();
      const pendingSvg = page.waitForEvent('download');
      await page.locator('#download-svg').click();
      const text = await readFile(await (await pendingSvg).path(), 'utf8');
      await page.locator('#file-dialog [data-close]').click();
      const exported = new JSDOM(text, { contentType: 'image/svg+xml' });
      const document = exported.window.document;
      assert.equal(document.querySelector('parsererror'), null, 'selection-effect export is valid SVG');
      assert.equal(document.querySelector('[aria-pressed], [data-selection-effect], [data-layout-kind], .selected, .layout-handle'), null, 'export omits editor selection and bend handles');
      assert.doesNotMatch(text, /<filter\b|drop-shadow/i, 'export omits the optional selection shadow');
      assert.ok(text.includes(fixture.relationshipLabel) && text.includes('Сравнительная связь'), 'export retains both semantic connections');
      exported.window.close();
      return text;
    };
    const titlesInSvg = text => {
      const exported = new JSDOM(text, { contentType: 'image/svg+xml' });
      const titles = [...exported.window.document.querySelectorAll('title')].map(item => item.textContent).sort();
      exported.window.close();
      return titles;
    };
    const liveTitleTexts = async () => (await page.locator('#canvas title').allTextContents()).sort();
    const openCanvasTooltipsSetting = async (targetPage = page) => {
      await targetPage.bringToFront();
      const trigger = targetPage.locator('#preferences-button');
      const group = targetPage.locator('.app-menu').filter({ has: trigger });
      const summary = group.locator(':scope > summary');
      await summary.focus();
      if (!await group.evaluate(element => element.open)) await targetPage.keyboard.press('Enter');
      await trigger.focus();
      await targetPage.keyboard.press('Enter');
      const dialog = targetPage.locator('#preferences-dialog');
      const checkbox = dialog.locator('#preferences-display-canvasTooltips');
      await dialog.waitFor({ state: 'visible' });
      const section = checkbox.locator('xpath=ancestor::details[1]');
      if (!await section.evaluate(element => element.open)) {
        await section.locator(':scope > summary').focus();
        await targetPage.keyboard.press('Enter');
      }
      return { dialog, checkbox };
    };
    const setCanvasTooltips = async (value, { targetPage = page, expectActiveTooltip = false } = {}) => {
      const { dialog, checkbox } = await openCanvasTooltipsSetting(targetPage);
      if (await checkbox.isChecked() !== value) {
        await checkbox.focus();
        await targetPage.keyboard.press('Space');
      }
      await dialog.locator('#preferences-apply').focus();
      if (expectActiveTooltip) assert.equal(await tooltip.isVisible(), true, 'the primary page keeps its live hover description through keyboard navigation to the peer page Apply button');
      await targetPage.keyboard.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      if (!value) {
        await page.waitForFunction(() => document.querySelector('#canvas')?.querySelectorAll('title').length === 0);
        await tooltip.waitFor({ state: 'hidden' });
      }
    };
    const saveModelBytes = async () => {
      await openFileDialog(page);
      const pending = page.waitForEvent('download');
      await page.locator('#save-project').click();
      const bytes = Buffer.from(await readFile(await (await pending).path()));
      await page.locator('#file-dialog [data-close]').click();
      return bytes;
    };
    const originalTooltipSvg = await exportSvg();
    const enabledTitleTexts = titlesInSvg(originalTooltipSvg);
    const liveTitleTextsBefore = await liveTitleTexts();
    assert.ok(enabledTitleTexts.length > 0, 'the synthetic diagram has SVG titles to preserve');
    await page.bringToFront();
    await page.mouse.move(pointerTarget.x, pointerTarget.y);
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), details, 'the default setting keeps the complete pointer description');
    const settingBaseline = await readState();
    // The same-window preferences modal clears its own hover on entry. Use the peer same-origin renderer's public UI to test live storage adoption without moving the primary pointer.
    await setCanvasTooltips(false, { targetPage: settingsPage, expectActiveTooltip: true });
    assert.equal(await tooltip.isHidden(), true, 'turning hover descriptions off hides an already open tooltip without moving the pointer');
    assert.deepEqual(await readState(), settingBaseline, 'changing only the tooltip preference preserves selection and history');
    assert.equal(await connection.getAttribute('aria-label'), details, 'turning tooltips off preserves the complete accessible label');
    assert.deepEqual(await liveTitleTexts(), [], 'off removes native SVG titles from the live canvas');
    assert.deepEqual(await page.locator('#canvas [data-hover-title]').evaluateAll(items => items.map(item => item.dataset.hoverTitle).sort()), liveTitleTextsBefore, 'renderer-only title storage retains every live SVG title');
    assert.equal((await readState()).dirty, 'false', 'the tooltip preference leaves the model clean before route editing');
    await page.bringToFront();
    await bendHandle.waitFor({ state: 'visible' });
    const beforeDragUi = await readLayoutUi();
    assert.equal(beforeDragUi.inspectorVisible, false, `the existing layout mode has closed its inspector before route drag: ${JSON.stringify(beforeDragUi)}`);
    assert.equal(beforeDragUi.toggleVisible, false, `the route toggle remains hidden while layout mode stays active: ${JSON.stringify(beforeDragUi)}`);
    assert.equal(beforeDragUi.layoutMode, 'true', `route-edit mode remains active after hover descriptions are disabled: ${JSON.stringify(beforeDragUi)}`);
    assert.equal(beforeDragUi.bendVisible, true, `the stored bend remains draggable with tooltips disabled: ${JSON.stringify(beforeDragUi)}`);
    assert.equal(beforeDragUi.dirty, 'false', `route drag starts from a clean fixture: ${JSON.stringify(beforeDragUi)}`);
    const beforeDrag = Buffer.from(fixture.bytes);
    const bend = await bendHandle.boundingBox();
    assert.ok(bend, 'the selected connection has a draggable stored route bend while hover descriptions are disabled');
    await page.mouse.move(bend.x + bend.width / 2, bend.y + bend.height / 2);
    await page.mouse.down();
    await page.mouse.move(bend.x + bend.width / 2 + 34, bend.y + bend.height / 2 + 22, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#file-state').dataset.dirty === 'true');
    await ensureLayoutInspector();
    const afterDragUi = await readLayoutUi();
    assert.equal(afterDragUi.inspectorVisible, true, `the inspector is open only to exit route-edit mode before Save: ${JSON.stringify(afterDragUi)}`);
    assert.equal(afterDragUi.layoutMode, 'true', `the drag preserves layout-edit mode until the normal toggle is used: ${JSON.stringify(afterDragUi)}`);
    assert.equal(afterDragUi.bendVisible, true, `the dragged route remains visible before Undo: ${JSON.stringify(afterDragUi)}`);
    await layoutToggle.click();
    await page.locator('#inspector-panel').waitFor({ state: 'hidden' });
    const afterLayoutExitUi = await readLayoutUi();
    assert.equal(afterLayoutExitUi.inspectorVisible, false, `the route toggle closes the inspector through the normal UI path: ${JSON.stringify(afterLayoutExitUi)}`);
    assert.equal(afterLayoutExitUi.layoutMode, 'false', `route-edit mode exits before Save: ${JSON.stringify(afterLayoutExitUi)}`);
    assert.equal(afterLayoutExitUi.bendVisible, false, `layout handles disappear after route-edit mode exits: ${JSON.stringify(afterLayoutExitUi)}`);
    const afterDrag = await saveModelBytes();
    assert.notDeepEqual(afterDrag, beforeDrag, 'dragging the route changes serialized model bytes while hover descriptions are disabled');
    await page.locator('#undo').click();
    await page.waitForFunction(() => document.querySelector('#file-state').dataset.dirty === 'true');
    const afterUndo = await saveModelBytes();
    assert.deepEqual(afterUndo, fixture.bytes, 'Undo restores the exact original fixture bytes after the route drag');
    await saveModelBytes();
    await page.waitForFunction(() => document.querySelector('#file-state').dataset.dirty === 'false');
    selectedBaseline = await readState();
    await settingsPage.close();
    settingsPage = null;
    const svgWhileDisabled = await exportSvg();
    assert.deepEqual(titlesInSvg(svgWhileDisabled), enabledTitleTexts, 'SVG export restores the same complete title set while live hover is disabled');
    assert.equal(svgWhileDisabled, originalTooltipSvg, 'the tooltip preference leaves exported artwork unchanged');
    assert.deepEqual(await readState(), selectedBaseline, 'SVG title restoration and export preserve the post-Undo selection and history state');

    const occurrence = page.locator(`#canvas [data-kind="occurrence"][data-id="${fixture.sourceOccurrenceId}"]`);
    const occurrenceDetails = await occurrence.getAttribute('aria-label');
    assert.ok(occurrenceDetails && occurrenceDetails.includes(fixture.endpointName), 'the object exposes its full accessible description');
    const occurrencePoint = await occurrence.evaluate(item => {
      const shape = item.querySelector('.node-box') || item;
      const box = shape.getBoundingClientRect();
      const x = box.left + box.width / 2, y = box.top + box.height / 2;
      return { x, y, hitsOccurrence: document.elementFromPoint(x, y)?.closest('[data-kind="occurrence"]') === item };
    });
    assert.equal(occurrencePoint.hitsOccurrence, true, 'pointer coordinates hit the actual object');
    await page.locator('#canvas').focus();
    await page.mouse.move(pointerTarget.x, pointerTarget.y);
    await tooltip.waitFor({ state: 'hidden' });
    await page.mouse.click(pointerTarget.x, pointerTarget.y);
    assert.equal(await tooltip.isHidden(), true, 'clicking a connection with the pointer does not show a tooltip while disabled');
    await page.mouse.move(occurrencePoint.x, occurrencePoint.y);
    await tooltip.waitFor({ state: 'hidden' });
    await page.mouse.click(occurrencePoint.x, occurrencePoint.y);
    assert.equal(await tooltip.isHidden(), true, 'hovering and clicking an object do not show a tooltip while disabled');
    assert.deepEqual(await liveTitleTexts(), [], 'pointer interaction does not recreate SVG titles while disabled');

    await focusByKeyboard(connection, 'the disabled connection description');
    assert.equal(await connection.evaluate(item => item.matches(':focus-visible')), true, 'the connection remains visibly keyboard focused while tooltips are disabled');
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), details, 'keyboard focus retains the complete connection description while disabled');
    await focusByKeyboard(occurrence, 'the disabled object description');
    assert.equal(await occurrence.evaluate(item => item.matches(':focus-visible')), true, 'the object remains visibly keyboard focused while tooltips are disabled');
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), occurrenceDetails, 'keyboard focus shows the complete object description while disabled');

    await focusByKeyboard(connection, 'the selected connection before restoring hover descriptions');
    await page.keyboard.press('Enter');
    assert.equal(await connection.getAttribute('aria-pressed'), 'true', 'the relationship is selected before restoring hover descriptions');
    selectedBaseline = await readState();
    const beforeEnable = await readState();
    await setCanvasTooltips(true);
    assert.deepEqual(await readState(), beforeEnable, 'enabling hover descriptions preserves selection and history');
    assert.deepEqual(await liveTitleTexts(), liveTitleTextsBefore, 'turning hover descriptions back on restores native SVG titles');
    await page.mouse.move(pointerTarget.x, pointerTarget.y);
    await tooltip.waitFor({ state: 'visible' });
    assert.equal(await tooltip.textContent(), details, 'the pointer description returns when the setting is enabled');
    assert.equal(await exportSvg(), originalTooltipSvg, 'restoring hover descriptions leaves the complete SVG export byte-for-byte unchanged');
    await ensureLayoutInspector();
    if (await layoutToggle.getAttribute('aria-pressed') !== 'true') await layoutToggle.click();
    assert.equal(await layoutToggle.getAttribute('aria-pressed'), 'true', 'layout edit mode is available for the existing bend-focus theme checks');
    await bendHandle.waitFor({ state: 'visible' });
    assert.deepEqual(await readState(), selectedBaseline, 'reopening layout controls leaves the post-Undo model and history unchanged');
    const themeControl = page.locator('#theme-mode');
    for (const theme of ['light', 'dark']) {
      await themeControl.selectOption(theme);
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      let enabledSvg = null, selectedStroke = null;
      for (const enabled of [true, false]) {
        await setSelectionEffect(enabled);
        assert.equal(await page.locator('#canvas').getAttribute('data-selection-effect'), String(enabled));
        await focusByKeyboard(connection, 'the selected connection');
        assert.equal(await connection.evaluate(item => item.matches(':focus-visible')), true, theme + ': connection retains keyboard focus');
        assert.equal(await connection.getAttribute('aria-pressed'), 'true', theme + ': focused connection remains selected');
        const selectedPaint = await connection.locator('.line').evaluate(line => {
          const style = getComputedStyle(line);
          return { stroke: style.stroke, width: style.strokeWidth, filter: style.filter };
        });
        const comparisonPaint = await comparison.locator('.line').evaluate(line => {
          const style = getComputedStyle(line);
          return { stroke: style.stroke, width: style.strokeWidth, filter: style.filter };
        });
        assert.notEqual(selectedPaint.stroke, comparisonPaint.stroke, theme + ': selected line remains identifiable');
        assert.ok(parseFloat(selectedPaint.width) > parseFloat(comparisonPaint.width), theme + ': selected line remains thicker without the effect');
        assert.equal(comparisonPaint.filter, 'none', theme + ': the comparison line has no selection effect');
        assert.equal(selectedPaint.filter === 'none', !enabled, theme + ': only the preference controls the selected line shadow');
        const baseStroke = { stroke: selectedPaint.stroke, width: selectedPaint.width };
        if (selectedStroke) assert.deepEqual(baseStroke, selectedStroke, theme + ': turning the effect off preserves the selected keyboard-focus stroke');
        selectedStroke = baseStroke;

        if (!enabled) {
          await focusByKeyboard(bendHandle, 'the selected connection bend handle');
          assert.equal(await bendHandle.evaluate(item => item.matches(':focus-visible')), true, theme + ': bend handle is keyboard focusable');
          const marker = await bendHandle.locator('.layout-handle-mark').evaluate(item => {
            const style = getComputedStyle(item);
            return { fill: style.fill, stroke: style.stroke, width: style.strokeWidth };
          });
          assert.notEqual(marker.fill, 'none');
          assert.notEqual(marker.stroke, 'none');
          assert.ok(parseFloat(marker.width) >= 3, theme + ': focused bend point stays visibly outlined');
        }
        const svg = await exportSvg();
        if (enabled) enabledSvg = svg;
        else assert.equal(svg, enabledSvg, theme + ': the preference does not change exported artwork');
        assert.deepEqual(await readState(), selectedBaseline, theme + ': preference and export preserve selection, dirty state and history');
      }
    }
    await ensureLayoutInspector();
    const beforePersistLayoutExit = await readLayoutUi();
    assert.equal(beforePersistLayoutExit.layoutMode, 'true', `layout edit mode remains active through both theme bend-focus checks: ${JSON.stringify(beforePersistLayoutExit)}`);
    await layoutToggle.click();
    await page.locator('#inspector-panel').waitFor({ state: 'hidden' });
    const afterPersistLayoutExit = await readLayoutUi();
    assert.equal(afterPersistLayoutExit.inspectorVisible, false, `the route toggle closes the inspector through the normal UI path: ${JSON.stringify(afterPersistLayoutExit)}`);
    assert.equal(afterPersistLayoutExit.layoutMode, 'false', `layout edit mode exits before persistence Save: ${JSON.stringify(afterPersistLayoutExit)}`);
    assert.deepEqual(await readState(), selectedBaseline, 'exiting layout edit mode preserves selection and history');

    const persistenceTitleTexts = titlesInSvg(await exportSvg());
    const beforePersist = await readState();
    await setCanvasTooltips(false);
    assert.deepEqual(await readState(), beforePersist, 'persisting the disabled hover setting preserves selection and history');
    assert.deepEqual(titlesInSvg(await exportSvg()), persistenceTitleTexts, 'turning hover descriptions off preserves exported SVG titles');
    assert.deepEqual(await saveModelBytes(), fixture.bytes, 'preference changes preserve exact model bytes');
    assert.deepEqual(await readState(), beforePersist, 'ordinary Save leaves selection and history unchanged');

    await page.reload();
    await page.locator('#canvas').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#canvas').getAttribute('data-selection-effect'), 'false', 'the existing preference persists through reload');
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'connection-details-after-reload.arkita', mimeType: 'application/json', buffer: fixture.bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    const restoredConnection = page.locator(`#canvas [data-kind="connection"][data-id="${fixture.connectionId}"]`);
    await restoredConnection.waitFor({ state: 'visible' });
    assert.equal(await restoredConnection.getAttribute('aria-label'), details, 'reloading and reinstalling the fixture preserves the complete accessible description');
    assert.deepEqual(await page.locator('#canvas title').allTextContents(), [], 'the disabled preference remains applied to the reloaded fixture');
    const restoredPointer = await restoredConnection.locator('.hit').evaluate(path => {
      const middle = path.getPointAtLength(path.getTotalLength() / 2);
      const point = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM());
      return { x: point.x, y: point.y };
    });
    await page.mouse.move(restoredPointer.x, restoredPointer.y);
    await tooltip.waitFor({ state: 'hidden' });
    const { dialog: restoredSettings, checkbox: restoredTooltips } = await openCanvasTooltipsSetting();
    assert.equal(await restoredTooltips.isChecked(), false, 'the disabled hover preference is restored from local storage');
    await restoredSettings.getByRole('button', { name: 'Отмена' }).focus();
    await page.keyboard.press('Enter');
    await restoredSettings.waitFor({ state: 'hidden' });
    const restoredSvg = await exportSvg();
    assert.deepEqual(titlesInSvg(restoredSvg), persistenceTitleTexts, 'SVG export after reload retains the original fixture title set');
    const { dialog: restoredEffectSettings, checkbox: restoredEffect } = await openSelectionEffectSetting();
    assert.equal(await restoredEffect.isChecked(), false, 'the existing selection-effect preference also persists through reload');
    await restoredEffectSettings.getByRole('button', { name: 'Отмена' }).click();
    await restoredEffectSettings.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, [], 'connection description and route scenarios produce no renderer errors');
} finally {
      if (settingsPage && !settingsPage.isClosed()) await settingsPage.close();
      await context.close();
    }
}
async function setStatusBar(page, value) {
  const trigger = page.locator('#preferences-button');
  const group = page.locator('.app-menu').filter({ has: trigger });
  const summary = group.locator(':scope > summary');
  assert.equal(await summary.textContent(), 'Вид');
  if (!(await group.evaluate(element => element.open))) await summary.click();
  await trigger.click();
  const dialog = page.locator('#preferences-dialog'), checkbox = dialog.locator('#preferences-display-statusBar');
  await dialog.waitFor({ state: 'visible' });
  const section = dialog.locator('details').filter({ has: page.locator('#preferences-display-statusBar') });
  if (!(await section.evaluate(element => element.open))) await section.locator(':scope > summary').click();
  await checkbox.setChecked(value);
  await dialog.locator('#preferences-apply').click(); await dialog.waitFor({ state: 'hidden' });
}

async function verifyOfflineContextHints(browser, url) {
  const store = createStore(createProject('Synthetic offline hints'));
  const run = command => store.execute(command, store.revision).created;
  const { viewId } = run({ type: 'createView', name: 'Local view' });
  const address = 'https://unavailable.invalid/help';
  const documentationText = `Local <img src="${address}"> <script>window.hintsPwned=true</script> ${address}`;
  const { occurrenceId } = run({ type: 'createElementAndOccurrence', viewId, elementType: 'Role',
    name: 'Offline role', documentation: documentationText,
    bounds: { x: 40, y: 40, width: 220, height: 120 } });
  const bytes = Buffer.from(serializeProjectFile(store.snapshot));
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const context = page.context(), external = [], requests = [], navigations = [], popups = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const origin = new URL(url).origin;
  let offline = false;
  const menu = async (heading, command) => {
    const item = page.locator(`[data-command="${command}"]`);
    const group = page.locator('.app-menu').filter({ has: item }), summary = group.locator(':scope > summary');
    assert.equal(await summary.textContent(), heading);
    if (!(await group.evaluate(element => element.open))) await summary.click();
    await item.click();
  };
  const setHints = async value => {
    const trigger = page.locator('#preferences-button');
    const group = page.locator('.app-menu').filter({ has: trigger });
    const summary = group.locator(':scope > summary');
    assert.equal(await summary.textContent(), 'Вид');
    if (!(await group.evaluate(element => element.open))) await summary.click();
    await trigger.click();
    const dialog = page.locator('#preferences-dialog'), checkbox = dialog.locator('#preferences-display-hints');
    await dialog.waitFor({ state: 'visible' });
    const section = dialog.locator('details').filter({ has: page.locator('#preferences-display-hints') });
    if (!(await section.evaluate(element => element.open))) await section.locator(':scope > summary').click();
    await checkbox.setChecked(value);
    await dialog.locator('#preferences-apply').click(); await dialog.waitFor({ state: 'hidden' });
  };
  try {
    await context.route('**/*', route => {
      const target = route.request().url();
      if (new URL(target).origin !== origin) { external.push(target); return route.abort(); }
      return route.continue();
    });
    page.on('request', request => { if (offline && /^https?:/.test(request.url())) requests.push(request.url()); });
    page.on('framenavigated', frame => { if (offline) navigations.push(frame.url()); });
    context.on('page', popup => { if (offline) popups.push(popup); });
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'offline-hints.arkita', mimeType: 'application/json', buffer: bytes });
    await page.locator('#load-project').click(); await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    const history = await page.locator('#history-state').textContent(), location = page.url();
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    offline = true; await context.setOffline(true);
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    const drawing = page.locator(`#canvas [data-kind="occurrence"][data-id="${occurrenceId}"]`);
    await drawing.focus(); await page.keyboard.press('Enter');
    assert.equal(await drawing.getAttribute('aria-pressed'), 'true');
    await menu('Справка', 'context-hints-toggle');
    await page.locator('#context-hints-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#context-hints-title').evaluate(element => element === document.activeElement), true);
    assert.ok((await page.locator('#context-hints-description').textContent()).trim());
    const documentation = page.locator('#context-hints-documentation');
    assert.equal(await documentation.textContent(), documentationText);
    assert.equal(await page.locator('#context-hints-panel a, #context-hints-panel script, #context-hints-panel img, #context-hints-panel iframe').count(), 0);
    assert.equal(await page.evaluate(() => window.hintsPwned), undefined);
    await setHints(false);
    await page.locator('#context-hints-panel').waitFor({ state: 'hidden' });
    await menu('Справка', 'context-hints-toggle');
    assert.equal(await page.locator('#context-hints-panel').isVisible(), false, 'disabled hints stay closed offline');
    await setHints(true);
    await menu('Справка', 'context-hints-toggle');
    await page.locator('#context-hints-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#context-hints-documentation').textContent(), documentationText);
    await menu('Правка', 'inspector-button');
    await page.locator('#inspector-panel').waitFor({ state: 'visible' });
    assert.ok((await page.locator('#inspector-content').textContent()).includes('Offline role'));
    await page.locator('#inspector-close').click(); await page.locator('#inspector-panel').waitFor({ state: 'hidden' });
    await openFileDialog(page);
    const pending = page.waitForEvent('download'); await page.locator('#save-project').click();
    const download = await pending, saved = await readFile(await download.path());
    assert.deepEqual(saved, bytes, 'offline Save preserves exact model bytes');
    await page.locator('#file-dialog [data-close]').click();
    assert.equal(page.url(), location);
    assert.equal(await page.locator('#history-state').textContent(), history);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.deepEqual(external, [], 'no external requests during loading or offline help');
    assert.deepEqual(requests, [], 'offline help and inspector make no HTTP requests');
    assert.deepEqual(navigations, [], 'offline help does not navigate');
    assert.deepEqual(popups, [], 'offline help does not open a window');
    assert.deepEqual(errors, [], 'offline help and inspector report no page or console errors');
  } finally {
    await context.setOffline(false);
    await page.close();
  }
}

function fragmentClipboardFixture() {
  const store = createStore(createProject('Synthetic fragment clipboard'));
  const execute = command => store.execute(command, store.revision).created;
  const { viewId: sourceViewId } = execute({ type: 'createView', name: 'Fragment source' });
  const { viewId: targetViewId } = execute({ type: 'createView', name: 'Paste target' });
  const service = execute({ type: 'createElementAndOccurrence', viewId: sourceViewId, elementType: 'ApplicationComponent', name: 'Shared service', bounds: { x: 80, y: 80, width: 180, height: 80 } });
  const repeatedService = execute({ type: 'addOccurrence', viewId: sourceViewId, concept: { kind: 'element', id: service.elementId }, bounds: { x: 80, y: 220, width: 180, height: 80 } });
  const customer = execute({ type: 'createElementAndOccurrence', viewId: sourceViewId, elementType: 'ApplicationComponent', name: 'Customer', bounds: { x: 420, y: 150, width: 180, height: 80 } });
  const relation = execute({ type: 'createRelationshipAndConnection', viewId: sourceViewId, relationshipType: 'Association', label: 'serves', source: { kind: 'occurrence', id: service.occurrenceId }, target: { kind: 'occurrence', id: customer.occurrenceId } });
  const existing = execute({ type: 'addOccurrence', viewId: targetViewId, concept: { kind: 'element', id: service.elementId }, bounds: { x: 800, y: 100, width: 180, height: 80 } });
  return {
    bytes: Buffer.from(serializeProjectFile(store.snapshot)), sourceViewId, targetViewId,
    sourceOccurrenceIds: [service.occurrenceId, repeatedService.occurrenceId, customer.occurrenceId],
    serviceElementId: service.elementId, customerElementId: customer.elementId,
    relationshipId: relation.relationshipId, connectionId: relation.connectionId,
    existingTargetOccurrenceId: existing.occurrenceId
  };
}

async function verifyFragmentClipboard(browser, url) {
  const fixture = fragmentClipboardFixture(), before = deserializeProjectFile(fixture.bytes);
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  const viewFor = (state, id) => state.views.find(entry => entry.view.id === id);
  const sorted = values => values.slice().sort();
  const selectedIds = () => page.locator('#canvas .selected[data-kind]').evaluateAll(items => items.map(item => `${item.dataset.kind}:${item.dataset.id}`).sort());
  const editCommand = async id => {
    const command = page.locator(`[data-command="${id}"]`), menu = page.locator('.app-menu').filter({ has: command });
    const summary = menu.locator(':scope > summary');
    if (!(await menu.evaluate(item => item.open))) await summary.click();
    await command.waitFor({ state: 'visible' });
    await page.waitForFunction(id => {
      const visible = document.querySelector(`.app-menu[open] [data-command="${id}"]`), source = document.getElementById(id);
      return visible && source && visible.disabled === source.disabled;
    }, id);
    assert.equal(await command.isEnabled(), true, `Edit command ${id} is enabled for this step`);
    await command.click();
  };
  const saveBytes = async () => {
    await openFileDialog(page);
    const pending = page.waitForEvent('download');
    await page.locator('#save-project').click();
    const download = await pending;
    assert.equal(await download.failure(), null, 'browser download completed');
    const bytes = await readFile(await download.path());
    await page.locator('#file-dialog [data-close]').click();
    return bytes;
  };
  try {
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'fragment-clipboard.arkita', mimeType: 'application/json', buffer: fixture.bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    await page.waitForFunction(name => document.querySelector('#project-name')?.textContent === name, 'Synthetic fragment clipboard');
    assert.deepEqual(await saveBytes(), fixture.bytes, 'loading the synthetic two-view clipboard fixture preserves its exact baseline bytes');

    await page.locator('#open-all-views').click();
    const openViews = page.locator('#open-views-dialog');
    await openViews.waitFor({ state: 'visible' });
    await openViews.locator('[data-confirm]').click();
    await openViews.waitFor({ state: 'hidden' });
    const sourceTab = page.locator(`#tab-${fixture.sourceViewId}`), targetTab = page.locator(`#tab-${fixture.targetViewId}`);
    await sourceTab.waitFor({ state: 'visible' });
    await targetTab.waitFor({ state: 'visible' });
    await sourceTab.click();
    const sourceDrawings = fixture.sourceOccurrenceIds.map(id => page.locator(`#canvas [data-kind="occurrence"][data-id="${id}"]`));
    for (const drawing of sourceDrawings) await drawing.waitFor({ state: 'visible' });
    await sourceDrawings[0].click();
    for (const drawing of sourceDrawings.slice(1)) await drawing.click({ modifiers: ['Shift'] });
    assert.deepEqual(await selectedIds(), sorted(fixture.sourceOccurrenceIds.map(id => `occurrence:${id}`)), 'real pointer and Shift-click select the three intended source drawings');
    await editCommand('fragment-copy');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'Copy does not dirty the model');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'Copy does not create model history');

    await targetTab.click();
    await editCommand('fragment-paste-reuse');
    assert.equal(await page.locator('#undo').isDisabled(), false, 'reuse is one undoable model action');
    assert.equal(await page.locator('#redo').isDisabled(), true);
    const reusedBytes = await saveBytes(), reused = deserializeProjectFile(reusedBytes);
    const sourceBefore = viewFor(before, fixture.sourceViewId), targetBefore = viewFor(before, fixture.targetViewId);
    const reusedSource = viewFor(reused, fixture.sourceViewId), reusedTarget = viewFor(reused, fixture.targetViewId);
    assert.deepEqual(reusedSource, sourceBefore, 'reuse leaves the source view unchanged');
    assert.deepEqual(reused.elements, before.elements, 'reuse retains the model concept set and IDs');
    assert.deepEqual(reused.relationships, before.relationships, 'reuse retains the relationship set and IDs');
    assert.equal(reusedTarget.occurrences.length, targetBefore.occurrences.length + 3);
    assert.deepEqual(reusedTarget.occurrences.find(item => item.id === fixture.existingTargetOccurrenceId), targetBefore.occurrences[0], 'the target’s preexisting shared concept drawing is preserved');
    const reusedDrawings = reusedTarget.occurrences.filter(item => item.id !== fixture.existingTargetOccurrenceId);
    const originalOccurrenceIds = new Set(before.views.flatMap(entry => entry.occurrences.map(item => item.id)));
    assert.equal(reusedDrawings.length, 3);
    assert.ok(reusedDrawings.every(item => !originalOccurrenceIds.has(item.id)), 'reuse allocates fresh occurrence IDs');
    assert.equal(reusedDrawings.filter(item => item.concept.id === fixture.serviceElementId).length, 2, 'both selected service drawings reuse one existing concept');
    assert.equal(reusedDrawings.filter(item => item.concept.id === fixture.customerElementId).length, 1);
    assert.deepEqual(sorted([...new Set(reusedDrawings.map(item => item.concept.id))]), sorted([fixture.serviceElementId, fixture.customerElementId]));
    assert.equal(reusedTarget.connections.length, 1);
    const reusedConnection = reusedTarget.connections[0];
    assert.equal(reusedConnection.relationshipId, fixture.relationshipId, 'reuse retains the exact relationship identity');
    assert.notEqual(reusedConnection.id, fixture.connectionId, 'reuse creates a new view connection identity');
    assert.ok(reusedDrawings.some(item => item.id === reusedConnection.source.id) && reusedDrawings.some(item => item.id === reusedConnection.target.id), 'the internal connection targets the pasted drawings');
    assert.equal(await page.locator('#canvas [data-kind="occurrence"]').count(), reusedTarget.occurrences.length, 'the target renders its existing and reused drawings');
    assert.equal(await page.locator('#canvas [data-kind="connection"]').count(), reusedTarget.connections.length, 'the target renders its reused connection');

    await page.locator('#undo').click();
    await page.waitForFunction(() => document.querySelector('#undo')?.disabled && document.querySelector('#file-state')?.dataset.dirty === 'true');
    assert.equal(await page.locator('#redo').isDisabled(), false, 'Undo makes Redo available before the restored model is saved');
    assert.deepEqual(await saveBytes(), fixture.bytes, 'one Undo after reuse restores the exact original project bytes');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'saving the restored bytes returns the model to a clean baseline');

    await editCommand('fragment-paste-clone');
    assert.equal(await page.locator('#undo').isDisabled(), false, 'clone is one undoable model action');
    assert.equal(await page.locator('#redo').isDisabled(), true, 'new clone clears the undone reuse branch');
    const clonedBytes = await saveBytes(), cloned = deserializeProjectFile(clonedBytes);
    const cloneTarget = viewFor(cloned, fixture.targetViewId), cloneSource = viewFor(cloned, fixture.sourceViewId);
    assert.deepEqual(cloneSource, sourceBefore, 'clone leaves the source view unchanged');
    assert.deepEqual(cloneTarget.occurrences.find(item => item.id === fixture.existingTargetOccurrenceId), targetBefore.occurrences[0], 'clone preserves the target’s preexisting drawing');
    const clonedDrawings = cloneTarget.occurrences.filter(item => item.id !== fixture.existingTargetOccurrenceId);
    assert.equal(clonedDrawings.length, 3);
    const originalElementIds = new Set(before.elements.map(item => item.id));
    const clonedElements = cloned.elements.filter(item => !originalElementIds.has(item.id));
    assert.equal(clonedElements.length, 2, 'clone creates one new concept for each selected source concept');
    const clonedService = clonedElements.find(item => item.name === 'Shared service'), clonedCustomer = clonedElements.find(item => item.name === 'Customer');
    assert.ok(clonedService && clonedCustomer);
    assert.notEqual(clonedService.id, fixture.serviceElementId);
    assert.notEqual(clonedCustomer.id, fixture.customerElementId);
    assert.equal(clonedDrawings.filter(item => item.concept.id === clonedService.id).length, 2, 'repeated source drawings share one new cloned concept');
    assert.equal(clonedDrawings.filter(item => item.concept.id === clonedCustomer.id).length, 1);
    const originalRelationshipIds = new Set(before.relationships.map(item => item.id));
    const clonedRelationships = cloned.relationships.filter(item => !originalRelationshipIds.has(item.id));
    assert.equal(clonedRelationships.length, 1, 'clone creates a new internal relationship');
    const clonedRelationship = clonedRelationships[0];
    assert.notEqual(clonedRelationship.id, fixture.relationshipId);
    assert.equal(clonedRelationship.source.id, clonedService.id);
    assert.equal(clonedRelationship.target.id, clonedCustomer.id);
    assert.equal(cloneTarget.connections.length, 1);
    const clonedConnection = cloneTarget.connections[0], clonedOccurrenceIds = new Set(clonedDrawings.map(item => item.id));
    assert.equal(clonedConnection.relationshipId, clonedRelationship.id, 'the cloned connection references the cloned relationship');
    assert.notEqual(clonedConnection.id, fixture.connectionId);
    assert.ok(clonedOccurrenceIds.has(clonedConnection.source.id) && clonedOccurrenceIds.has(clonedConnection.target.id), 'cloned endpoints reference cloned drawings');
    assert.equal(await page.locator('#canvas [data-kind="occurrence"]').count(), cloneTarget.occurrences.length, 'the target renders the preexisting and cloned drawings');
    assert.equal(await page.locator('#canvas [data-kind="connection"]').count(), cloneTarget.connections.length, 'the target renders the cloned connection');

    await page.locator('#undo').click();
    await page.waitForFunction(() => document.querySelector('#undo')?.disabled && document.querySelector('#file-state')?.dataset.dirty === 'true');
    assert.equal(await page.locator('#redo').isDisabled(), false, 'Undo makes Redo available before the restored model is saved');
    assert.deepEqual(await saveBytes(), fixture.bytes, 'one Undo after clone restores the exact original project bytes');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'saving the restored bytes returns the model to a clean baseline');
    assert.deepEqual(errors, [], 'real renderer clipboard actions report no page or console errors');
    console.log('PASS: Chromium fragment clipboard · visible Edit Copy → reuse → exact Undo → clone → exact Undo; rendered drawings, relationship identity, cloned concepts and endpoint refs verified');
  } finally { await page.close(); }
}

function clipboardScaleFixture() {
  const store=createStore(createProject('Synthetic clipboard scale')),execute=command=>store.execute(command,store.revision).created;
  const {viewId}=execute({type:'createView',name:'Known clipboard bounds'});
  execute({type:'createElementAndOccurrence',viewId,elementType:'ApplicationComponent',name:'Known model bounds',bounds:{x:100,y:120,width:220,height:120}});
  return Buffer.from(serializeProjectFile(store.snapshot));
}

async function verifyClipboardImageScale(browser,url) {
  const modelBytes=clipboardScaleFixture(), writesInit=openBytes => {
    const sourceBytes=Uint8Array.from(openBytes);
    window.__arkitaImageWrites=[];
    const downloadBytes=file=>{
      const type=file.name.endsWith('.png')?'image/png':'application/octet-stream',blob=new Blob([file.bytes],{type}),url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=file.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    window.schemkaDesktop={openProject:async()=>({status:'opened',name:'clipboard-scale.arkita',bytes:sourceBytes.slice()}),clipboardWriteImage(bytes,token){
      const png=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),view=new DataView(png.buffer,png.byteOffset,png.byteLength);
      window.__arkitaImageWrites.push({signature:Array.from(png.subarray(0,8)),width:view.getUint32(16),height:view.getUint32(20),byteLength:png.byteLength,token});
      return Promise.resolve({status:'ok'});
    },saveExternalFiles(_kind,files){downloadBytes(files[0]);return Promise.resolve({status:'saved'});}};
  };
  async function openMenuAction(page,selector) {
    const action=page.locator(selector),menu=page.locator('.app-menu').filter({has:action});
    await menu.locator(':scope > summary').click();await action.waitFor({state:'visible'});return action;
  }
  async function openFixture(page) {
    await page.goto(url);await page.locator('#canvas').waitFor();
    const open=await openMenuAction(page,'[data-command="open"]');await open.click();
    await page.locator('#load-project').waitFor({state:'visible'});
    await page.waitForFunction(()=>{const button=document.querySelector('#load-project');return button&&!button.disabled;});
    await page.locator('#load-project').click();await page.locator('#file-dialog').waitFor({state:'hidden'});
    await page.waitForFunction(name=>document.querySelector('#project-name')?.textContent===name,'Synthetic clipboard scale');
    const view=page.locator('#view-tabs [aria-selected="true"]');assert.match(await view.getAttribute('title'),/^Known clipboard bounds/,'desktop open committed the expected synthetic view');
    assert.equal(await page.locator('#canvas .node').count(),1,'desktop open replaced the demo with its one-element fixture');
    assert.match(await page.locator('#canvas .node').first().textContent(),/Known model bounds/,'the opened fixture node is the expected element');
    assert.equal(await page.locator('#undo').isDisabled(),true,'opening the fixture establishes the clean history baseline');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'),'false','opening the fixture leaves it clean');
  }
  async function openImageDialog(page) {
    const command=await openMenuAction(page,'[data-command="fragment-copy-image"]');
    assert.equal(await command.isVisible(),true,'image copy is available as a visible Edit command');await command.click();
    const dialog=page.locator('#fragment-image-dialog');await dialog.waitFor({state:'visible'});
    return dialog;
  }
  function inspectPng(bytes) {
    assert.deepEqual(Array.from(bytes.subarray(0,8)),[137,80,78,71,13,10,26,10],'downloaded file contains a PNG stream');
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  }
  async function exportPng(page,scale) {
    const report=await openMenuAction(page,'#export-report-button');await report.click();
    const dialog=page.locator('#export-report-dialog');await dialog.waitFor({state:'visible'});
    await page.locator('#export-report-format').selectOption('png');await page.locator('#export-report-scale').selectOption(String(scale));
    await page.locator('#export-report-generate').click();
    await page.waitForFunction(()=>{const save=document.querySelector('#export-report-save');return save&&!save.disabled;});
    const download=page.waitForEvent('download');await page.locator('#export-report-save').click();
    const bytes=await readFile(await(await download).path());await page.waitForFunction(()=>!document.querySelector('#export-report-cancel').disabled);
    await page.locator('#export-report-cancel').click();return bytes;
  }
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:1280,height:800},deviceScaleFactor:1});
  page.setDefaultTimeout(10000);await page.addInitScript(writesInit,Array.from(modelBytes));await openFixture(page);
  try {
    assert.equal(await page.evaluate(()=>window.devicePixelRatio),1);
    const outputs=[];
    for(const scale of [1,1.5,2]) {
      const dialog=await openImageDialog(page),select=page.locator('#fragment-image-scale'),dimensions=page.locator('#fragment-image-dimensions');
      const editMenu=page.locator('.app-menu').filter({has:page.locator('[data-command="fragment-copy-image"]')}),menuOpenBeforeCopy=await editMenu.evaluate(item=>item.open);
      assert.equal(await select.inputValue(),'1','each invocation defaults to logical 100%');
      assert.equal(await select.evaluate(item=>item===document.activeElement),true,'the scale control receives focus on open');
      const base=await dimensions.evaluate(item=>[Number(item.dataset.width),Number(item.dataset.height)]);
      const previewState=await dimensions.evaluate(item=>({text:item.textContent,width:item.dataset.width??null,height:item.dataset.height??null})),previewError=await page.locator('#fragment-image-error').textContent();
      assert.deepEqual(base,[440,440],'single 220 × 120 bounds render to the 400 × 400 minimum geometry box plus 20 px export margin on each side; preview='+JSON.stringify(previewState)+'; error='+JSON.stringify(previewError));
      if(scale!==1)await select.selectOption(String(scale));
      const expected=[Math.ceil(base[0]*scale),Math.ceil(base[1]*scale)];
      assert.deepEqual(await dimensions.evaluate(item=>[Number(item.dataset.width),Number(item.dataset.height)]),expected);
      const index=await page.evaluate(()=>window.__arkitaImageWrites.length);
      await page.locator('#fragment-image-copy').click();await dialog.waitFor({state:'hidden'});
      await page.waitForFunction(count=>window.__arkitaImageWrites.length===count+1,index);
      const output=await page.evaluate(at=>window.__arkitaImageWrites[at],index);
      assert.deepEqual(output.signature,[137,80,78,71,13,10,26,10],'clipboard receives a real PNG byte stream');
      assert.deepEqual([output.width,output.height],expected,'IHDR dimensions match the preview');
      assert.ok(output.byteLength>24);assert.equal(output.token.length>0,true);
      assert.equal(await editMenu.evaluate(item=>item.open),menuOpenBeforeCopy,'image copy does not change the Edit menu open state');
      const focusState=await page.evaluate(()=>{const command=document.querySelector('[data-command="fragment-copy-image"]'),summary=command?.closest('.app-menu')?.querySelector(':scope > summary'),active=document.activeElement;return {isCommand:active===command,isSummary:active===summary,text:active?.textContent?.trim(),visible:Boolean(active?.isConnected&&active.getClientRects().length)};});
      assert.equal(focusState.visible,true,'restored focus target is visible');
      if(menuOpenBeforeCopy)assert.equal(focusState.isCommand,true,'focus returns to the exact visible invoking Edit command');
      else {assert.equal(focusState.isSummary,true,'focus returns to the exact Edit summary without reopening the menu');assert.equal(focusState.text,'Правка');}
      {const file=await exportPng(page,scale);assert.deepEqual(inspectPng(file),expected,'PNG file export bytes match the clipboard preview and actual clipboard PNG dimensions at each required scale');}
      outputs.push({scale,width:output.width,height:output.height});
    }
    assert.equal(await page.locator('#undo').isDisabled(),true,'image copies create no model history');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'),'false','image copies leave the model clean');
    const highDpi=await browser.newPage({acceptDownloads:true,viewport:{width:1280,height:800},deviceScaleFactor:2});
    highDpi.setDefaultTimeout(10000);await highDpi.addInitScript(writesInit,Array.from(modelBytes));
    try {
      await openFixture(highDpi);assert.equal(await highDpi.evaluate(()=>window.devicePixelRatio),2);
      const dialog=await openImageDialog(highDpi),dimensions=highDpi.locator('#fragment-image-dimensions');
      assert.equal(await highDpi.locator('#fragment-image-scale').inputValue(),'1');
      const expected=await dimensions.evaluate(item=>[Number(item.dataset.width),Number(item.dataset.height)]);
      assert.deepEqual(expected,[outputs[0].width,outputs[0].height],'screen DPR does not change logical output dimensions');
      await highDpi.locator('#fragment-image-copy').click();await dialog.waitFor({state:'hidden'});
      const output=await highDpi.evaluate(()=>window.__arkitaImageWrites[0]);
      assert.deepEqual([output.width,output.height],expected,'actual high-DPI clipboard PNG retains the requested pixel dimensions');
      assert.equal(await highDpi.locator('#undo').isDisabled(),true,'high-DPI copy creates no model history');
      assert.equal(await highDpi.locator('#file-state').getAttribute('data-dirty'),'false','high-DPI copy leaves the model clean');
    } finally { await highDpi.close(); }
    console.log('PASS: Chromium diagram clipboard scales · at 100%, 150% and 200%, live preview matches actual clipboard PNG and exported PNG file dimensions; DPR 1 and 2 retain logical pixel size; model remains clean and history unchanged');
  } finally { await page.close(); }
}

async function verifyReportPdf(browser) {
  const store = createStore(createProject('Synthetic print report'));
  const execute = command => store.execute(command, store.revision).created;
  const { viewId } = execute({ type: 'createView', name: 'Print view' });
  for (let index = 0; index < 30; index += 1) {
    execute({
      type: 'createElementAndOccurrence',
      viewId,
      elementType: 'Role',
      name: 'Print item ' + (index + 1),
      bounds: { x: 20, y: 20 + index * 10, width: 220, height: 80 },
      documentation: 'Synthetic printable content for A4 pagination. '.repeat(12)
    });
  }

  const modelBytes = Buffer.from(serializeProjectFile(store.snapshot));
  const html = generateHtmlReport(store.snapshot, {
    revision: store.revision,
    generatedAt: '2026-01-01T00:00:00.000Z'
  });
  assert.deepEqual(Buffer.from(serializeProjectFile(store.snapshot)), modelBytes, 'report generation preserves model bytes');

  const reportPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const externalRequests = [], pageErrors = [];
  reportPage.on('request', request => {
    if (request.url().startsWith('http:') || request.url().startsWith('https:')) externalRequests.push(request.url());
  });
  reportPage.on('pageerror', error => pageErrors.push(error.message));
  reportPage.on('console', message => {
    if (message.type() === 'error') pageErrors.push(message.text());
  });
  let parsed;
  try {
    await reportPage.setContent(html, { waitUntil: 'load' });
    const headings = await reportPage.locator('h1, h2').allTextContents();
    assert.deepEqual(headings, [
      'Synthetic print report', 'Модель', 'Представления', 'Объекты',
      'Отношения', 'Папки', 'Свойства'
    ], 'screen report keeps its title and all six sections');

    const screenBefore = await reportPage.screenshot();
    await reportPage.emulateMedia({ media: 'print' });
    const pdf = await reportPage.pdf({
      format: 'A4',
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      printBackground: true
    });
    await reportPage.emulateMedia({ media: 'screen' });
    assert.deepEqual(await reportPage.screenshot(), screenBefore, 'printing leaves the screen rendering unchanged');

    const readback = spawnSync('pdftotext', ['-bbox', '-', '-'], {
      input: pdf,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024
    });
    if (readback.error?.code === 'ENOENT') {
      throw new BlockedError('pdftotext is unavailable. Install poppler-utils in the Ubuntu renderer smoke job.');
    }
    assert.equal(readback.error, undefined, 'pdftotext starts successfully');
    assert.equal(readback.status, 0, 'pdftotext reads the generated PDF: ' + readback.stderr);

    parsed = new JSDOM(readback.stdout, { contentType: 'application/xhtml+xml' });
    const pages = Array.from(parsed.window.document.getElementsByTagName('page'));
    assert.ok(pages.length >= 2, 'A4 report spans multiple pages');
    const marginPt = 12 * 72 / 25.4;
    const tolerancePt = 2;
    const a4WidthPt = 210 * 72 / 25.4;
    const a4HeightPt = 297 * 72 / 25.4;
    let minimumInsetPt = Infinity;
    const pdfWords = [];

    pages.forEach((page, pageIndex) => {
      const width = Number(page.getAttribute('width'));
      const height = Number(page.getAttribute('height'));
      assert.ok(Math.abs(width - a4WidthPt) < 1, 'PDF page width is A4');
      assert.ok(Math.abs(height - a4HeightPt) < 1, 'PDF page height is A4');
      const words = Array.from(page.getElementsByTagName('word')).map(word => ({
        text: word.textContent.trim(),
        xMin: Number(word.getAttribute('xMin')),
        yMin: Number(word.getAttribute('yMin')),
        xMax: Number(word.getAttribute('xMax')),
        yMax: Number(word.getAttribute('yMax'))
      }));
      const counters = words.filter(word =>
        /^[0-9]+$/.test(word.text) &&
        Math.abs((word.xMin + word.xMax) / 2 - width / 2) <= 12 &&
        word.yMin >= height - marginPt - tolerancePt
      );
      assert.equal(counters.length, 1, 'PDF page ' + (pageIndex + 1) + ' has one centered bottom counter');
      assert.equal(counters[0].text, String(pageIndex + 1), 'PDF counter is sequential on page ' + (pageIndex + 1));

      for (const word of words) {
        if (word === counters[0]) continue;
        const insetPt = Math.min(word.xMin, word.yMin, width - word.xMax, height - word.yMax);
        minimumInsetPt = Math.min(minimumInsetPt, insetPt);
        assert.ok(insetPt >= marginPt - tolerancePt, 'text stays within the 12 mm print margins with 2 pt tolerance');
        pdfWords.push(word.text);
      }
    });

    const pdfText = pdfWords.join(' ');
    for (const heading of headings) assert.ok(pdfText.includes(heading), 'PDF preserves heading: ' + heading);
    assert.deepEqual(Buffer.from(serializeProjectFile(store.snapshot)), modelBytes, 'PDF generation preserves model bytes');
    assert.deepEqual(externalRequests, [], 'offline report makes no external requests');
    assert.deepEqual(pageErrors, [], 'report browser has no uncaught errors');
    const minimumInsetMm = (minimumInsetPt * 25.4 / 72).toFixed(2);
    console.log('PASS: report PDF smoke · A4 · ' + pages.length + ' pages · counters 1-' + pages.length +
      ' · minimum text inset ' + minimumInsetMm + ' mm · screen/model unchanged');
  } finally {
    parsed?.window.close();
    await reportPage.close();
  }
}

async function verifyReportQueryNavigation(browser) {
  const store = createStore(createProject('Synthetic report query navigation'));
  const execute = command => store.execute(command, store.revision).created;
  const folderId = execute({ type: 'createFolder', name: 'Hidden report folder' }).folderId;
  const targetId = execute({ type: 'createElementInModel', elementType: 'Role', name: 'Query-linked hidden target', documentation: 'analytic-only-marker', folderId }).elementId;
  const matchingId = execute({ type: 'createElementInModel', elementType: 'Role', name: 'Ordinary search match', documentation: 'ordinary-match' }).elementId;
  const otherId = execute({ type: 'createElementInModel', elementType: 'Role', name: 'Other hidden row', documentation: 'different text' }).elementId;
  const modelBytes = Buffer.from(serializeProjectFile(store.snapshot));
  const html = generateHtmlReport(store.snapshot, { revision: store.revision, generatedAt: '2026-01-01T00:00:00.000Z' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(10_000);
  const externalRequests = [];
  page.on('request', request => {
    if (request.url().startsWith('http:') || request.url().startsWith('https:')) externalRequests.push(request.url());
  });
  try {
    await page.setContent(html, { waitUntil: 'load' });
    const target = page.locator('article[data-owner="' + targetId + '"]');
    const matching = page.locator('article[data-owner="' + matchingId + '"]');
    const other = page.locator('article[data-owner="' + otherId + '"]');
    const folderFilter = page.locator('input[data-filter="' + folderId + '"]');
    const search = page.locator('#report-search');
    const rowStates = () => page.locator('article[data-owner]').evaluateAll(rows =>
      rows.map(row => ({ id: row.dataset.owner, hidden: row.hidden }))
    );
    const filterStates = () => page.locator('[data-filter]').evaluateAll(inputs =>
      inputs.map(input => ({ filter: input.dataset.filter, checked: input.checked }))
    );

    const navigationDetails = page.locator('header details').filter({ has: folderFilter });
    await navigationDetails.locator(':scope > summary').click();
    assert.equal(await navigationDetails.evaluate(details => details.open), true, 'folder filters open through their visible summary');
    await folderFilter.uncheck();
    await search.fill('ordinary-match');
    assert.equal(await target.isVisible(), false, 'folder filter and ordinary search hide the target');
    assert.equal(await matching.isVisible(), true, 'ordinary search preserves its matching row');
    assert.equal(await other.isVisible(), false, 'ordinary search hides a nonmatching row');
    const rowsBeforeClick = await rowStates(), filtersBeforeClick = await filterStates();

    const queryDetails = page.locator('header details').filter({ has: page.locator('#query-form') });
    await queryDetails.locator(':scope > summary').click();
    assert.equal(await queryDetails.evaluate(details => details.open), true, 'query controls open through their visible summary');
    await page.locator('#query-table').selectOption('element');
    await page.locator('#query-field').selectOption('documentation');
    await page.locator('#query-value').fill('analytic-only-marker');
    await page.locator('#query-form button').first().click();
    const resultLinks = page.locator('#query-result a');
    await resultLinks.first().waitFor({ state: 'visible' });
    assert.equal(await resultLinks.count(), 1, 'analytical query finds only the hidden target');
    assert.equal(await resultLinks.getAttribute('href'), '#' + targetId, 'query result links to the exact saved record');
    assert.equal(await resultLinks.textContent(), 'Query-linked hidden target · ' + targetId);

    await resultLinks.click();
    assert.equal(await target.isVisible(), true, 'real query-result click reveals the hidden target');
    assert.equal(await target.getAttribute('id'), targetId);
    assert.equal(await target.locator('h3').textContent(), 'Query-linked hidden target');
    assert.deepEqual(await rowStates(), rowsBeforeClick.map(row =>
      row.id === targetId ? { ...row, hidden: false } : row
    ), 'the link changes only its target row');
    assert.deepEqual(await filterStates(), filtersBeforeClick, 'navigation filters remain unchanged');
    assert.equal(await search.inputValue(), 'ordinary-match', 'ordinary search remains unchanged');
    assert.equal(await folderFilter.isChecked(), false, 'hidden-folder filter remains active');
    assert.deepEqual(Buffer.from(serializeProjectFile(store.snapshot)), modelBytes, 'report navigation preserves source model bytes');
    assert.deepEqual(externalRequests, [], 'offline report makes no external requests');
    console.log('PASS: report query navigation smoke · hidden target revealed; other rows, filters, search and model bytes unchanged');
  } finally {
    await page.close();
  }
}

async function verifyReportPreviewStyles(browser, url) {
  const store = createStore(createProject('Synthetic report presentation styles'));
  const execute = command => store.execute(command, store.revision).created;
  const { viewId } = execute({ type: 'createView', name: 'Presentation view' });
  execute({
    type: 'createElementAndOccurrence', viewId, elementType: 'Role', name: 'Presentation marker',
    documentation: 'Same data for both report styles.',
    bounds: { x: 40, y: 40, width: 180, height: 90 }
  });
  const modelBytes = Buffer.from(serializeProjectFile(store.snapshot));
  const appPage = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  const reportPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  appPage.setDefaultTimeout(10_000);
  const appErrors = [], reportErrors = [], externalRequests = [];
  appPage.on('pageerror', error => appErrors.push(error.message));
  reportPage.on('pageerror', error => reportErrors.push(error.message));
  reportPage.on('console', message => { if (message.type() === 'error') reportErrors.push(message.text()); });
  reportPage.on('request', request => {
    if (request.url().startsWith('http:') || request.url().startsWith('https:')) externalRequests.push(request.url());
  });
  try {
    await appPage.goto(url);
    await appPage.locator('#canvas .node').first().waitFor();
    await openFileDialog(appPage);
    await appPage.locator('#project-file').setInputFiles({
      name: 'report-presentation.arkita', mimeType: 'application/json', buffer: modelBytes
    });
    await appPage.locator('#load-project').click();
    await appPage.locator('#file-dialog').waitFor({ state: 'hidden' });

    const reportMenu = appPage.locator('.app-menu').filter({ has: appPage.locator('#export-report-button') });
    await reportMenu.locator(':scope > summary').click();
    await appPage.locator('#export-report-button').click();
    await appPage.locator('#export-report-dialog').waitFor({ state: 'visible' });
    await appPage.locator('#export-report-format').selectOption('html');
    const reportTargets = appPage.locator('#export-report-targets');
    assert.equal(await reportTargets.inputValue(), 'html', 'HTML remains the browser report default');
    assert.equal(await reportTargets.locator('option[value="pdf"]').isDisabled(), true, 'direct report PDF requires the desktop bridge');
    assert.equal(await reportTargets.locator('option[value="both"]').isDisabled(), true, 'combined report output requires the desktop bridge');
    assert.match(await appPage.locator('#export-report-targets-help').textContent(), /Windows.*HTML/, 'the browser explains the direct PDF boundary');
    assert.equal(await appPage.locator('#export-report-format option[value="pdf"]').isDisabled(), false, 'diagram PDF remains a separate action');
    await appPage.locator('#export-report-format').focus(); await appPage.keyboard.press('Tab');
    assert.equal(await reportTargets.evaluate(item => item === document.activeElement), true, 'report format selection follows the report action in keyboard order');
    const settings = appPage.locator('#export-report-dialog .export-report-options details');
    if (!await settings.evaluate(item => item.open)) await settings.locator(':scope > summary').click();
    const style = appPage.locator('#export-report-style');
    const locale = appPage.locator('#export-report-locale'), logo = appPage.locator('#export-report-logo');
    assert.equal(await style.inputValue(), 'standard', 'legacy/default templates select the original standard report');
    await locale.focus();
    await appPage.keyboard.press('Tab');
    assert.equal(await style.evaluate(item => item === document.activeElement), true, 'the new style select follows locale in keyboard order');
    await appPage.keyboard.press('Tab');
    assert.equal(await logo.evaluate(item => item === document.activeElement), true, 'existing logo control stays after style in keyboard order');

    const previewLayout = () => appPage.locator('#export-report-preview .export-report-document').evaluate(root => {
      const article = root.querySelector('article'), nav = root.querySelector('nav');
      return {
        style: root.dataset.reportStyle,
        padding: getComputedStyle(root).paddingTop,
        articlePadding: getComputedStyle(article).paddingTop,
        navGap: getComputedStyle(nav).columnGap
      };
    });
    await appPage.locator('#export-report-generate').click();
    await appPage.locator('#export-report-preview .export-report-document').waitFor({ state: 'attached' });
    await appPage.waitForFunction(() => !document.querySelector('#export-report-save').disabled);
    const standardPreview = await previewLayout();
    assert.deepEqual(standardPreview, {
      style: 'standard', padding: '24px', articlePadding: '12px', navGap: '12px'
    }, 'standard style is rendered with the current Arkita preview spacing');
    let pending = appPage.waitForEvent('download');
    await appPage.locator('#export-report-save').click();
    const standardDownload = await pending;
    const standardHtml = await readFile(await standardDownload.path(), 'utf8');
    await reportPage.setContent(standardHtml, { waitUntil: 'load' });
    const standaloneLayout = () => reportPage.evaluate(() => ({
      style: document.body.dataset.reportStyle,
      articlePadding: getComputedStyle(document.querySelector('article')).paddingTop,
      navGap: getComputedStyle(document.querySelector('nav')).columnGap,
      title: document.querySelector('h1').textContent,
      sections: [...document.querySelectorAll('main > section')].map(section => section.id),
      data: document.querySelector('#report-data').textContent
    }));
    const standardStandalone = await standaloneLayout();
    assert.deepEqual({
      style: standardStandalone.style,
      articlePadding: standardStandalone.articlePadding,
      navGap: standardStandalone.navGap
    }, { style: 'standard', articlePadding: '16px', navGap: '12px' }, 'saved standard HTML uses the standard report rules');

    await style.selectOption('compact');
    assert.equal(await appPage.locator('#export-report-save').isDisabled(), true, 'style change invalidates the previous result');
    assert.equal(await appPage.locator('#export-report-preview .export-report-document').count(), 0, 'style change clears the previous preview');
    await appPage.locator('#export-report-generate').click();
    await appPage.locator('#export-report-preview .export-report-document').waitFor({ state: 'attached' });
    await appPage.waitForFunction(() => !document.querySelector('#export-report-save').disabled);
    const compactPreview = await previewLayout();
    assert.deepEqual(compactPreview, {
      style: 'compact', padding: '18px', articlePadding: '10px', navGap: '8px'
    }, 'compact style changes the actual in-app preview spacing');
    pending = appPage.waitForEvent('download');
    await appPage.locator('#export-report-save').click();
    const compactDownload = await pending;
    const compactHtml = await readFile(await compactDownload.path(), 'utf8');
    await reportPage.setContent(compactHtml, { waitUntil: 'load' });
    const compactStandalone = await standaloneLayout();
    assert.deepEqual({
      style: compactStandalone.style,
      articlePadding: compactStandalone.articlePadding,
      navGap: compactStandalone.navGap
    }, { style: 'compact', articlePadding: '10px', navGap: '8px' }, 'saved compact HTML applies compact spacing in Chromium');
    assert.equal(compactStandalone.title, standardStandalone.title, 'style keeps report title');
    assert.deepEqual(compactStandalone.sections, standardStandalone.sections, 'style keeps section order');
    assert.equal(compactStandalone.data, standardStandalone.data, 'style keeps the same saved report data');
    assert.ok(compactHtml.includes('@page{margin:12mm;@bottom-center{content:counter(page)'),
      'compact HTML retains report print margins and page counters');
    const screenBeforePrint = await reportPage.screenshot();
    await reportPage.emulateMedia({ media: 'print' });
    const compactPdf = await reportPage.pdf({
      format: 'A4', preferCSSPageSize: true, displayHeaderFooter: false, printBackground: true
    });
    await reportPage.emulateMedia({ media: 'screen' });
    assert.deepEqual(await reportPage.screenshot(), screenBeforePrint, 'compact printing leaves the screen rendering unchanged');
    const compactPdfText = spawnSync('pdftotext', ['-bbox', '-', '-'], {
      input: compactPdf, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
    });
    if (compactPdfText.error?.code === 'ENOENT') {
      throw new BlockedError('pdftotext is unavailable. Install poppler-utils in the Ubuntu renderer smoke job.');
    }
    assert.equal(compactPdfText.error, undefined, 'pdftotext starts for the compact report');
    assert.equal(compactPdfText.status, 0, 'pdftotext reads the compact report PDF: ' + compactPdfText.stderr);
    const compactPdfDom = new JSDOM(compactPdfText.stdout, { contentType: 'application/xhtml+xml' });
    try {
      const pages = Array.from(compactPdfDom.window.document.getElementsByTagName('page'));
      assert.ok(pages.length >= 1, 'compact report produces a printable A4 page');
      const marginPt = 12 * 72 / 25.4, tolerancePt = 2;
      pages.forEach((page, index) => {
        const width = Number(page.getAttribute('width')), height = Number(page.getAttribute('height'));
        assert.ok(Math.abs(width - 210 * 72 / 25.4) < 1, 'compact report PDF page width is A4');
        assert.ok(Math.abs(height - 297 * 72 / 25.4) < 1, 'compact report PDF page height is A4');
        const counters = Array.from(page.getElementsByTagName('word')).filter(word =>
          /^[0-9]+$/.test(word.textContent.trim()) &&
          Math.abs((Number(word.getAttribute('xMin')) + Number(word.getAttribute('xMax'))) / 2 - width / 2) <= 12 &&
          Number(word.getAttribute('yMin')) >= height - marginPt - tolerancePt
        );
        assert.equal(counters.length, 1, 'compact report page ' + (index + 1) + ' has one centered bottom counter');
        assert.equal(counters[0].textContent.trim(), String(index + 1), 'compact report counters stay sequential');
      });
    } finally {
      compactPdfDom.window.close();
    }

    await appPage.locator('#export-report-cancel').click();
    assert.equal(await appPage.locator('#file-state').getAttribute('data-dirty'), 'false', 'report generation leaves the model clean');
    assert.equal(await appPage.locator('#undo').isDisabled(), true, 'report generation does not create model history');
    await openFileDialog(appPage);
    pending = appPage.waitForEvent('download');
    await appPage.locator('#save-project').click();
    const savedModel = await pending;
    assert.deepEqual(await readFile(await savedModel.path()), modelBytes, 'report generation leaves saved model bytes unchanged');
    await appPage.locator('#file-dialog [data-close]').click();
    assert.deepEqual(appErrors, [], 'report UI has no uncaught browser errors');
    assert.deepEqual(reportErrors, [], 'saved offline reports have no uncaught browser errors');
    assert.deepEqual(externalRequests, [], 'saved offline report makes no external requests');
    console.log('PASS: report style and output smoke · standard and compact preview, browser HTML download, PDF availability, saved spacing and A4 counters, keyboard order, model bytes/history, offline loading');
  } finally {
    await reportPage.close();
    await appPage.close();
  }
}

async function verifyCatalogCategoryVisibility(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  try {
    const store = createStore(createProject('Synthetic catalog category visibility'));
    const execute = command => store.execute(command, store.revision).created;
    const { viewId } = execute({ type: 'createView', name: 'Catalog visibility' });
    const business = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'BusinessActor', name: 'Business visibility marker', bounds: { x: 40, y: 40, width: 160, height: 80 } });
    const application = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: 'Application visibility source', bounds: { x: 280, y: 40, width: 160, height: 80 } });
    const applicationTarget = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name: 'Application visibility target', bounds: { x: 520, y: 40, width: 160, height: 80 } });
    const common = execute({ type: 'createElementAndOccurrence', viewId, elementType: 'Grouping', name: 'Common visibility marker', bounds: { x: 760, y: 40, width: 160, height: 80 } });
    execute({ type: 'createJunctionAndOccurrence', viewId, junctionType: 'AndJunction', name: 'Common junction visibility marker', bounds: { x: 280, y: 200, width: 40, height: 40 } });
    const junctionId = store.snapshot.junctions[0].id;
    const relationshipId = execute({
      type: 'createRelationshipAndConnection', viewId, relationshipType: 'Association', label: 'Hidden relationship marker',
      source: { kind: 'occurrence', id: application.occurrenceId }, target: { kind: 'occurrence', id: applicationTarget.occurrenceId }
    }).relationshipId;
    const imported = structuredClone(store.snapshot);
    imported.relationships.find(item => item.id === relationshipId).type = 'Access';
    const bytes = Buffer.from(serializeProjectFile(imported));
    const loadFixture = async () => {
      await openFileDialog(page);
      await page.locator('#project-file').setInputFiles({ name: 'catalog-visibility.arkita', mimeType: 'application/json', buffer: bytes });
      await page.locator('#load-project').waitFor({ state: 'visible' }); await page.locator('#load-project').click();
      await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    };
    const save = async () => {
      await openFileDialog(page); const pending = page.waitForEvent('download'); await page.locator('#save-project').click();
      const download = await pending, saved = await readFile(await download.path());
      await page.locator('#file-dialog [data-close]').click(); return saved;
    };
    const openRelationshipQuality = async () => {
      await page.locator('#model-analysis-button').click();
      await page.locator('#analysis-quality > summary').click();
    };
    const relationshipFinding = async label => {
      await page.locator('#analysis-quality-run').click();
      const rows = page.locator('#analysis-quality-results li[data-analysis-rule="relationships"]').filter({ hasText: relationshipId });
      assert.equal(await rows.count(), 1, label + ' keeps one diagnostic for the exact relationship');
      assert.match(await rows.locator('strong').textContent(), /^Нарушение целостности · FORBIDDEN/, label + ' keeps the FORBIDDEN diagnosis');
      assert.ok((await rows.textContent()).includes(relationshipId), label + ' keeps the exact relationship ID');
      return { id: relationshipId, outcome: 'FORBIDDEN' };
    };
    const viewMenu = page.locator('.app-menu').filter({ has: page.locator('[data-command="workspace-button"]') });
    const applyHidden = async hidden => {
      if (!(await viewMenu.evaluate(menu => menu.open))) await viewMenu.locator(':scope > summary').click();
      await viewMenu.locator('[data-command="workspace-button"]').click(); await page.locator('#workspace-dialog').waitFor({ state: 'visible' });
      for (const key of ['elements','junctions','relationships','views']) {
        const box = page.locator('#workspace-category-' + key), checked = !hidden.includes(key);
        if (await box.isChecked() !== checked) await box.setChecked(checked);
      }
      await page.locator('#workspace-form button[type="submit"]').click(); await page.locator('#workspace-dialog').waitFor({ state: 'hidden' });
    };
    const failures = [];
    const expectMember = async (kind,id,expected,label) => {
      const row=page.locator('#catalog-folders [data-catalog-kind="' + kind + '"][data-catalog-id="' + id + '"]');
      assert.equal(await row.count(),1,label + ' exists in the catalog');
      const actual=await row.isVisible(); if(actual!==expected)failures.push(label + ': expected visible=' + expected + ', actual=' + actual);
    };
    await page.goto(url); await page.locator('#canvas .node').first().waitFor();
    await page.waitForFunction(()=>document.querySelector('#file-state')?.dataset.dirty==='false');
    await loadFixture();
    const history=await page.locator('#history-state').textContent(), dirty=await page.locator('#file-state').getAttribute('data-dirty');
    assert.equal(dirty,'false'); assert.deepEqual(await save(),bytes,'renderer opens and saves exact synthetic catalog fixture');

    await openRelationshipQuality();
    const expectedFinding = await relationshipFinding('before hiding');

    await applyHidden(['elements']);
    await expectMember('element',business.elementId,false,'business-layer element');
    await expectMember('element',application.elementId,false,'application-layer element');
    await expectMember('element',common.elementId,false,'common element');
    await expectMember('junction',junctionId,true,'unaffected junction in Common');
    await expectMember('relationship',relationshipId,true,'unaffected relationship');

    await applyHidden(['junctions']);
    await expectMember('element',business.elementId,true,'business-layer element');
    await expectMember('element',application.elementId,true,'application-layer element');
    await expectMember('element',common.elementId,true,'unaffected common element');
    await expectMember('junction',junctionId,false,'junction in Common');
    await expectMember('relationship',relationshipId,true,'unaffected relationship');

    await applyHidden(['elements','junctions','relationships']);
    await expectMember('element',business.elementId,false,'business-layer element');
    await expectMember('element',application.elementId,false,'application-layer element');
    await expectMember('element',common.elementId,false,'common element');
    await expectMember('junction',junctionId,false,'junction in Common');
    await expectMember('relationship',relationshipId,false,'relationship category');
    assert.deepEqual(await relationshipFinding('while hidden'), expectedFinding, 'hidden filtering preserves the exact integrity finding');

    await page.locator('#model-search').fill(relationshipId);
    const result=page.locator('#model-search-results [data-search-kind="relationship"][data-search-id="' + relationshipId + '"]');
    await result.waitFor({state:'visible'});
    assert.equal(await result.getAttribute('data-search-id'),relationshipId,'global search finds hidden relationship by exact ID');
    await page.locator('#model-search-clear').click();
    assert.equal(await page.locator('#history-state').textContent(),history,'category and search UI preserve history');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'),dirty,'category and search UI preserve dirty state');
    assert.deepEqual(await save(),bytes,'category and search UI preserve exact model bytes');

    await page.reload(); await page.locator('#canvas .node').first().waitFor();
    await page.waitForFunction(()=>['elements','junctions','relationships'].every(key=>document.body.hasAttribute('data-hide-'+key)));
    await loadFixture();
    await expectMember('element',business.elementId,false,'persisted business-layer filter');
    await expectMember('element',application.elementId,false,'persisted application-layer filter');
    await expectMember('junction',junctionId,false,'persisted junction filter');
    await expectMember('relationship',relationshipId,false,'persisted relationship filter');
    assert.equal(await page.locator('#history-state').textContent(),history,'reopening fixture starts the same empty history');
    assert.deepEqual(await save(),bytes,'reopen with saved filters preserves model bytes');

    if(!(await viewMenu.evaluate(menu=>menu.open)))await viewMenu.locator(':scope > summary').click();
    await viewMenu.locator('[data-command="workspace-reset"]').click();
    await page.waitForFunction(()=>['elements','junctions','relationships'].every(key=>!document.body.hasAttribute('data-hide-'+key)));
    await expectMember('element',business.elementId,true,'restored business-layer element');
    await expectMember('element',application.elementId,true,'restored application-layer element');
    await expectMember('element',common.elementId,true,'restored common element');
    await expectMember('junction',junctionId,true,'restored junction in Common');
    await expectMember('relationship',relationshipId,true,'restored relationship');
    await openRelationshipQuality();
    assert.deepEqual(await relationshipFinding('after Show all'), expectedFinding, 'restoring categories preserves the exact integrity finding');
    assert.equal(await page.locator('#workspace-filter-note').isVisible(),false,'restoring categories clears filter note');
    assert.equal(await page.locator('#history-state').textContent(),history,'category recovery preserves history');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'),dirty,'category recovery preserves dirty state');
    assert.deepEqual(await save(),bytes,'category recovery preserves exact model bytes');
    assert.deepEqual(failures,[],'Chromium renders hidden and restored catalog records as expected');
    const paletteModelState = async () => page.evaluate(() => ({
      dirty: document.querySelector('#file-state')?.dataset.dirty ?? 'missing',
      history: document.querySelector('#history-state')?.textContent ?? 'missing',
      undoDisabled: document.querySelector('#undo')?.disabled ?? null,
      redoDisabled: document.querySelector('#redo')?.disabled ?? null,
      selected: [...document.querySelectorAll('#canvas [aria-pressed="true"]')]
        .map(item => `${item.dataset.kind}:${item.dataset.id}`).sort()
    }));
    const paletteMetrics = async () => page.evaluate(() => {
      const group = document.querySelector('#palette-items-relationships');
      const tool = document.querySelector('#create-flow');
      const glyph = tool.querySelector('.palette-glyph');
      const label = tool.querySelector('strong');
      const labelBox = label.parentElement;
      const glyphBounds = glyph.getBoundingClientRect();
      return {
        mode: document.body.dataset.paletteMode,
        visible: document.body.dataset.workspacePalette,
        groupDisplay: getComputedStyle(group).display,
        toolDisplay: getComputedStyle(tool).display,
        toolMinHeight: getComputedStyle(tool).minHeight,
        glyphWidth: Math.round(glyphBounds.width),
        glyphHeight: Math.round(glyphBounds.height),
        labelFont: getComputedStyle(label).fontSize,
        labelPosition: getComputedStyle(labelBox).position,
        labelBoxWidth: Math.round(labelBox.getBoundingClientRect().width),
        labelHasLayout: label.getClientRects().length > 0
      };
    });
    const tabTo = async (locator, label) => {
      for (let index = 0; index < 24; index += 1) {
        if (await locator.evaluate(element => element === document.activeElement)) return;
        await page.keyboard.press('Tab');
      }
      assert.fail('Keyboard Tab did not reach ' + label);
    };
    const viewSummary = viewMenu.locator(':scope > summary');
    const openViewMenu = async () => {
      await viewSummary.focus();
      if (!(await viewMenu.evaluate(menu => menu.open))) {
        await page.keyboard.press('Enter');
        assert.equal(await viewMenu.evaluate(menu => menu.open), true, 'Enter opens the View menu');
      }
    };
    const activateViewCommand = async command => {
      await openViewMenu();
      const target = viewMenu.locator('[data-command="' + command + '"]');
      await tabTo(target, command);
      assert.equal(await target.evaluate(element => element.matches(':focus-visible')), true, command + ' receives visible keyboard focus');
      await page.keyboard.press('Enter');
    };
    const openWorkspaceDialog = async () => {
      await activateViewCommand('workspace-button');
      await page.locator('#workspace-dialog').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-catalog', 'opening workspace settings focuses its first control');
    };
    const paletteSummary = page.locator('#palette-relationships-title');
    const relationshipDetails = page.locator('details[data-palette-group="relationships"]');
    const flowTool = page.getByRole('button', { name: 'Flow', exact: true });
    const startingPaletteState = await paletteModelState();
    assert.equal(startingPaletteState.dirty, 'false');
    assert.deepEqual(await save(), bytes, 'palette settings start from the unchanged synthetic model bytes');
    const listMetrics = await paletteMetrics();
    assert.equal(listMetrics.mode, 'list');
    assert.equal(listMetrics.visible, 'true');
    assert.equal(listMetrics.groupDisplay, 'block');
    assert.equal(listMetrics.toolDisplay, 'inline-flex');
    assert.equal(listMetrics.toolMinHeight, '34px');
    assert.deepEqual([listMetrics.glyphWidth, listMetrics.glyphHeight], [24, 24]);
    assert.equal(listMetrics.labelFont, '12px');
    assert.equal(listMetrics.labelPosition, 'static');
    assert.ok(listMetrics.labelBoxWidth > 1 && listMetrics.labelHasLayout, 'list mode visibly renders the tool label');
    assert.equal(await relationshipDetails.evaluate(element => element.open), false, 'relationship palette starts folded');
    await paletteSummary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'Enter unfolds the relationship palette');
    await tabTo(flowTool, 'Flow tool in list mode');
    assert.equal(await flowTool.evaluate(element => element.matches(':focus-visible')), true, 'list tool is reachable by keyboard');
    assert.equal(await flowTool.count(), 1, 'Flow keeps its accessible name in list mode');

    await openWorkspaceDialog();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-catalogWidth', 'catalog width follows the focused tree visibility control');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-palette');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-paletteWidth');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-order');
    await page.keyboard.press('Tab');
    const paletteMode = page.locator('#workspace-paletteMode');
    assert.equal(await paletteMode.evaluate(element => element === document.activeElement), true, 'palette mode follows workspace order');
    await page.keyboard.press('ArrowDown');
    assert.equal(await paletteMode.inputValue(), 'compact', 'ArrowDown selects compact mode');
    const paletteSize = page.locator('#workspace-paletteSize');
    await tabTo(paletteSize, 'palette icon size');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('40');
    const paletteFont = page.locator('#workspace-paletteFont');
    await tabTo(paletteFont, 'palette label font size');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('16');
    const applyWorkspace = page.locator('#workspace-form button[type="submit"]');
    await tabTo(applyWorkspace, 'workspace Apply');
    assert.equal(await applyWorkspace.evaluate(element => element.matches(':focus-visible')), true);
    await page.keyboard.press('Enter');
    await page.locator('#workspace-dialog').waitFor({ state: 'hidden' });
    const compactMetrics = await paletteMetrics();
    assert.equal(compactMetrics.mode, 'compact');
    assert.equal(compactMetrics.visible, 'true');
    assert.equal(compactMetrics.groupDisplay, 'grid');
    assert.equal(compactMetrics.toolDisplay, 'flex');
    assert.equal(compactMetrics.toolMinHeight, '54px');
    assert.deepEqual([compactMetrics.glyphWidth, compactMetrics.glyphHeight], [40, 40]);
    assert.equal(compactMetrics.labelFont, '16px');
    assert.equal(compactMetrics.labelPosition, 'absolute');
    assert.equal(compactMetrics.labelBoxWidth, 1, 'compact mode clips the visual label while retaining its accessible name');
    assert.equal(await flowTool.count(), 1, 'compact Flow remains exposed to accessibility');
    assert.equal(await flowTool.getAttribute('aria-labelledby'), 'create-flow-label');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'workspace Apply preserves the relationship fold');
    await paletteSummary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await relationshipDetails.evaluate(element => element.open), false, 'the relationship fold is keyboard-operable in compact mode');
    await page.keyboard.press('Enter');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true);
    await tabTo(flowTool, 'Flow tool in compact mode');
    assert.equal(await flowTool.evaluate(element => element.matches(':focus-visible')), true, 'compact tool remains keyboard reachable');

    await activateViewCommand('workspace-toggle-palette');
    assert.equal(await page.evaluate(() => document.body.dataset.workspacePalette), 'false', 'View menu hides the palette');
    assert.equal(await page.locator('.toolbox').isVisible(), false, 'hidden palette pane is not rendered as visible');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'hiding the palette preserves its expanded group');
    await activateViewCommand('workspace-toggle-palette');
    assert.equal(await page.evaluate(() => document.body.dataset.workspacePalette), 'true', 'View menu restores the palette');
    assert.equal(await page.locator('.toolbox').isVisible(), true);
    assert.deepEqual(await paletteMetrics(), compactMetrics, 'hide and show preserve compact rendered dimensions');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'show preserves the relationship fold');
    await paletteSummary.focus();
    await tabTo(flowTool, 'Flow tool after showing the palette');
    assert.equal(await flowTool.evaluate(element => element.matches(':focus-visible')), true, 'restored palette tools remain keyboard reachable');

    await openWorkspaceDialog();
    const defaults = page.locator('#workspace-defaults');
    await tabTo(defaults, 'workspace defaults draft');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#workspace-paletteMode').inputValue(), 'list', 'dialog defaults update the draft palette mode');
    assert.equal(await page.locator('#workspace-paletteSize').inputValue(), '24');
    assert.equal(await page.locator('#workspace-paletteFont').inputValue(), '12');
    assert.equal(await page.locator('#workspace-palette').isChecked(), true);
    assert.deepEqual(await paletteMetrics(), compactMetrics, 'draft defaults do not apply before confirmation');
    const cancelWorkspace = page.locator('#workspace-cancel');
    await tabTo(cancelWorkspace, 'workspace Cancel');
    await page.keyboard.press('Enter');
    await page.locator('#workspace-dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(await paletteMetrics(), compactMetrics, 'Cancel keeps the applied compact layout');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'Cancel preserves the expanded relationship group');

    await activateViewCommand('workspace-reset');
    await page.waitForFunction(() => document.body.dataset.workspacePalette === 'true' && document.body.dataset.paletteMode === 'list');
    const resetMetrics = await paletteMetrics();
    assert.equal(resetMetrics.groupDisplay, 'block');
    assert.equal(resetMetrics.toolDisplay, 'inline-flex');
    assert.equal(resetMetrics.toolMinHeight, '34px');
    assert.deepEqual([resetMetrics.glyphWidth, resetMetrics.glyphHeight], [24, 24]);
    assert.equal(resetMetrics.labelFont, '12px');
    assert.equal(resetMetrics.labelPosition, 'static');
    assert.ok(resetMetrics.labelBoxWidth > 1 && resetMetrics.labelHasLayout, 'Reset restores visible list labels');
    assert.equal(await page.locator('.toolbox').isVisible(), true, 'workspace Reset restores the palette pane');
    assert.equal(await relationshipDetails.evaluate(element => element.open), true, 'workspace Reset preserves the relationship fold');
    await paletteSummary.focus();
    await tabTo(flowTool, 'Flow tool after workspace Reset');
    assert.equal(await flowTool.evaluate(element => element.matches(':focus-visible')), true, 'Reset palette tools remain keyboard reachable');

    assert.deepEqual(await paletteModelState(), startingPaletteState, 'palette settings preserve model history, dirty state, undo/redo availability and selection');
    assert.deepEqual(await save(), bytes, 'palette settings, fold, hide/show and Reset preserve exact model bytes');

  } finally { await page.close(); }
}

async function verifyTutorialHandoffs(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const pageErrors = [], failedRequests = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  page.on('requestfailed', request => failedRequests.push(request.url()));
  page.on('response', response => { if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`); });

  const save = async () => {
    const fileMenu = page.locator('.app-menu').filter({ has: page.locator('[data-command="open"]') });
    if (await fileMenu.evaluate(menu => menu.open)) await fileMenu.locator(':scope > summary').click();
    await openFileDialog(page);
    const pending = page.waitForEvent('download');
    await page.locator('#save-project').click();
    const download = await pending, bytes = await readFile(await download.path());
    await page.locator('#file-dialog [data-close]').click();
    return bytes;
  };
  const openTutorial = async () => {
    const menu = page.locator('.app-menu').filter({ has: page.locator('[data-command="tutorial-button"]') });
    if (!(await menu.evaluate(element => element.open))) await menu.locator(':scope > summary').click();
    await menu.locator('[data-command="tutorial-button"]').click();
    await page.locator('#help-dialog').waitFor({ state: 'visible' });
    await page.locator('#help-tutorial').waitFor({ state: 'visible' });
  };

  try {
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'false');
    const cleanBytes = await save(), modelName = 'Tutorial dirty model';
    const expected = createStore(deserializeProjectFile(cleanBytes));
    expected.execute({ type: 'renameProject', name: modelName }, expected.revision);
    const expectedDirtyBytes = Buffer.from(serializeProjectFile(expected.snapshot));

    await page.locator('#project-name').click();
    const rename = page.locator('.inline-editor input');
    await rename.fill(modelName);
    await rename.press('Enter');
    await page.waitForFunction(name => document.querySelector('#file-state')?.dataset.dirty === 'true' && document.querySelector('#project-name')?.textContent === name, modelName);
    const history = await page.locator('#history-state').textContent();
    const viewCount = await page.locator('.view-tab').count();
    assert.equal(await page.locator('#undo').isDisabled(), false, 'dirty fixture enables the tutorial Undo target');
    const assertPreserved = async label => {
      assert.equal(await page.locator('#project-name').textContent(), modelName, label + ': previous model remains open');
      assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'true', label + ': dirty state is preserved');
      assert.equal(await page.locator('#history-state').textContent(), history, label + ': command history is preserved');
      assert.equal(await page.locator('.view-tab').count(), viewCount, label + ': views are preserved');
    };

    const stepTitles = ['Откройте модель', 'Добавьте элемент', 'Создайте отношение', 'Покажите концепт в другом виде', 'Проверьте историю', 'Сохраните и откройте'];
    const handoff = async (step, selector, label) => {
      await openTutorial();
      const items = page.locator('#help-tutorial li');
      assert.equal(await items.count(), 6, 'tutorial exposes all six steps');
      assert.equal((await items.nth(step).locator('label').textContent()).trim(), stepTitles[step], label + ': expected tutorial step');
      await items.nth(step).locator('button').click();
      await page.locator('#help-dialog').waitFor({ state: 'hidden' });
      await page.waitForFunction(targetSelector => { const target = document.querySelector(targetSelector); return target && target === document.activeElement; }, selector);
      assert.equal(await page.locator(selector).isVisible(), true, label + ': real command target is visible');
      assert.equal(await page.locator('#file-dialog').evaluate(dialog => dialog.open), false, label + ': handoff does not execute a command');
      assert.equal(await page.locator('#link-dialog').evaluate(dialog => dialog.open), false);
      assert.equal(await page.locator('#view-dialog').evaluate(dialog => dialog.open), false);
      await assertPreserved(label);
    };
    const closeFileDialog = async () => {
      await page.locator('#file-dialog [data-close]').click();
      await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    };
    const cancelReplacement = async label => {
      await page.locator('#replace-project').waitFor({ state: 'visible' });
      assert.match(await page.locator('#replace-description').textContent(), /изменения будут потеряны/i, label + ': replacement warns about the dirty model');
      await page.locator('#cancel-load').click();
      await page.locator('#replace-project').waitFor({ state: 'hidden' });
      await assertPreserved(label + ' Cancel');
      await closeFileDialog();
    };

    await handoff(0, '[data-command="new"]', 'New');
    await page.keyboard.press('Enter');
    await cancelReplacement('New');

    await handoff(0, '[data-command="new"]', 'New / Example menu');
    const example = page.locator('[data-command="example"]');
    await example.waitFor({ state: 'visible' });
    for (let attempt = 0; attempt < 8 && !(await example.evaluate(item => item === document.activeElement)); attempt += 1) await page.keyboard.press('Tab');
    assert.equal(await example.evaluate(item => item === document.activeElement), true, 'Example is keyboard-reachable from the tutorial File menu');
    await assertPreserved('Example is reached without automatic execution');
    await page.keyboard.press('Enter');
    await cancelReplacement('Example');

    for (const [step, selector, label] of [
      [1, '#palette-search', 'Palette search'],
      [2, '[data-command="smart-link-dialog"]', 'Create relationship'],
      [3, '#new-view', 'New view'],
      [4, '#undo', 'Undo'],
      [5, '[data-command="file-button"]', 'File'],
    ]) await handoff(step, selector, label);

    await assertPreserved('leaving the tutorial');
    assert.deepEqual(await save(), expectedDirtyBytes, 'tutorial handoffs and cancelled New/Example preserve exact dirty-model bytes');
    assert.equal(await page.locator('#history-state').textContent(), history, 'byte readback preserves command history');
    assert.deepEqual(pageErrors, [], 'tutorial handoffs report no uncaught renderer errors');
    assert.deepEqual(failedRequests, [], 'tutorial handoffs make no failed or HTTP-error requests');
  } finally {
    await page.close();
  }
}
async function verifyCanvasPaneDetach(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors = [], cspDiagnostics = [];
  const context = page.context();
  const captureCspDiagnostics = target => target.on('console', message => {
    const prefix = 'ARKITA_CSP_DIAG ';
    if (!message.text().startsWith(prefix)) return;
    try { cspDiagnostics.push(JSON.parse(message.text().slice(prefix.length))); }
    catch (error) { cspDiagnostics.push({ parseError: error.message, location: message.location() }); }
  });
  captureCspDiagnostics(page);
  context.on('page', captureCspDiagnostics);
  await context.addInitScript(() => {
    addEventListener('securitypolicyviolation', event => {
      const target = event.target?.nodeType === 1 ? event.target : null;
      const path = [];
      for (let node = target; node && path.length < 4; node = node.parentElement) {
        path.push({
          tag: node.tagName.toLowerCase(), id: node.id || '',
          className: node.getAttribute('class') || '', style: node.getAttribute('style')
        });
      }
      console.info('ARKITA_CSP_DIAG ' + JSON.stringify({
        href: location.href, windowRole: window === window.top ? 'top' : 'child',
        documentURI: event.documentURI, violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective, blockedURI: event.blockedURI,
        sourceFile: event.sourceFile, lineNumber: event.lineNumber,
        columnNumber: event.columnNumber, sample: event.sample,
        targetPath: path
      }));
    }, true);
  });
  const watch = target => {
    target.on('pageerror', error => errors.push(error.message));
    target.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  };
  watch(page);
  let popup;
  const save = async () => {
    await openFileDialog(page);
    const pending = page.waitForEvent('download');
    await page.locator('#save-project').click();
    const download = await pending;
    const bytes = await readFile(await download.path());
    await page.locator('#file-dialog [data-close]').click();
    return bytes;
  };
  const readPane = async target => ({
    selected: await target.locator('#canvas .selected[data-kind]').evaluateAll(items =>
      items.map(item => `${item.dataset.kind}:${item.dataset.id}`).sort()
    ),
    viewId: await target.locator('#view-tabs [aria-selected="true"]').getAttribute('data-view-id'),
    viewBox: await target.locator('#canvas').getAttribute('viewBox'),
    analysis: await target.locator('#model-analysis-panel').evaluate(panel => ({
      open: !panel.hidden,
      root: document.querySelector('#analysis-root').textContent,
      depth: document.querySelector('#analysis-depth').value,
      direction: document.querySelector('#analysis-direction').value
    })),
    minimapOpen: await target.locator('#minimap-panel').evaluate(panel => !panel.hidden)
  });
  const verifyDetachedDragBreakpoint = async (ownerWidth, paneWidth, shouldStart, paneState) => {
    await page.setViewportSize({ width: ownerWidth, height: 800 });
    await popup.setViewportSize({ width: paneWidth, height: 680 });
    assert.equal(await page.evaluate(() => matchMedia('(max-width: 850px)').matches), ownerWidth <= 850);
    assert.equal(await popup.evaluate(() => matchMedia('(max-width: 850px)').matches), paneWidth <= 850);
    const history = await page.locator('#history-state').textContent();
    const dirty = await page.locator('#file-state').getAttribute('data-dirty');
    await popup.evaluate(() => {
      const probe = document.createElement('button');
      probe.id = 'canvas-drag-threshold-probe';
      probe.type = 'button';
      probe.dataset.dragType = 'ApplicationComponent';
      probe.textContent = 'Drag threshold probe';
      Object.assign(probe.style, { position: 'fixed', left: '12px', top: '12px', zIndex: '99999' });
      document.body.append(probe);
    });
    const probe = popup.locator('#canvas-drag-threshold-probe'), box = await probe.boundingBox();
    assert.ok(box, 'detached drag probe is visible');
    await popup.mouse.move(box.x + 10, box.y + 10);
    await popup.mouse.down();
    await popup.mouse.move(box.x + 26, box.y + 26);
    const ghost = popup.locator('.internal-drag-ghost');
    if (shouldStart) await ghost.waitFor({ state: 'visible' });
    else assert.equal(await ghost.count(), 0, 'the drag guard uses the detached pane breakpoint');
    if (shouldStart) await popup.keyboard.press('Escape');
    await popup.mouse.up();
    await ghost.waitFor({ state: 'detached' });
    await probe.evaluate(node => node.remove());
    assert.equal(await page.locator('#history-state').textContent(), history);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);
    assert.deepEqual(await readPane(popup), paneState, 'a rejected or cancelled threshold probe preserves the active pane');
  };
  const returned = async child => {
    const closed = child.waitForEvent('close');
    await closed;
    await page.locator('#view-panel').waitFor({ state: 'visible' });
  };
  const trackPopup = child => { popup = child; watch(child); };
  const detachByPointer = async stage => {
    await page.evaluate(stage => {
      const button = document.querySelector('#canvas-detach'), rect = button?.getBoundingClientRect();
      const name = node => node && `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}`;
      const hit = rect && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const trace = window.__canvasPanePointerTrace = {
        stage, events: [], openCalls: 0,
        before: {
          rect: rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          hit: name(hit), hitInside: Boolean(hit && (hit === button || button.contains(hit))),
          hidden: button?.hidden, disabled: button?.disabled,
          display: button && getComputedStyle(button).display,
          pageFocus: document.hasFocus(), active: name(document.activeElement),
          placeholder: Boolean(document.querySelector('#canvas-pane-placeholder'))
        }
      };
      for (const type of ['pointerdown', 'click']) button?.addEventListener(type, event =>
        trace.events.push({ type, target: name(event.target), trusted: event.isTrusted, activation: navigator.userActivation?.isActive ?? null }),
      { capture: true, once: true });
      const descriptor = Object.getOwnPropertyDescriptor(window, 'open'), nativeOpen = window.open;
      try {
        Object.defineProperty(window, 'open', {
          configurable: true, enumerable: descriptor?.enumerable ?? true, writable: true,
          value: function (...args) {
            trace.openCalls++;
            trace.openActivation = navigator.userActivation?.isActive ?? null;
            const result = Reflect.apply(nativeOpen, window, args);
            trace.openResult = Boolean(result);
            return result;
          }
        });
        trace.restoreOpen = () => { if (descriptor) Object.defineProperty(window, 'open', descriptor); else delete window.open; };
      } catch (error) { trace.instrumentationError = error.message; }
    }, stage);
    const pending = page.waitForEvent('popup').then(child => ({ child }), error => ({ error }));
    let popupWaitError = '';
    try {
      await page.locator('#canvas-detach').click();
      const result = await pending;
      if (result.error) { popupWaitError = result.error.message; throw result.error; }
      await page.evaluate(() => window.__canvasPanePointerTrace?.restoreOpen?.());
      trackPopup(result.child);
      return result.child;
    } catch (error) {
      const result = await pending;
      popupWaitError ||= result.error?.message || '';
      const contextPages = page.context().pages().length;
      let diagnostic = {}, diagnosticError = '', restoreError = '';
      try {
        diagnostic = await page.evaluate(popupWaitError => {
          const t = window.__canvasPanePointerTrace, button = document.querySelector('#canvas-detach');
          const statuses = [...document.querySelectorAll('[role="status"],[role="alert"]')].map(node => node.textContent.trim()).filter(Boolean).slice(-6);
          return {
            stage: t?.stage, before: t?.before, events: t?.events,
            openCalls: t?.openCalls, openResult: t?.openResult, openActivation: t?.openActivation,
            popupWaitError, instrumentationError: t?.instrumentationError,
            after: {
              pageFocus: document.hasFocus(), active: document.activeElement?.id || document.activeElement?.tagName,
              detachHidden: button?.hidden, returnHidden: document.querySelector('#canvas-return')?.hidden,
              placeholder: Boolean(document.querySelector('#canvas-pane-placeholder')),
              canvasInOwner: Boolean(document.querySelector('#view-panel')?.contains(document.querySelector('#canvas'))),
              statuses
            }
          };
        }, popupWaitError);
      } catch (failure) { diagnosticError = failure.message; }
      try { await page.evaluate(() => window.__canvasPanePointerTrace?.restoreOpen?.()); }
      catch (failure) { restoreError = failure.message; }
      console.error(`FAIL: canvas pane pointer detach ${JSON.stringify({ ...diagnostic, cause: error.message, popupWaitError, diagnosticError, restoreError, contextPages, rendererErrors: errors.slice(-5) })}`);
      throw error;
    }
  };
  try {
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    const bytes = await save();
    const history = await page.locator('#history-state').textContent();
    const dirty = await page.locator('#file-state').getAttribute('data-dirty');
    await page.locator('#open-all-views').click();
    await page.locator('#open-views-dialog [data-confirm]').click();
    await page.locator('#open-views-dialog').waitFor({ state: 'hidden' });
    const originalBox = await page.locator('#canvas').getAttribute('viewBox');
    await page.locator('#canvas .node').first().click();
    await page.locator('#canvas').hover({ position: { x: 240, y: 150 } });
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await page.mouse.wheel(24, 18);
    assert.notEqual(await page.locator('#canvas').getAttribute('viewBox'), originalBox, 'zoom and pan create a non-default camera state');
    await page.locator('#model-analysis-button').click();
    await page.locator('#analysis-depth').selectOption('2');
    await page.locator('#analysis-direction').selectOption('outgoing');
    await page.locator('#minimap-toggle').click();
    await page.locator('#minimap-panel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#minimap-toggle').getAttribute('aria-expanded'), 'true');
    const minimapLayout = async label => {
      const layout = await page.evaluate(() => {
        const rect = element => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          return { left, top, right, bottom };
        };
        const intersect = (a, b) => {
          const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
          const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
          return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
        };
        const panelElement = document.getElementById('minimap-panel');
        const canvasPanel = document.querySelector('.canvas-panel');
        const mapElement = document.getElementById('minimap');
        const panel = rect(panelElement), stage = rect(document.querySelector('.canvas-stage'));
        const strip = rect(document.querySelector('.view-strip')), overlap = intersect(panel, strip);
        const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        const controls = [...document.querySelectorAll(
          '.view-strip button,.viewpoint-controls button,.viewpoint-controls select,.notation-controls summary,#minimap-toggle,#minimap-close'
        )].filter(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden').map(element => {
          const box = rect(element), covered = intersect(panel, box), tabsViewport = element.closest('#view-tabs');
          const visibleRect = intersect(intersect(box, viewport), tabsViewport ? rect(tabsViewport) : viewport);
          const sample = visibleRect.width && visibleRect.height
            ? { x: visibleRect.left + visibleRect.width / 2, y: visibleRect.top + visibleRect.height / 2 }
            : null;
          const target = sample ? document.elementFromPoint(sample.x, sample.y) : null;
          return {
            id: element.id || element.tagName.toLowerCase(),
            group: element.closest('.view-strip') ? 'view-strip'
              : element.closest('.viewpoint-controls') ? 'viewpoint-controls'
                : element.closest('.notation-controls') ? 'notation-controls'
                  : element.id === 'minimap-toggle' ? 'minimap-toggle' : 'minimap-panel',
            rect: box,
            visibleRect,
            sample,
            visible: Boolean(visibleRect.width && visibleRect.height),
            overlapWithPanel: Boolean(covered.width && covered.height),
            hitInside: Boolean(target && (target === element || element.contains(target))),
            hit: target?.id || target?.tagName?.toLowerCase() || null,
            disabled: Boolean(element.disabled)
          };
        });
        const coveredElements = [...document.querySelectorAll('#canvas .node,#canvas .connection')].map(element => {
          const box = rect(element), covered = intersect(panel, box);
          const ratio = covered.width * covered.height / Math.max(1, (box.right - box.left) * (box.bottom - box.top));
          return {
            id: element.dataset.id || element.id || element.textContent.trim().replace(/\s+/g, ' ').slice(0, 80),
            kind: element.classList.contains('connection') ? 'connection' : 'node',
            coverage: ratio
          };
        }).filter(element => element.coverage > 0);
        const overlapTarget = overlap.width && overlap.height
          ? document.elementFromPoint(overlap.left + overlap.width / 2, overlap.top + overlap.height / 2)
          : null;
        return {
          viewport: { width: innerWidth, height: innerHeight },
          panel, stage, viewStrip: strip, panelWithinStage:
            panel.left >= stage.left && panel.right <= stage.right && panel.top >= stage.top && panel.bottom <= stage.bottom,
          canvasPanelScrollable: canvasPanel.scrollHeight > canvasPanel.clientHeight,
          overlap, overlapHit: overlapTarget?.id || overlapTarget?.tagName?.toLowerCase() || null,
          controlsIntersectingPanel: controls.filter(control => control.overlapWithPanel).map(control => control.id),
          viewStripControls: controls.filter(control => control.group === 'view-strip' && control.visible),
          blockedViewStripControls: controls.filter(control => control.group === 'view-strip' && control.visible && !control.hitInside),
          blockedControls: controls.filter(control => control.visible && !control.hitInside),
          controls,
          mapVisible: Boolean(mapElement.getClientRects().length && getComputedStyle(mapElement).visibility !== 'hidden'),
          coveredElements: coveredElements.map(({ id, kind, coverage }) => ({ id, kind, coverage: Number(coverage.toFixed(3)) })),
          substantiallyCoveredElements: coveredElements.filter(element => element.coverage >= .5).length
        };
      });
      console.log('INFO: minimap overlay and hit-target assessment ' + label + ' ' + JSON.stringify(layout));
      assert.ok(layout.mapVisible, label + ': minimap surface is visible');
      assert.equal(layout.panelWithinStage, true, label + ': minimap panel fits the available canvas stage');
      if (label === 'narrow 1000x620') assert.equal(layout.canvasPanelScrollable, true, label + ': canvas pane remains vertically scrollable at short height');
      assert.ok(layout.overlap.width === 0 || layout.overlap.height === 0, label + ': panel does not overlap the view strip');
      assert.ok(layout.viewStripControls.length >= 3, label + ': visible view-strip controls are present independently of the minimap close button');
      assert.deepEqual(layout.blockedViewStripControls, [], label + ': visible view-strip controls receive pointer hits');
      assert.ok(layout.controls.some(control => control.id === 'minimap-close' && control.hitInside), label + ': minimap close control receives its own pointer hit');
      assert.ok(layout.controls.some(control => control.id === 'minimap-toggle' && control.hitInside), label + ': minimap toggle control receives its own pointer hit');
      assert.deepEqual(layout.blockedControls, [], label + ': controls remain pointer-accessible in and outside the overlap zone');
      assert.equal(layout.substantiallyCoveredElements, 0, label + ': panel does not substantially cover visible diagram elements');
      return layout;
    };
    const cameraBox = async () => page.locator('#canvas').evaluate(svg => {
      const { x, y, width, height } = svg.viewBox.baseVal;
      return { x, y, width, height };
    });
    const viewTabMetrics = async () => page.locator('#view-tabs').evaluate(scrollport => {
      const rect = element => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const intersect = (a, b) => {
        const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
        const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
        return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      };
      const scrollportRect = rect(scrollport), viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      const clip = intersect(scrollportRect, viewport);
      const tabs = [...scrollport.querySelectorAll('[role="tab"]')].map(tab => {
        const tabRect = rect(tab), visibleRect = intersect(intersect(tabRect, clip), viewport);
        const point = visibleRect.width && visibleRect.height
          ? { x: visibleRect.left + visibleRect.width / 2, y: visibleRect.top + visibleRect.height / 2 }
          : null;
        const target = point ? document.elementFromPoint(point.x, point.y) : null;
        return {
          viewId: tab.dataset.viewId,
          selected: tab.getAttribute('aria-selected') === 'true',
          rect: tabRect,
          visibleRect,
          point,
          hit: target?.id || target?.tagName?.toLowerCase() || null,
          hitInside: Boolean(target && (target === tab || tab.contains(target)))
        };
      });
      return { rect: scrollportRect, scrollLeft: scrollport.scrollLeft, scrollWidth: scrollport.scrollWidth,
        clientWidth: scrollport.clientWidth, clip, tabs };
    });
    const verifyNarrowViewTabScroll = async () => {
      const beforePane = await readPane(page);
      const initial = await viewTabMetrics();
      console.log('INFO: view-tab scroll before narrow-window input ' + JSON.stringify(initial));
      assert.ok(initial.tabs.length > 1, 'the narrow pane keeps multiple view tabs');
      const originalAtStart = initial.tabs.find(tab => tab.viewId === beforePane.viewId);
      assert.ok(originalAtStart, 'the active view has a tab before scrolling');
      const otherAtStart = initial.tabs.find(tab => tab.viewId !== beforePane.viewId && tab.visibleRect.width > 0 && tab.visibleRect.height > 0);
      assert.ok(otherAtStart, 'a different view tab is visible before scrolling: ' + JSON.stringify(initial));
      assert.ok(otherAtStart.hitInside, 'the visible clipped portion of the other tab receives pointer input: ' + JSON.stringify(otherAtStart));
      await page.mouse.click(otherAtStart.point.x, otherAtStart.point.y);
      await page.waitForFunction(viewId => document.querySelector('#view-tabs [data-view-id="' + viewId + '"]')?.getAttribute('aria-selected') === 'true', otherAtStart.viewId);
      assert.equal((await readPane(page)).viewId, otherAtStart.viewId, 'ordinary pointer input selects the visible other view tab');
      const beforeScroll = await viewTabMetrics();
      assert.ok(Math.abs(beforeScroll.scrollLeft - initial.scrollLeft) < 1, 'clicking the visible tab does not move the tab scroll position');
      const maxScroll = beforeScroll.scrollWidth - beforeScroll.clientWidth;
      assert.ok(maxScroll > 1, 'view tabs have a real horizontal scroll range: ' + JSON.stringify(beforeScroll));
      const activeTab = beforeScroll.tabs.find(tab => tab.viewId === beforePane.viewId);
      const direction = activeTab.rect.left < beforeScroll.clip.left ? -1
        : activeTab.rect.right > beforeScroll.clip.right ? 1
          : beforeScroll.scrollLeft < maxScroll - 1 ? 1 : -1;
      const delta = Math.max(120, maxScroll) * direction;
      const scrollPoint = { x: beforeScroll.rect.left + beforeScroll.clientWidth / 2, y: beforeScroll.rect.top + (beforeScroll.rect.bottom - beforeScroll.rect.top) / 2 };
      await page.mouse.move(scrollPoint.x, scrollPoint.y);
      await page.mouse.wheel(delta, 0);
      await page.waitForFunction(({ previous, direction }) => {
        const scrollport = document.getElementById('view-tabs');
        return direction > 0 ? scrollport.scrollLeft > previous + 1 : scrollport.scrollLeft < previous - 1;
      }, { previous: beforeScroll.scrollLeft, direction });
      const scrolled = await viewTabMetrics();
      console.log('INFO: view-tab scroll after narrow-window wheel ' + JSON.stringify(scrolled));
      assert.notEqual(scrolled.scrollLeft, beforeScroll.scrollLeft, 'ordinary horizontal wheel input scrolls the view-tab strip');
      const activeAfterScroll = scrolled.tabs.find(tab => tab.viewId === beforePane.viewId);
      assert.ok(activeAfterScroll?.point && activeAfterScroll.hitInside, 'scrolling exposes the clipped active tab to pointer input: ' + JSON.stringify(activeAfterScroll));
      await page.mouse.click(activeAfterScroll.point.x, activeAfterScroll.point.y);
      await page.waitForFunction(viewId => document.querySelector('#view-tabs [data-view-id="' + viewId + '"]')?.getAttribute('aria-selected') === 'true', beforePane.viewId);
      assert.equal((await readPane(page)).viewId, beforePane.viewId, 'ordinary pointer input restores the original active view tab');
      const beforeReverse = await viewTabMetrics();
      const actualDelta = beforeReverse.scrollLeft - initial.scrollLeft;
      assert.ok(Math.abs(actualDelta) > 1, 'the narrow-tab scroll moved from its starting offset: ' + JSON.stringify(beforeReverse));
      await page.mouse.move(scrollPoint.x, scrollPoint.y);
      await page.mouse.wheel(-actualDelta, 0);
      await page.waitForFunction(previous => Math.abs(document.getElementById('view-tabs').scrollLeft - previous) < 1, initial.scrollLeft);
      const restored = await viewTabMetrics();
      console.log('INFO: view-tab scroll restored after narrow-window input ' + JSON.stringify(restored));
      assert.ok(Math.abs(restored.scrollLeft - initial.scrollLeft) < 1, 'reverse wheel by the measured delta restores the starting tab-scroll position');
      assert.deepEqual(await readPane(page), beforePane, 'ordinary view-tab clicks restore the original active pane state');
      assert.equal(await page.locator('#history-state').textContent(), history, 'view-tab scrolling and selection preserve history');
      assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty, 'view-tab scrolling and selection preserve dirty state');
    };
    const dragMinimap = async (dx, dy) => {
      const points = await page.locator('#minimap').evaluate((map, delta) => {
        const frame = map.ownerDocument.getElementById('minimap-camera');
        const camera = Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, Number(frame.getAttribute(key))]));
        const center = { x: camera.x + camera.width / 2, y: camera.y + camera.height / 2 };
        const matrix = map.getScreenCTM();
        const screen = point => {
          const transformed = new DOMPoint(point.x, point.y).matrixTransform(matrix);
          return { x: transformed.x, y: transformed.y };
        };
        return { start: screen(center), end: screen({ x: center.x + delta.dx, y: center.y + delta.dy }) };
      }, { dx, dy });
      const hit = await page.evaluate(({ x, y }) => {
        const map = document.getElementById('minimap'), target = document.elementFromPoint(x, y);
        const frame = document.getElementById('minimap-camera');
        return { inside: Boolean(target && (target === frame || frame.contains(target))), target: target?.id || target?.tagName || null };
      }, points.start);
      assert.ok(hit.inside, 'the real minimap drag starts on its hit target: ' + JSON.stringify(hit));
      await page.mouse.move(points.start.x, points.start.y);
      await page.mouse.down();
      await page.mouse.move(points.end.x, points.end.y, { steps: 4 });
      await page.mouse.up();
    };
    const verifyMinimapAtViewport = async label => {
      const paneBeforeMinimap = await readPane(page);
      const cameraBeforeMinimap = await cameraBox();
      await minimapLayout(label);
      if (label === 'narrow 1000x620') await verifyNarrowViewTabScroll();
      await page.locator('#minimap-close').click();
      await page.locator('#minimap-panel').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#minimap-toggle').getAttribute('aria-expanded'), 'false');
      await page.locator('#minimap-toggle').click();
      await page.locator('#minimap-panel').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#minimap-toggle').getAttribute('aria-expanded'), 'true');
      assert.deepEqual({ ...(await readPane(page)), viewBox: paneBeforeMinimap.viewBox }, paneBeforeMinimap,
        label + ': minimap buttons preserve pane state');
      const paneBeforeAnalysisToggle = await readPane(page);
      const analysisToggle = page.locator('#model-analysis-button');
      assert.equal(await analysisToggle.getAttribute('aria-expanded'), 'true');
      await analysisToggle.click();
      await page.locator('#model-analysis-panel').waitFor({ state: 'hidden' });
      assert.equal(await analysisToggle.getAttribute('aria-expanded'), 'false');
      await analysisToggle.click();
      await page.locator('#model-analysis-panel').waitFor({ state: 'visible' });
      assert.deepEqual({ ...(await readPane(page)), viewBox: paneBeforeAnalysisToggle.viewBox }, paneBeforeAnalysisToggle,
        label + ': actual view-strip button closes and restores the analysis overlay');
      const delta = { x: cameraBeforeMinimap.width * .12, y: cameraBeforeMinimap.height * .1 };
      await dragMinimap(delta.x, delta.y);
      const moved = await cameraBox();
      assert.ok(Math.abs(moved.x - cameraBeforeMinimap.x - delta.x) < 2 &&
        Math.abs(moved.y - cameraBeforeMinimap.y - delta.y) < 2,
      label + ': real pointer drag moves the viewport');
      await dragMinimap(-delta.x, -delta.y);
      const restored = await cameraBox();
      for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(restored[key] - cameraBeforeMinimap[key]) < 2,
        label + ': reversing the real pointer drag restores the initial viewport: ' + key);
      assert.deepEqual({ ...(await readPane(page)), viewBox: paneBeforeMinimap.viewBox }, paneBeforeMinimap,
        label + ': pointer pan and restore preserve selection, active view, and overlays');
      assert.equal(await page.locator('#history-state').textContent(), history, label + ': minimap interaction preserves history');
      assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty, label + ': minimap interaction preserves dirty state');
    };
    await verifyMinimapAtViewport('initial 1280x800');
    const cameraBeforeNarrowViewport = await cameraBox();
    await page.setViewportSize({ width: 1000, height: 620 });
    await page.waitForFunction(() => innerWidth === 1000 && innerHeight === 620);
    await verifyMinimapAtViewport('narrow 1000x620');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800);
    const cameraAfterViewportRestore = await cameraBox();
    for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(cameraAfterViewportRestore[key] - cameraBeforeNarrowViewport[key]) < 2,
      'restoring the starting viewport also restores the camera: ' + key);
    const presentation = await page.evaluate(() => ({
      root: document.documentElement.style.cssText,
      body: document.body.style.cssText
    }));
    const before = await readPane(page);
    assert.ok(before.selected.length, 'a drawing is selected before detach');
    assert.equal(before.analysis.open, true);
    assert.equal(before.minimapOpen, true);
    assert.notEqual(before.analysis.root, '', 'analysis has a current root');
    assert.equal(before.analysis.depth, '2');
    assert.equal(before.analysis.direction, 'outgoing');
    assert.equal(dirty, 'false', 'the fixture starts clean');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);

    await detachByPointer('initial pointer detach');
    await popup.locator('#canvas').waitFor();
    await popup.waitForFunction(() => document.hasFocus() && document.activeElement?.id === 'canvas');
    assert.deepEqual(await popup.evaluate(() => ({
      root: document.documentElement.style.cssText,
      body: document.body.style.cssText
    })), presentation, 'detach preserves owner presentation through CSSOM copying');
    assert.deepEqual(await readPane(popup), before, 'pointer detach preserves selection, view, zoom/pan, and overlay context');
    await popup.setViewportSize({ width: 920, height: 680 });
    assert.deepEqual(await readPane(popup), before, 'resize does not reset pane state or overlays');
    const viewIds = await popup.locator('#view-tabs [role="tab"]').evaluateAll(items => items.map(item => item.dataset.viewId));
    assert.ok(viewIds.length > 1, 'the detached pane retains its view tabs');
    const otherViewId = viewIds.find(id => id !== before.viewId);
    await popup.locator(`#view-tabs [data-view-id="${otherViewId}"]`).click();
    await popup.locator(`#view-tabs [data-view-id="${otherViewId}"][aria-selected="true"]`).waitFor();
    await popup.locator(`#view-tabs [data-view-id="${before.viewId}"]`).click();
    await popup.locator(`#view-tabs [data-view-id="${before.viewId}"][aria-selected="true"]`).waitFor();
    assert.deepEqual(await readPane(popup), before, 'view tabs remain interactive and return to the original view context');
    await verifyDetachedDragBreakpoint(1280, 850, false, before);
    await verifyDetachedDragBreakpoint(850, 851, true, before);
    await page.setViewportSize({ width: 1280, height: 800 });
    await popup.setViewportSize({ width: 920, height: 680 });

    const pointerReturn = returned(popup);
    await page.locator('#canvas-pane-placeholder button').click();
    await pointerReturn;
    await page.waitForFunction(() => document.hasFocus() && document.activeElement?.id === 'canvas-detach');
    assert.deepEqual(await readPane(page), before, 'pointer return restores pane state and focus to the initiating control');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);
    assert.equal(await page.locator('#history-state').textContent(), history);

    const keyboardPopup = page.waitForEvent('popup');
    await page.locator('#canvas-detach').focus();
    await page.keyboard.press('Enter');
    trackPopup(await keyboardPopup);
    await popup.locator('#canvas').waitFor();
    await popup.waitForFunction(() => document.hasFocus() && document.activeElement?.id === 'canvas');
    assert.deepEqual(await readPane(popup), before, 'keyboard detach after pointer return preserves the same pane');
    await popup.setViewportSize({ width: 920, height: 680 });

    await popup.waitForFunction(() => !document.getElementById('analysis-export')?.disabled);
    const svgDownloadPending = popup.waitForEvent('download', { timeout: 10_000 });
    await popup.locator('#analysis-export').click();
    const svgDownload = await svgDownloadPending;
    assert.match(svgDownload.suggestedFilename(), /\.svg$/i);
    assert.match((await readFile(await svgDownload.path(), 'utf8')), /<svg\b/);

    const beforeTools = await readPane(popup);
    const historyBeforeTools = await page.locator('#history-state').textContent();
    const dirtyBeforeTools = await page.locator('#file-state').getAttribute('data-dirty');
    await page.getByText('Правка', { exact: true }).click();
    await page.locator('#diagram-tools-button').click();
    await page.locator('#diagram-geometry').click();
    const geometryX = page.locator('#diagram-x');
    await geometryX.waitFor({ state: 'visible' });
    await geometryX.fill(await geometryX.inputValue());
    await page.locator('#diagram-tools-cancel').click();
    assert.deepEqual(await readPane(popup), beforeTools, 'constructable AbortController keeps detached geometry preview cancelable');
    assert.equal(await page.locator('#history-state').textContent(), historyBeforeTools);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirtyBeforeTools);

    await popup.locator('#new-view').click();
    await page.locator('#view-dialog').waitFor({ state: 'visible' });
    assert.equal(await popup.locator('#view-dialog').count(), 0, 'the dialog remains in the owner window');
    await page.keyboard.press('Escape');
    await page.locator('#view-dialog').waitFor({ state: 'hidden' });
    await popup.waitForFunction(() => document.hasFocus() && document.activeElement?.id === 'new-view');
    assert.equal(await popup.locator('.view-tab').count(), viewIds.length, 'cancelling the owner view dialog preserves the pane tabs');
    assert.equal(await page.locator('#history-state').textContent(), history, 'closing the owner dialog does not alter history');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty, 'closing the owner dialog does not dirty the model');
    const selectedNode = popup.locator('#canvas .node').first();
    await selectedNode.focus();
    await popup.keyboard.press('F2');
    const nameEditor = popup.locator('.inline-editor input').first();
    await nameEditor.waitFor();
    await nameEditor.fill('Detached canvas undo check');
    await nameEditor.press('Enter');
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'true');
    assert.notEqual(await page.locator('#history-state').textContent(), history, 'a child-window edit reaches the owner history');
    await popup.keyboard.press('Control+Z');
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'false');
    assert.equal(await page.locator('#history-state').textContent(), history, 'one Undo restores the original history position');
    assert.deepEqual(await readPane(popup), before, 'Undo restores the original selected pane state');

    const firstReturn = returned(popup);
    await popup.locator('#canvas-return').focus();
    await popup.keyboard.press('Space');
    await firstReturn;
    assert.deepEqual(await readPane(page), before, 'keyboard return restores the same pane state');

    await detachByPointer('mouse detach after keyboard return');
    await popup.locator('#canvas').waitFor();
    const repeatedPointerReturn = returned(popup);
    await page.locator('#canvas-pane-placeholder button').click();
    await repeatedPointerReturn;
    await page.waitForFunction(() => document.hasFocus() && document.activeElement?.id === 'canvas-detach');
    assert.deepEqual(await readPane(page), before, 'repeated mouse detach after keyboard return preserves state and restores focus');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);
    assert.equal(await page.locator('#history-state').textContent(), history);



    const menuPopup = page.waitForEvent('popup');
    await page.getByText('Вид', { exact: true }).click();
    await page.locator('#canvas-detach-menu').click();
    trackPopup(await menuPopup);
    await popup.locator('#canvas').waitFor();
    const menuReturn = returned(popup);
    await page.locator('#canvas-return-menu').press('Enter');
    await menuReturn;
    assert.deepEqual(await readPane(page), before, 'owner-menu return restores pane state');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);
    assert.equal(await page.locator('#history-state').textContent(), history);
    await page.getByText('Вид', { exact: true }).click();

    const closePopup = page.waitForEvent('popup');
    await page.getByText('Вид', { exact: true }).click();
    await page.locator('#canvas-detach-menu').click();
    trackPopup(await closePopup);
    await popup.locator('#canvas').waitFor();
    const paneBeforeDirectClose = await readPane(popup);
    console.log('INFO: canvas pane immediately before direct child close ' + JSON.stringify(paneBeforeDirectClose));
    assert.deepEqual(paneBeforeDirectClose, before, 'direct-close fixture state matches immediately before close');
    const closeEvent = returned(popup);
    await popup.evaluate(() => window.close());
    await closeEvent;
    const paneAfterDirectClose = await readPane(page);
    console.log('INFO: canvas pane immediately after direct child close ' + JSON.stringify(paneAfterDirectClose));
    assert.deepEqual(paneAfterDirectClose, before, 'closing the child window recovers the pane in its owner');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), dirty);
    assert.equal(await page.locator('#history-state').textContent(), history);
    assert.deepEqual(await save(), bytes, 'detach, resize, edit, Undo, return, and close preserve exact Save Blob bytes');
    if (cspDiagnostics.length || errors.some(error => String(error).includes('Content Security Policy'))) {
      console.log('INFO: detached-pane CSP violation sources ' + JSON.stringify({
        violations: cspDiagnostics,
        consoleErrors: errors.filter(error => String(error).includes('Content Security Policy'))
      }));
    }
    assert.deepEqual(errors, [], 'canvas detach and recovery produce no renderer errors');
    console.log('PASS: canvas pane detach/return, resize, owner dialog focus, child-window edit/Undo, owner-menu return, close recovery, exact bytes/history/dirty');
  } finally {
    if (popup && !popup.isClosed()) await popup.close();
    await page.close();
  }
}

async function verifyZoomControls(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } }), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    const fixture = canvasFixture();
    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'zoom-controls.arkita', mimeType: 'application/json', buffer: fixture.bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    const save = async () => {
      await openFileDialog(page);
      const pending = page.waitForEvent('download');
      await page.locator('#save-project').click();
      const download = await pending, bytes = await readFile(await download.path());
      await page.locator('#file-dialog [data-close]').click();
      return bytes;
    };
    assert.deepEqual(await save(), fixture.bytes, 'Save reads back the exact zoom test model');
    const scale = page.locator('#zoom-percent'), camera = async () => (await page.locator('#canvas').getAttribute('viewBox')).split(/\s+/).map(Number), displayedPercent = box => String(Number((90000 / box[2]).toPrecision(5)));
    assert.equal(await scale.getAttribute('aria-label'), 'Масштаб полотна, процентов');
    assert.equal(await scale.inputValue(), '100');
    const initial = await camera(), center = [initial[0] + initial[2] / 2, initial[1] + initial[3] / 2];
    await scale.fill('200'); await scale.press('Enter');
    const doubled = await camera();
    assert.equal(doubled[2], 450); assert.equal(await scale.inputValue(), '200');
    assert.ok(Math.abs(doubled[0] + doubled[2] / 2 - center[0]) < 1e-6, 'percentage zoom keeps the canvas centre');
    assert.ok(Math.abs(doubled[1] + doubled[3] / 2 - center[1]) < 1e-6, 'percentage zoom keeps the canvas centre');
    await scale.fill('0'); await scale.press('Enter');
    assert.deepEqual(await camera(), doubled, 'invalid scale leaves the camera unchanged');
    assert.equal(await scale.inputValue(), '200');
    await scale.fill('300'); await scale.press('Escape');
    assert.deepEqual(await camera(), doubled, 'Escape cancels the pending scale');
    assert.equal(await scale.inputValue(), '200');
    await scale.fill('100000'); await scale.press('Enter');
    assert.equal((await camera())[2], 180, 'large percentage respects the camera minimum width');
    assert.equal(await scale.inputValue(), '500');
    await scale.fill('1'); await scale.press('Enter');
    assert.equal((await camera())[2], 9000, 'small percentage respects the camera maximum width');
    assert.equal(await scale.inputValue(), '10');
    await page.locator('#fit-button').click();
    assert.ok((await camera())[2] > 0);
    await page.locator('#zoom-value').click();
    assert.ok(Math.abs((await camera())[2] - 900) < 1e-9); assert.equal(await scale.inputValue(), '100');
    await page.locator('#canvas').focus();
    await page.keyboard.press('Control+Shift+Equal');
    assert.equal(await scale.inputValue(), '125', 'Ctrl+Shift+= zooms in');
    await page.keyboard.press('Control+Minus');
    assert.equal(await scale.inputValue(), '100', 'Ctrl+- zooms out');
    const rect = await page.locator('#canvas').evaluate(canvas => { const box = canvas.getBoundingClientRect(); return { x: box.left + box.width * .7, y: box.top + box.height * .6 }; });
    const pointAt = () => page.locator('#canvas').evaluate((canvas, point) => {
      const mapped = new DOMPoint(point.x, point.y).matrixTransform(canvas.getScreenCTM().inverse());
      return { x: mapped.x, y: mapped.y };
    }, rect);
    const beforeWheel = await pointAt(), beforeWheelCamera = await camera();
    await scale.click();
    await page.keyboard.down('Control'); await page.mouse.move(rect.x, rect.y); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
    const afterWheel = await pointAt(), afterWheelCamera = await camera();
    assert.ok(afterWheelCamera[2] < beforeWheelCamera[2], 'Ctrl+wheel zooms in');
    assert.ok(Math.abs(afterWheel.x - beforeWheel.x) < 1e-5 && Math.abs(afterWheel.y - beforeWheel.y) < 1e-5, 'wheel zoom preserves the point under the pointer');
    assert.equal(await scale.inputValue(), displayedPercent(afterWheelCamera), 'focused, unedited percentage tracks camera zoom before blur');
    await scale.press('Tab');
    assert.equal(await scale.inputValue(), displayedPercent(await camera()), 'percentage remains current after blur');
    await scale.click(); await scale.fill('200');
    const pendingCamera = await camera();
    await page.keyboard.down('Control'); await page.mouse.move(rect.x, rect.y); await page.mouse.wheel(0, -120); await page.keyboard.up('Control');
    const afterPendingWheel = await camera();
    assert.ok(afterPendingWheel[2] < pendingCamera[2], 'camera can zoom while a percentage edit is pending');
    assert.equal(await scale.inputValue(), '200', 'camera zoom preserves unfinished percentage input');
    await scale.press('Escape');
    assert.deepEqual(await camera(), afterPendingWheel, 'cancelling pending input leaves the live camera unchanged');
    assert.equal(await scale.inputValue(), displayedPercent(afterPendingWheel), 'cancelled percentage returns to the live camera scale');
    const history = await page.locator('#history-state').innerText();
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.deepEqual(await save(), fixture.bytes, 'zoom never changes the saved model bytes');
    assert.equal(await page.locator('#history-state').innerText(), history);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await scale.isVisible(), true, 'percentage remains available in a narrow renderer viewport');
    assert.deepEqual(errors, [], 'zoom controls produce no renderer errors');
  } finally { await page.close(); }
}

async function verifyPartialCatalogProperties(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 620, height: 760 } });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    const store = createStore(createProject('Partial catalog property scope'));
    const create = command => store.execute(command, store.revision).created;
    create({ type: 'createView', name: 'Main' });
    const alpha = create({ type: 'createElementInModel', elementType: 'ApplicationComponent', name: 'Alpha' });
    const beta = create({ type: 'createElementInModel', elementType: 'ApplicationComponent', name: 'Beta' });
    const gamma = create({ type: 'createElementInModel', elementType: 'ApplicationComponent', name: 'Gamma' });
    const state = structuredClone(store.snapshot);
    const properties = new Map([
      [alpha.elementId, [{ key: 'owner', value: 'Alpha owner' }, { key: 'retained', value: 'alpha' }]],
      [beta.elementId, [{ key: 'retained', value: 'beta' }]],
      [gamma.elementId, [{ key: 'owner', value: 'Gamma owner' }, { key: 'retained', value: 'gamma' }]]
    ]);
    for (const element of state.elements) element.properties = properties.get(element.id) || [];
    assert.equal(new Set(state.elements.map(item => item.type)).size, 1, 'missing owner key is tested across objects of one type');
    const inputBytes = Buffer.from(serializeProjectFile(state));
    const saveModel = async () => {
      await openFileDialog(page);
      const pending = page.waitForEvent('download');
      await page.locator('#save-project').click();
      const download = await pending;
      const bytes = await readFile(await download.path());
      await page.locator('#file-dialog [data-close]').click();
      return bytes;
    };
    const row = id => page.locator('.catalog button[data-element-id="' + id + '"]');
    const selectPair = async (firstId, secondId) => {
      await row(firstId).click();
      await row(secondId).click({ modifiers: ['Control'] });
      assert.ok((await page.locator('#catalog-selection-status').textContent()).includes('Выбрано в дереве: 2.'));
    };
    const openEditor = async primaryId => {
      await row(primaryId).click({ button: 'right' });
      const action = page.locator('#context-menu [data-context-action="properties"]');
      await action.waitFor({ state: 'visible' });
      await action.click();
      const summary = page.locator('#catalog-selection-details');
      await page.locator('#catalog-selection-dialog').waitFor({ state: 'visible' });
      assert.ok((await summary.textContent()).includes('Область: видимые объекты дерева. Выбрано 2;'));
      assert.ok((await summary.textContent()).includes('есть у 1 из 2'));
      await page.locator('#catalog-selection-edit').click();
      const dialog = page.locator('#advanced-search-dialog');
      await dialog.waitFor({ state: 'visible' });
      assert.equal(await dialog.evaluate(element => element.open), true);
      assert.equal(await page.locator('#advanced-property-scope').inputValue(), 'catalog');
      const propertyControls = page.locator('#advanced-search-properties');
      assert.equal(await propertyControls.evaluate(details => details.open), false);
      await propertyControls.locator(':scope > summary').click();
      for (const selector of ['#advanced-property-key', '#advanced-property-new-key', '#advanced-property-rename', '#advanced-property-remove']) {
        await page.locator(selector).waitFor({ state: 'visible' });
      }
      const common = await page.locator('#advanced-property-common').textContent();
      assert.ok(common.includes('Область изменений: 2 объектов.'));
      assert.ok(common.includes('owner: есть не у всех'));
      assert.ok(common.includes('владельцев 1, записей 1'));
      assert.equal(await page.locator('#advanced-property-key').evaluate(input => getComputedStyle(input.closest('label')).display), 'flex',
        'property controls use the narrow stacked layout');
    };

    await page.goto(url);
    await page.locator('.mobile-tabs button[data-panel="catalog"]').click();
    assert.equal(await page.evaluate(() => document.body.dataset.mobilePanel), 'catalog');
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'partial-properties.arkita', mimeType: 'application/json', buffer: inputBytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    await page.locator('.mobile-tabs button[data-panel="catalog"]').click();
    assert.equal(await page.evaluate(() => document.body.dataset.mobilePanel), 'catalog', 'reopen the narrow catalogue after loading the project');
    await page.locator('.catalog details').evaluateAll(items => items.forEach(item => { item.open = true; }));
    await row(alpha.elementId).waitFor({ state: 'visible' });
    const initialHistory = await page.locator('#history-state').textContent();
    assert.equal(await page.locator('#undo').isDisabled(), true);
    const baselineBytes = await saveModel();
    assert.deepEqual(baselineBytes, inputBytes);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');

    await selectPair(alpha.elementId, beta.elementId);
    await openEditor(alpha.elementId);
    await page.locator('#advanced-property-key').fill('owner');
    await page.locator('#advanced-property-new-key').fill('owner-renamed');
    await page.locator('#advanced-property-rename').click();
    const renamePreview = page.locator('#advanced-search-preview');
    assert.equal(await renamePreview.isVisible(), true);
    assert.equal(await page.locator('#advanced-search-apply').isVisible(), true);
    assert.equal(await page.locator('#advanced-search-apply').isEnabled(), true);
    assert.ok((await renamePreview.locator('h3').textContent()).includes('Будут изменены объекты: 1'));
    const renameTargets = await renamePreview.locator('details > summary').allTextContents();
    assert.equal(renameTargets.length, 1);
    assert.ok(renameTargets[0].includes(alpha.elementId));
    assert.ok(!renameTargets[0].includes(beta.elementId));
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    await page.keyboard.press('Escape');
    await page.locator('#advanced-search-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#history-state').textContent(), initialHistory);
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.deepEqual(await saveModel(), baselineBytes, 'Escape discards a partial rename preview without writing model data');

    await selectPair(beta.elementId, gamma.elementId);
    await openEditor(beta.elementId);
    await page.locator('#advanced-property-key').fill('owner');
    await page.locator('#advanced-property-remove').click();
    const removePreview = page.locator('#advanced-search-preview');
    assert.equal(await removePreview.isVisible(), true);
    assert.equal(await page.locator('#advanced-search-apply').isVisible(), true);
    assert.equal(await page.locator('#advanced-search-apply').isEnabled(), true);
    assert.ok((await removePreview.locator('h3').textContent()).includes('Будут изменены объекты: 1'));
    const removeTargets = await removePreview.locator('details > summary').allTextContents();
    assert.equal(removeTargets.length, 1);
    assert.ok(removeTargets[0].includes(gamma.elementId));
    assert.ok(!removeTargets[0].includes(beta.elementId));
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#history-state').textContent(), initialHistory);
    await page.locator('#advanced-search-apply').click();
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'true');
    assert.match(await page.locator('#history-state').textContent(), /1 действий/);
    assert.equal(await page.locator('#undo').isDisabled(), false);
    await page.locator('#advanced-search-close').click();
    await page.locator('#advanced-search-dialog').waitFor({ state: 'hidden' });
    const appliedBytes = await saveModel();
    const expected = structuredClone(state);
    expected.elements.find(item => item.id === gamma.elementId).properties =
      expected.elements.find(item => item.id === gamma.elementId).properties.filter(item => item.key !== 'owner');
    assert.deepEqual(appliedBytes, Buffer.from(serializeProjectFile(expected)), 'only the available property owner changes; no mixed placeholder is stored');
    const applied = deserializeProjectFile(appliedBytes);
    assert.deepEqual(applied.elements.find(item => item.id === alpha.elementId).properties, properties.get(alpha.elementId));
    assert.deepEqual(applied.elements.find(item => item.id === beta.elementId).properties, properties.get(beta.elementId));
    assert.deepEqual(applied.elements.find(item => item.id === gamma.elementId).properties, [{ key: 'retained', value: 'gamma' }]);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    await page.locator('#undo').click();
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'true');
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    assert.deepEqual(await saveModel(), baselineBytes, 'one Undo restores the exact input bytes');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.deepEqual(errors, [], 'narrow catalog editing reports no renderer errors');
  } finally {
    await page.close();
  }
}

async function verifyGalleryKeyboard(browser, url) {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  try {
    const state = conceptProject(), duplicateName = 'Одинаковое имя галереи';
    state.views.forEach(entry => { entry.view.name = duplicateName; });
    const bytes = Buffer.from(serializeProjectFile(state));
    const viewIds = state.views.map(entry => entry.view.id).sort((a, b) => a.localeCompare(b));
    assert.equal(viewIds.length, 2, 'synthetic fixture has exactly two same-name views');
    const [firstId, targetId] = viewIds;

    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'gallery-keyboard.arkita', mimeType: 'application/json', buffer: bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    await page.locator('#view-tabs [data-view-id="' + firstId + '"]').click();
    assert.equal(await page.locator('#view-tabs [aria-selected="true"]').getAttribute('data-view-id'), firstId);

    const readState = () => page.evaluate(() => ({
      dirty: document.querySelector('#file-state').dataset.dirty,
      history: document.querySelector('#history-state').textContent,
      undoDisabled: document.querySelector('#undo').disabled,
      redoDisabled: document.querySelector('#redo').disabled
    }));
    const before = await readState();
    assert.equal(before.dirty, 'false');
    assert.equal(before.undoDisabled, true);
    assert.equal(before.redoDisabled, true);

    const viewMenu = page.locator('.app-menu').filter({ has: page.locator('[data-command="zoom-in"]') });
    await viewMenu.locator(':scope > summary').click();
    await page.getByRole('button', { name: 'Галерея видов…', exact: true }).click();
    const dialog = page.locator('#model-gallery-dialog');
    await dialog.waitFor({ state: 'visible' });
    const list = page.locator('#model-gallery-list'), cards = list.locator(':scope > li > button');
    assert.equal(await cards.count(), 2, 'both same-name view cards are shown together');
    assert.deepEqual(await cards.evaluateAll(items => items.map(item => item.dataset.viewId)), viewIds);

    const first = cards.nth(0), target = cards.nth(1);
    for (const [card, viewId] of [[first, firstId], [target, targetId]]) {
      assert.ok((await card.innerText()).includes(duplicateName), 'view name is visible without hover');
      assert.ok((await card.innerText()).includes(viewId), 'exact view ID is visible without hover');
      assert.equal(await list.getByRole('button', { name: new RegExp(viewId) }).count(), 1, 'accessible button name distinguishes the exact ID without hover');
      assert.equal(await card.evaluate(item => item.matches(':hover')), false, 'accessible name does not depend on hover');
    }

    assert.equal(await page.locator('#model-gallery-folder').evaluate(item => item === document.activeElement), true, 'opening the gallery focuses its folder control');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await first.evaluate(item => item === document.activeElement), true, 'real Tab reaches the first gallery card');
    const focusPaint = item => item.evaluate(element => ({
      focusVisible: element.matches(':focus-visible'),
      outlineStyle: getComputedStyle(element).outlineStyle,
      outlineWidth: getComputedStyle(element).outlineWidth
    }));
    assert.deepEqual(await focusPaint(first), { focusVisible: true, outlineStyle: 'solid', outlineWidth: '3px' });
    await page.keyboard.press('ArrowDown');
    assert.equal(await target.evaluate(item => item === document.activeElement), true, 'real ArrowDown focuses the distinct same-name view');
    assert.deepEqual(await focusPaint(target), { focusVisible: true, outlineStyle: 'solid', outlineWidth: '3px' });
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#view-tabs [aria-selected="true"]').getAttribute('data-view-id'), targetId, 'real Enter opens the exact focused view ID');
    assert.deepEqual(await readState(), before, 'keyboard navigation preserves clean state and history');

    await openFileDialog(page);
    const pending = page.waitForEvent('download');
    await page.locator('#save-project').click();
    const download = await pending;
    assert.equal(await download.failure(), null);
    const savedBytes = await readFile(await download.path());
    await page.locator('#file-dialog [data-close]').click();
    assert.deepEqual(savedBytes, bytes, 'gallery navigation preserves exact serialized view layout');
    assert.deepEqual(await readState(), before, 'saving after navigation preserves dirty and undo/redo state');
    assert.deepEqual(errors, [], 'gallery keyboard navigation reports no renderer errors');
  } finally {
    await page.close();
  }
}

async function run() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    throw new BlockedError('Playwright is not installed. Run npm ci --ignore-scripts, then npm exec playwright install chromium.');
  }

  const server = spawn(process.execPath, [fileURLToPath(new URL('../serve.mjs', import.meta.url))], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit']
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Renderer server did not become ready within 10 seconds.')), 10_000);
      server.stdout.setEncoding('utf8');
      server.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/schemka-model-ui\/index\.html/);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(new Error(`Renderer server exited before ready (${code}).`)); });
    });

    try {
      browser = await chromium.launch({ headless: true });
    } catch (error) {
      throw new BlockedError(`Chromium runtime is unavailable: ${error.message}. Run npm exec playwright install chromium and install the documented Linux system dependencies.`);
    }
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10_000);
    const pageErrors = [], failedRequests = [], watch = target => {
      target.on('pageerror', error => pageErrors.push(error.message));
      target.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
      target.on('requestfailed', request => failedRequests.push(request.url()));
      target.on('response', response => { if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`); });
    };
    watch(page);

    const saveThroughBrowser = async () => {
      await openFileDialog(page);
      const pending = page.waitForEvent('download');
      await page.locator('#save-project').click();
      const download = await pending;
      const bytes = await readFile(await download.path());
      await page.locator('#file-dialog [data-close]').click();
      return bytes;
    };

    await page.goto(url);
    await page.locator('#canvas .node').first().waitFor();
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'false');
    assert.equal(await page.locator('#file-state').textContent(), 'Учебный пример · файл не скачан');

    const initialBytes = await saveThroughBrowser();
    const initial = deserializeProjectFile(initialBytes);
    assert.equal(initial.views.length, 2, 'synthetic demo starts with two views');
    assert.ok(initial.relationships.length > 0, 'synthetic demo contains relationships');
    const firstConcepts = new Set(initial.views[0].occurrences.map(item => item.concept.id));
    assert.ok(initial.views[1].occurrences.some(item => firstConcepts.has(item.concept.id)), 'both views share a concept');
    const initialViewIds = initial.views.map(item => item.view.id);
    const initialActiveViewId = await page.locator('#view-tabs [aria-selected="true"]').getAttribute('data-view-id');
    const initialHistory = await page.locator('#history-state').textContent();
    const helpDrawing = page.locator('#canvas .node').first();
    await helpDrawing.click();
    const helpSelection = async () => page.locator('#canvas .selected[data-kind]').evaluateAll(items =>
      items.map(item => `${item.dataset.kind}:${item.dataset.id}`).sort()
    );
    const selectedBeforeHelp = await helpSelection();
    assert.ok(selectedBeforeHelp.length, 'synthetic drawing is selected before contextual help');

    const expectF1Article = async (topic, title) => {
      await page.keyboard.press('F1');
      const dialog = page.locator('#help-dialog');
      await dialog.waitFor({ state: 'visible' });
      assert.deepEqual(await page.locator('dialog[open]').evaluateAll(items => items.map(item => item.id)), ['help-dialog'], 'F1 opens help without running a menu command');
      assert.equal(await page.locator('#help-article h3').textContent(), title, 'F1 selects the contextual help article');
      const selectedTopic = page.locator(`[data-help-topic="${topic}"]`);
      assert.equal(await selectedTopic.getAttribute('aria-pressed'), 'true');
      assert.equal(await selectedTopic.evaluate(element => element === document.activeElement), true, 'F1 focuses the selected help topic');
      assert.equal(await page.locator('.help-navigation').isVisible(), true, 'contextual help keeps common navigation');
      await page.evaluate(() => {
        const dialog = document.querySelector('#help-dialog');
        window.__helpDialogCloseObserved = false;
        dialog.addEventListener('close', () => {
          window.__helpDialogCloseObserved = true;
        }, { once: true });
      });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => window.__helpDialogCloseObserved === true);
    };
    const checkMenuHelp = async (command, topic, title) => {
      const menu = page.locator('.app-menu').filter({ has: page.locator(`[data-command="${command}"]`) });
      const summary = menu.locator(':scope > summary'), item = menu.locator(`[data-command="${command}"]`);
      await summary.focus();
      await page.keyboard.press('Enter');
      for (let attempt = 0; attempt < 24; attempt += 1) {
        if (await item.evaluate(element => element === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      assert.equal(await item.evaluate(element => element === document.activeElement), true, 'keyboard reaches menu command ' + command);
      await expectF1Article(topic, title);
      assert.equal(await summary.evaluate(element => element === document.activeElement), true, 'Escape restores focus to the menu heading');
    };
    await checkMenuHelp('smart-link-dialog', 'palette', 'Создание элементов и связей');
    await checkMenuHelp('file-button', 'files', 'Сохранение и восстановление');
    await checkMenuHelp('save', 'files', 'Сохранение и восстановление');
    await checkMenuHelp('model-search-focus', 'catalog', 'Каталог и поиск');
    await checkMenuHelp('inspector-button', 'properties', 'Документация и свойства');
    await checkMenuHelp('new-view', 'views', 'Представления и viewpoint');
    await checkMenuHelp('git-button', 'git', 'Работа через Git');
    await checkMenuHelp('fragment-copy', 'clipboard', 'Копирование фрагмента');
    await checkMenuHelp('workspace-button', 'workspace', 'Панели и клавиатура');
    await checkMenuHelp('about-button', 'overview', 'Начало работы');

    const canvasHelp = page.locator('#canvas');
    await canvasHelp.focus();
    await expectF1Article('canvas', 'Диаграмма и выбор');
    assert.equal(await canvasHelp.evaluate(element => element === document.activeElement), true, 'Escape restores Canvas focus');
    assert.deepEqual(await helpSelection(), selectedBeforeHelp, 'F1 leaves selected drawings unchanged');
    assert.match(await page.locator('#help-article').textContent(), /положение — рисунку в конкретном виде/);
    assert.doesNotMatch(await page.locator('#help-article').textContent(), /ArchiMate 3\.2/);

    const activeView = initial.views.find(item => item.view.id === initialActiveViewId);
    const helpRelationship = initial.relationships.find(item => item.type === 'Serving' && item.label === 'обслуживает');
    assert.ok(helpRelationship, 'synthetic help relationship has an exact semantic identity');
    const connectionId = activeView?.connections.find(item => item.relationshipId === helpRelationship.id)?.id;
    assert.ok(connectionId, 'active view renders the exact help relationship');
    const connectionDrawing = page.locator('#canvas [data-kind="connection"][data-id="' + connectionId + '"]');
    assert.equal(await connectionDrawing.count(), 1, 'the exact saved connection is rendered in the active view');
    await connectionDrawing.click();
    const connectionSelection = await helpSelection();
    assert.deepEqual(connectionSelection, ['connection:' + connectionId]);
    await checkMenuHelp('save', 'files', 'Сохранение и восстановление');
    assert.deepEqual(await helpSelection(), connectionSelection, 'explicit command help keeps the connection selected');
    await connectionDrawing.focus();
    assert.equal(await connectionDrawing.evaluate(element => element === document.activeElement), true, 'the selected SVG connection receives focus');
    await expectF1Article('properties', 'Документация и свойства');
    const propertiesHelp = await page.locator('#help-article').textContent();
    assert.match(propertiesHelp, /Имя, документация и пользовательские свойства относятся к показанному владельцу/);
    assert.doesNotMatch(propertiesHelp, /ArchiMate 3\.2/);
    assert.equal(await connectionDrawing.evaluate(element => element === document.activeElement), true, 'Escape restores focus to the selected SVG connection');
    assert.deepEqual(await helpSelection(), connectionSelection, 'connection selection is preserved');
    assert.equal(await page.locator('#view-tabs [aria-selected="true"]').getAttribute('data-view-id'), initialActiveViewId, 'F1 keeps the active view');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'contextual F1 does not dirty the model');
    assert.equal(await page.locator('#history-state').textContent(), initialHistory, 'contextual F1 preserves command history');
    assert.deepEqual(await saveThroughBrowser(), initialBytes, 'contextual F1 preserves exact saved model bytes');

    const templateMenu = page.locator('.app-menu').filter({ has: page.locator('#templates-button') });
    if (!(await templateMenu.evaluate(menu => menu.open))) await templateMenu.locator(':scope > summary').click();
    await page.locator('#templates-button').click();
    await page.locator('#templates-dialog').waitFor({ state: 'visible' });
    await page.getByText('Сохранить и изменить шаблон', { exact: true }).click();
    await page.locator('#template-name').fill('Browser smoke template');
    const keyViewId = initialViewIds[1];
    await page.locator('#template-key-view').selectOption(keyViewId);
    await page.locator('#template-save-current').click();

    const templateLibraryBytes = await page.evaluate(() => localStorage.getItem('arkita.templates.v1'));
    assert.ok(templateLibraryBytes, 'saved template is present in the local library');
    const templateLibrary = JSON.parse(templateLibraryBytes);
    assert.equal(templateLibrary.templates.length, 1);
    const savedTemplate = readTemplate(templateLibrary.templates[0]);
    assert.equal(savedTemplate.metadata.keyViewId, keyViewId);
    assert.deepEqual(savedTemplate.snapshot.views.map(item => item.view.id), initialViewIds);

    const previewView = page.locator('#template-preview-view');
    const preview = page.locator('#template-preview');
    const previewSnapshot = async () => {
      const source = await preview.getAttribute('src');
      assert.ok(source?.startsWith('data:image/svg+xml;charset=utf-8,'));
      return page.evaluate(encoded => {
        const svg = new DOMParser().parseFromString(decodeURIComponent(encoded), 'image/svg+xml').documentElement;
        return {
          title: svg.children[0]?.localName === 'title' ? svg.children[0].textContent : null,
          transforms: Array.from(svg.querySelectorAll(':scope > g[transform]')).map(group => group.getAttribute('transform')),
          text: Array.from(svg.querySelectorAll('text')).map(item => item.textContent).join(' ')
        };
      }, source.slice(source.indexOf(',') + 1));
    };
    const detailOnly = initial.views[1].occurrences.find(item =>
      !initial.views[0].occurrences.some(other => other.concept.id === item.concept.id)
    );
    assert.ok(detailOnly, 'synthetic detail view has a unique concept');
    const detailConcept = initial.elements.find(item => item.id === detailOnly.concept.id);
    assert.ok(detailConcept);
    const detailLabel = detailOnly.text ?? detailOnly.name ?? detailConcept.name;
    assert.ok(detailLabel, 'detail-only concept has visible text');
    const firstView = savedTemplate.snapshot.views.find(item => item.view.id === initialViewIds[0]);
    const detailView = savedTemplate.snapshot.views.find(item => item.view.id === initialViewIds[1]);
    assert.ok(firstView && detailView);
    const firstBounds = firstView.occurrences[0].bounds;
    const detailBounds = detailView.occurrences.find(item => item.concept.id === detailOnly.concept.id).bounds;
    const firstTransform = 'translate(' + firstBounds.x + ' ' + firstBounds.y + ')';
    const detailTransform = 'translate(' + detailBounds.x + ' ' + detailBounds.y + ')';
    assert.deepEqual(
      await previewView.locator('option').evaluateAll(options => options.map(option => option.value)),
      initialViewIds
    );
    assert.equal(await previewView.inputValue(), keyViewId, 'key view ID selects the initial preview');
    assert.equal(await preview.getAttribute('alt'), 'Предпросмотр: ' + initial.views[1].view.name);
    const keyViewSVG = await previewSnapshot();
    assert.equal(keyViewSVG.title, initial.views[1].view.name, 'decoded SVG root title follows the key view');
    assert.ok(keyViewSVG.transforms.includes(detailTransform), 'detail preview SVG includes its drawing group geometry');
    assert.ok(keyViewSVG.text.includes(detailLabel), 'detail preview SVG renders its unique concept');

    const previewPanel = await previewView.locator('xpath=ancestor::details[1]').boundingBox();
    const title = await page.locator('#templates-title').boundingBox();
    assert.ok(previewPanel && title, 'preview panel and dialog title are visible');
    const outside = { x: title.x + title.width / 2, y: title.y + title.height / 2 };
    assert.ok(
      outside.x < previewPanel.x || outside.x > previewPanel.x + previewPanel.width ||
        outside.y < previewPanel.y || outside.y > previewPanel.y + previewPanel.height,
      'keyboard navigation is exercised with the pointer outside the preview panel'
    );

    await previewView.focus();
    await page.mouse.move(outside.x, outside.y);
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(viewId => document.querySelector('#template-preview-view')?.value === viewId, initialViewIds[0]);
    assert.equal(await preview.getAttribute('alt'), 'Предпросмотр: ' + initial.views[0].view.name);
    const firstViewSVG = await previewSnapshot();
    assert.equal(firstViewSVG.title, initial.views[0].view.name, 'decoded SVG root title follows the selected view');
    assert.ok(firstViewSVG.transforms.includes(firstTransform), 'first-view SVG includes its drawing group geometry');
    assert.ok(!firstViewSVG.text.includes(detailLabel), 'first-view SVG excludes the detail-only concept');
    assert.notDeepEqual(firstViewSVG, keyViewSVG, 'view selection changes rendered SVG content');

    const previewSize = page.locator('#template-preview-size');
    const widthBefore = await preview.evaluate(image => image.width);
    await previewSize.focus();
    await page.mouse.move(outside.x, outside.y);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(width => document.querySelector('#template-preview')?.width === width, widthBefore + 1);

    await page.locator('#templates-close').click();
    await page.locator('#templates-dialog').waitFor({ state: 'hidden' });
    if (await templateMenu.evaluate(menu => menu.open)) await templateMenu.locator(':scope > summary').click();
    assert.deepEqual(await saveThroughBrowser(), initialBytes, 'template preview leaves model bytes unchanged');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#history-state').textContent(), initialHistory);

    await page.locator('#new-view').click();
    await page.locator('#new-view-name').fill('Cancelled view');
    await page.keyboard.press('Escape');
    await page.locator('#view-dialog').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'new-view');
    assert.equal(await page.locator('.view-tab').count(), 1);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#history-state').textContent(), initialHistory);

    await page.locator('#new-view').click();
    await page.locator('#new-view-name').fill('Browser smoke view');
    await page.locator('#view-submit').click();
    const addExisting = page.locator('.tree-add-element').first();
    await addExisting.waitFor({ state: 'visible' });
    await addExisting.click();
    assert.equal(await page.locator('.view-tab').count(), 2);

    const savedBytes = await saveThroughBrowser();
    const saved = deserializeProjectFile(savedBytes);
    assert.equal(saved.views.length, 3);
    assert.deepEqual(saved.views.filter(item => initialViewIds.includes(item.view.id)), initial.views);
    assert.deepEqual(saved.elements, initial.elements, 'adding a shared occurrence does not duplicate concepts');
    assert.deepEqual(saved.relationships, initial.relationships, 'existing relationships retain their IDs and data');
    const newView = saved.views.find(item => !initialViewIds.includes(item.view.id));
    assert.ok(newView, 'new view has a stable ID');
    assert.equal(newView.occurrences.length, 1);
    assert.ok(initial.elements.some(item => item.id === newView.occurrences[0].concept.id), 'new view reuses an existing concept ID');

    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'browser-smoke.arkita', mimeType: 'application/json', buffer: savedBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.view-tab').count(), 1);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');

    const reopenedBytes = await saveThroughBrowser();
    assert.deepEqual(reopenedBytes, savedBytes, 'browser save → open → save preserves exact model bytes');
    const incoming = createStore(createProject('Incoming scope model'));
    const sourceProjectId = incoming.snapshot.project.id;
    const sourceFolderId = incoming.execute({ type: 'createFolder', name: 'Incoming-only folder' }, incoming.revision).created.folderId;
    const scopeBytes = serializeProjectFile(incoming.snapshot), scopePage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    scopePage.setDefaultTimeout(10_000); watch(scopePage);
    await scopePage.addInitScript(bytes => { window.schemkaDesktop = { readExternalFiles: async () => ({ status: 'opened', files: [{ name: 'scope.arkita', bytes: Uint8Array.from(bytes) }] }) }; }, Array.from(scopeBytes));
    await scopePage.goto(url); await scopePage.locator('#canvas .node').first().waitFor();
    const scopeHistory = await scopePage.locator('#history-state').textContent();
    await scopePage.locator('.app-menu summary').first().click(); await scopePage.locator('#interchange-button').click(); await scopePage.locator('#interchange-action').selectOption('native');
    await scopePage.locator('#interchange-folders').uncheck(); await scopePage.locator('#interchange-prepare').click();
    const scopeReport = scopePage.locator('#interchange-report'), scopeText = await scopeReport.textContent();
    assert.match(scopeText, /Сохранённые записи целевой модели/); assert.match(scopeText, /Пропущенные входящие записи/);
    assert.match(scopeText, /Incoming scope model/); assert.match(scopeText, /Incoming-only folder/);
    assert.ok(scopeText.includes(sourceProjectId)); assert.ok(scopeText.includes(sourceFolderId)); assert.match(scopeText, /целевой записи нет/);
    assert.equal(await scopePage.locator('#interchange-apply').isDisabled(), true, 'scope-only identical import stays a no-op');
    const summary = scopeReport.locator('details > summary'); await summary.focus(); await scopePage.keyboard.press('Enter');
    assert.equal(await scopeReport.locator('details').getAttribute('open'), '');
    assert.equal(await scopePage.evaluate(() => document.activeElement?.tagName.toLowerCase()), 'summary', 'keyboard expansion keeps focus on the scope control');
    const applyButton = scopePage.locator('#interchange-apply'); await applyButton.evaluate(element => element.scrollIntoView({ block: 'nearest' }));
    const applyRect = await applyButton.evaluate(element => { const button = element.getBoundingClientRect(), dialog = document.querySelector('#interchange-dialog').getBoundingClientRect(); return { top: button.top, bottom: button.bottom, dialogTop: dialog.top, dialogBottom: dialog.bottom }; });
    assert.ok(applyRect.top >= applyRect.dialogTop && applyRect.bottom <= applyRect.dialogBottom, 'preview scroll keeps dialog actions reachable');
    await scopePage.keyboard.press('Escape'); await scopePage.locator('#interchange-dialog').waitFor({ state: 'hidden' });
    assert.equal(await scopePage.locator('#history-state').textContent(), scopeHistory); assert.equal(await scopePage.locator('#file-state').getAttribute('data-dirty'), 'false');
    const imageStore = createStore(initial), runImageCommand = command => imageStore.execute(command, imageStore.revision);
    const originalSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#123456"/></svg>';
    const sharedAssetId = runImageCommand({ type: 'createAsset', name: 'Shared.svg', mediaType: 'image/svg+xml', data: Buffer.from(originalSvg).toString('base64') }).created.assetId;
    const sharedDrawings = initial.views.slice(0, 2).map(({ view }, index) => ({
      viewId: view.id,
      drawingId: runImageCommand({ type: 'createVisualNode', viewId: view.id, kind: 'image', assetId: sharedAssetId, bounds: { x: 100 + index * 120, y: 100, width: 100, height: 80 } }).created.visualNodeId
    }));
    const imageFixtureBytes = Buffer.from(serializeProjectFile(imageStore.snapshot));
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'shared-image.arkita', mimeType: 'application/json', buffer: imageFixtureBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });

    const visualTools = page.locator('#visual-tools');
    if (!(await visualTools.evaluate(details => details.open))) await visualTools.locator(':scope > summary').click();
    await page.locator('#visual-assets-button').click();
    const replacementSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="10" fill="#abcdef"/></svg>';
    const replacementFile = page.waitForEvent('filechooser');
    await page.locator(`#visual-replace-asset-${sharedAssetId}`).click();
    await (await replacementFile).setFiles({ name: 'Replacement.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(replacementSvg) });
    await page.locator('#visual-apply').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#visual-apply').textContent(), 'Заменить для всех использований');
    await page.locator('#visual-apply').click();
    const replacementData = Buffer.from(replacementSvg).toString('base64');
    const replacementPreview = page.locator('#visual-assets li').filter({
      has: page.locator(`#visual-replace-asset-${sharedAssetId}`)
    }).locator('img');
    await replacementPreview.waitFor({ state: 'visible' });
    await replacementPreview.evaluate(image => image.decode());
    assert.equal(await replacementPreview.isVisible(), true, 'replacement SVG is visible in the refreshed gallery');
    assert.equal(await replacementPreview.getAttribute('src'), `data:image/svg+xml;base64,${replacementData}`, 'gallery preview uses the replacement SVG bytes');
    assert.deepEqual(await replacementPreview.evaluate(image => [image.naturalWidth, image.naturalHeight]), [20, 20], 'gallery preview decodes at the replacement SVG dimensions');
    await page.locator('#visual-cancel').click();
    await page.locator('#visual-dialog').waitFor({ state: 'hidden' });

    await page.locator('#open-all-views').click();
    await page.locator('#open-views-dialog [data-confirm]').click();
    await page.locator('#open-views-dialog').waitFor({ state: 'hidden' });
    const readCenterPixel = async locator => {
      const screenshot = await locator.screenshot();
      return page.evaluate(async encoded => {
        const image = new Image();
        image.src = `data:image/png;base64,${encoded}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        return Array.from(context.getImageData(Math.floor(image.naturalWidth / 2), Math.floor(image.naturalHeight / 2), 1, 1).data);
      }, screenshot.toString('base64'));
    };
    for (const { viewId, drawingId } of sharedDrawings) {
      await page.locator(`#tab-${viewId}`).click();
      const renderedImage = page.locator(`#canvas [data-id="${drawingId}"] image.drawing-image`);
      await renderedImage.waitFor({ state: 'visible' });
      assert.equal(await renderedImage.isVisible(), true, `image drawing ${drawingId} is visible in view ${viewId}`);
      assert.equal(await renderedImage.getAttribute('href'), `data:image/svg+xml;base64,${replacementData}`, `image drawing ${drawingId} in view ${viewId} renders the replacement SVG`);
      assert.deepEqual(await readCenterPixel(renderedImage), [171, 205, 239, 255], `rendered center pixel in view ${viewId} matches replacement SVG color #abcdef`);
    }

    const replacedBytes = await saveThroughBrowser();
    const replaced = deserializeProjectFile(replacedBytes), asset = replaced.assets.find(item => item.id === sharedAssetId);
    assert.deepEqual({ id: asset?.id, name: asset?.name, mediaType: asset?.mediaType, data: asset?.data }, {
      id: sharedAssetId, name: 'Shared.svg', mediaType: 'image/svg+xml', data: Buffer.from(replacementSvg).toString('base64')
    });
    for (const { viewId, drawingId } of sharedDrawings) {
      const drawing = replaced.views.find(entry => entry.view.id === viewId)?.visualNodes.find(item => item.id === drawingId);
      assert.equal(drawing?.assetId, sharedAssetId, 'both original drawings still reference the same asset ID');
    }
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'shared-image.arkita', mimeType: 'application/json', buffer: replacedBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.deepEqual(await saveThroughBrowser(), replacedBytes, 'ordinary Save → Open → Save preserves the replaced shared image bytes, ID and references');
    await verifyFragmentClipboard(browser,url);
    await verifyClipboardImageScale(browser,url);
    await verifyReportPdf(browser);
    await verifyReportQueryNavigation(browser);
    await verifyReportPreviewStyles(browser, url);
    await verifyCatalogCategoryVisibility(browser, url);

    const { endpointFixture } = await import('./endpoint-fixture.js');
    const endpoint = endpointFixture(), endpointStore = createStore(endpoint.state);
    const group = endpointStore.execute({ type: 'createVisualNode', viewId: endpoint.viewId, kind: 'group', name: 'Chromium Shift-drop target', bounds: { x: 600, y: 250, width: 350, height: 300 } }, endpointStore.revision).created;
    const endpointBytes = Buffer.from(serializeProjectFile(endpointStore.snapshot)), beforeEndpoint = deserializeProjectFile(endpointBytes);
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'magic-connector-group.arkita', mimeType: 'application/json', buffer: endpointBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    await page.locator('[data-view-scope="tree"][data-view-id="' + endpoint.viewId + '"]').click();
    const sourceId = endpoint.items[0].occurrenceId;
    const sourceShape = page.locator('#canvas [data-kind="occurrence"][data-id="' + sourceId + '"] .node-box');
    const groupShape = page.locator('#canvas [data-kind="visualNode"][data-id="' + group.visualNodeId + '"] .node-box');
    await sourceShape.waitFor({ state: 'visible' });
    await groupShape.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#undo').isDisabled(), true, 'opening the synthetic fixture starts with empty history');
    const relationshipPalette = page.locator('[data-palette-group="relationships"]');
    if (!(await relationshipPalette.evaluate(details => details.open))) await page.locator('#palette-relationships-title').click();
    const sourceBox = await sourceShape.boundingBox(), groupBox = await groupShape.boundingBox();
    assert.ok(sourceBox && groupBox, 'source and target visual group have real Chromium bounds after opening the relationship palette');

    await page.locator('#smart-link-tool').click();
    if (await page.locator('#magic-order-dialog').isVisible()) {
      await page.locator('#magic-order-type').selectOption('Access');
      await page.locator('#magic-order-apply').click();
    }
    await page.locator('#canvas.smart-link-armed').waitFor();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.locator('#canvas .smart-link-preview').waitFor({ state: 'attached' });
    await page.keyboard.down('Shift');
    const dropPoint = { x: groupBox.x + groupBox.width / 2, y: groupBox.y + groupBox.height / 2 };
    await page.mouse.move(dropPoint.x, dropPoint.y);
    const actualHit = await page.evaluate(({ x, y }) => {
      const target = document.elementFromPoint(x, y)?.closest('[data-id]');
      return target ? { kind: target.dataset.kind, id: target.dataset.id } : null;
    }, dropPoint);
    assert.deepEqual(actualHit, { kind: 'visualNode', id: group.visualNodeId }, 'real Chromium elementFromPoint hits the requested visual group');
    await page.mouse.up();
    await page.keyboard.up('Shift');

    await page.locator('#diagram-tools-dialog').waitFor({ state: 'visible' });
    await page.locator('#diagram-search').fill('DataObject');
    await page.locator('#diagram-type').selectOption('DataObject');
    await page.locator('#diagram-relationship-search').fill('Access');
    await page.locator('#diagram-relationship').selectOption('Access');
    assert.equal(await page.locator('#diagram-source').inputValue(), sourceId);
    assert.equal(await page.locator('#diagram-source').isDisabled(), true);
    await page.locator('#diagram-name').fill('Chromium created endpoint');
    await page.locator('#diagram-relationship-label').fill('Uses');
    assert.equal(await page.locator('#diagram-tools-apply').isDisabled(), false, 'the allowed atomic creation can be applied');
    await page.locator('#diagram-tools-apply').click();
    await page.locator('#diagram-tools-dialog').waitFor({ state: 'hidden' });

    const endpointCreatedBytes = await saveThroughBrowser();
    const endpointCreated = deserializeProjectFile(endpointCreatedBytes);
    const endpointElement = endpointCreated.elements.find(item => !beforeEndpoint.elements.some(old => old.id === item.id));
    assert.ok(endpointElement, 'atomic create adds an element');
    assert.equal(endpointElement.type, 'DataObject');
    assert.equal(endpointElement.name, 'Chromium created endpoint');
    const endpointRelationship = endpointCreated.relationships.find(item => !beforeEndpoint.relationships.some(old => old.id === item.id));
    assert.ok(endpointRelationship, 'atomic create adds a relationship');
    assert.equal(endpointRelationship.type, 'Access');
    assert.equal(endpointRelationship.label, 'Uses');
    const endpointView = endpointCreated.views.find(item => item.view.id === endpoint.viewId);
    const endpointDrawing = endpointView.occurrences.find(item => item.concept.id === endpointElement.id);
    assert.deepEqual(endpointDrawing.parent, { kind: 'visualNode', id: group.visualNodeId }, 'saved occurrence keeps the exact visual group hit as its parent');
    const endpointConnection = endpointView.connections.find(item => item.relationshipId === endpointRelationship.id);
    assert.ok(endpointConnection, 'atomic relationship has a connection in the selected view');
    assert.deepEqual(endpointConnection.source, { kind: 'occurrence', id: sourceId });
    assert.deepEqual(endpointConnection.target, { kind: 'occurrence', id: endpointDrawing.id });
    assert.equal(await page.locator('#undo').isDisabled(), false, 'the atomic edit creates one undoable action');
    await page.locator('#undo').click();
    assert.deepEqual(await saveThroughBrowser(), endpointBytes, 'one Undo restores the exact synthetic input bytes');
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    const automationBaselineBytes = await saveThroughBrowser();
    const automationBaseline = deserializeProjectFile(automationBaselineBytes);
    const automationTarget = automationBaseline.elements[0];
    assert.ok(automationTarget, 'synthetic model provides an element for the batch property change');
    const automationPropertyKey = 'qaSmoke';
    const automationPropertyValue = 'applied';
    const automationPrefix = 'Automation smoke · ';
    const automationHistory = await page.locator('#history-state').textContent();
    const additionalMenu = page.locator('.app-menu').filter({ has: page.locator('#automation-button') });
    if (!(await additionalMenu.evaluate(menu => menu.open))) await additionalMenu.locator(':scope > summary').click();
    await page.locator('#automation-button').click();
    await page.locator('#automation-dialog').waitFor({ state: 'visible' });
    const installDetails = page.locator('#automation-dialog details').filter({ hasText: 'Установить или обновить пакет' });
    if (!(await installDetails.evaluate(section => section.open))) await installDetails.locator(':scope > summary').click();
    const automationManifest = {
      ...EXAMPLE_AUTOMATION,
      id: 'arkita.smoke-batch',
      name: 'Chromium batch smoke',
      capabilities: ['model.read', 'model.write'],
      steps: [
        { action: 'rename', query: { kind: 'project' }, prefix: automationPrefix },
        { action: 'setProperty', query: { kind: 'element', ids: [automationTarget.id] }, key: automationPropertyKey, value: automationPropertyValue }
      ]
    };
    await page.locator('#automation-editor').fill(JSON.stringify(automationManifest));
    await page.locator('#automation-inspect').click();
    await page.locator('#automation-install-consent').check();
    await page.locator('#automation-install').click();
    await page.locator('#automation-enabled').check();
    await page.locator('#automation-run').click();
    await page.waitForFunction(() => document.querySelector('#automation-feedback')?.textContent.includes('Проверьте изменения'));
    const automationPreview = JSON.parse(await page.locator('#automation-report').textContent());
    assert.equal(automationPreview.changes.length, 2, 'preview lists both batch changes');
    const projectPreview = automationPreview.changes[0].owners.find(change => change.kind === 'project' && change.id === automationBaseline.project.id);
    assert.ok(projectPreview, 'preview identifies the project by stable ID');
    assert.equal(projectPreview.before.name, automationBaseline.project.name);
    assert.equal(projectPreview.after.name, automationPrefix + automationBaseline.project.name);
    const propertyPreview = automationPreview.changes[1].owners.find(change => change.kind === 'element' && change.id === automationTarget.id);
    assert.ok(propertyPreview, 'preview identifies the target element by stable ID');
    const propertyValue = properties => Array.isArray(properties)
      ? properties.find(entry => entry.key === automationPropertyKey)?.value
      : properties?.[automationPropertyKey];
    assert.equal(propertyValue(propertyPreview.after.properties), automationPropertyValue);
    assert.equal(await page.locator('#project-name').textContent(), automationBaseline.project.name, 'preview has not changed the project');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#history-state').textContent(), automationHistory);
    assert.equal(await page.locator('#undo').isDisabled(), true, 'preview adds no history entry');
    assert.equal(await page.locator('#automation-apply').isDisabled(), true, 'Apply requires explicit consent');
    await page.locator('#automation-apply-consent').check();
    await page.locator('#automation-apply').click();
    assert.equal(await page.locator('#project-name').textContent(), automationPrefix + automationBaseline.project.name);
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'true');
    assert.equal(await page.locator('#undo').isDisabled(), false, 'the applied batch is undoable');
    await page.locator('#automation-close').click();
    await page.locator('#automation-dialog').waitFor({ state: 'hidden' });
    if (await additionalMenu.evaluate(menu => menu.open)) await additionalMenu.locator(':scope > summary').click();

    const appliedBytes = await saveThroughBrowser();
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'ordinary Save marks the applied state clean');
    const applied = deserializeProjectFile(appliedBytes);
    assert.equal(applied.project.name, automationPrefix + automationBaseline.project.name);
    const appliedElement = applied.elements.find(item => item.id === automationTarget.id);
    assert.ok(appliedElement, 'ordinary Save preserves the target element ID');
    assert.equal(propertyValue(appliedElement.properties), automationPropertyValue);
    await page.locator('#undo').click();
    await page.waitForFunction(() => document.querySelector('#file-state')?.dataset.dirty === 'true');
    assert.equal(await page.locator('#project-name').textContent(), automationBaseline.project.name, 'one Undo restores the baseline project name');
    assert.equal(await page.locator('#redo').isDisabled(), false, 'the applied batch remains available to Redo');
    assert.deepEqual(await saveThroughBrowser(), automationBaselineBytes, 'one Undo restores baseline bytes before reopen');

    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'automation-applied.arkita', mimeType: 'application/json', buffer: appliedBytes });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'reopen starts a fresh history');
    assert.deepEqual(await saveThroughBrowser(), appliedBytes, 'ordinary Save → reopen → Save preserves exact applied bytes');
const canvas = canvasFixture();
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'canvas-smoke.arkita', mimeType: 'application/json', buffer: canvas.bytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    const line = page.locator('#canvas [data-kind="visualConnector"][data-id="' + canvas.sourceConnector + '"]');
    await line.waitFor();
    assert.equal(await line.locator('.relationship-label').textContent(), 'Source label · Team A');
    if (!(await visualTools.evaluate(details => details.open))) await visualTools.locator(':scope > summary').click();
    await line.focus();
    await page.keyboard.press('Enter');
    assert.equal(await line.getAttribute('aria-pressed'), 'true', 'keyboard selection exposes the drawing actions');
    assert.equal(await page.locator('#visual-style').isEnabled(), true, 'selection enables drawing style actions');
    const linePaint = await line.evaluate(group => {
      const selected = getComputedStyle(group.querySelector('.line'));
      const host = document.createElementNS('http://www.w3.org/2000/svg', 'g'), probe = group.cloneNode(true);
      probe.classList.remove('selected'); probe.removeAttribute('aria-pressed'); probe.removeAttribute('data-id');
      host.style.display = 'none'; host.setAttribute('aria-hidden', 'true'); host.append(probe); group.ownerSVGElement.append(host);
      try {
        const normal = getComputedStyle(probe.querySelector('.line'));
        return { normal: { stroke: normal.stroke, width: normal.strokeWidth, dash: normal.strokeDasharray }, selected: { stroke: selected.stroke, width: selected.strokeWidth } };
      } finally { host.remove(); }
    });
    assert.notEqual(linePaint.normal.width, linePaint.selected.width, 'the fixture exposes the selected-line CSS override');
    await page.locator('#visual-style').click();
    const styleReadout = page.locator('#visual-effective-style'), lineSummary = await styleReadout.textContent();
    assert.match(lineSummary, /без временной подсветки выбора/i);
    assert.match(lineSummary, /маршрут/i);
    assert.ok(lineSummary.includes(linePaint.normal.stroke));
    assert.ok(lineSummary.includes(`толщина ${linePaint.normal.width}`));
    assert.equal(lineSummary.includes(`толщина ${linePaint.selected.width}`), false, 'selection width is not reported as a drawing value');
    if (linePaint.normal.dash) assert.ok(lineSummary.includes(linePaint.normal.dash));
    assert.equal(await line.getAttribute('aria-pressed'), 'true', 'reading style preserves live selection');
    await page.locator('#visual-cancel').click();
    assert.equal(await line.getAttribute('aria-pressed'), 'true', 'Cancel preserves live selection');
    await page.locator('#visual-style').click();
    const template = page.locator('#visual-labelTemplate');
    await template.fill('${missing}');
    assert.match(await page.locator('#visual-label-template-diagnostic').textContent(), /Неизвестное поле/);
    await page.locator('#visual-apply').click();
    assert.equal(await line.locator('.relationship-label').textContent(), 'Source label');
    assert.match(await line.getAttribute('aria-description'), /Неизвестное поле/);
    await page.locator('#undo').click();
    assert.equal(await line.locator('.relationship-label').textContent(), 'Source label · Team A');

    const brushBytes = await saveThroughBrowser();
    const brushHistory = await page.locator('#history-state').textContent();
    const brushSourceId = await line.getAttribute('data-id');
    await page.locator('#visual-style').click();
    await page.locator('#visual-style-copy').click();
    const sample = page.locator('#visual-style-sample-status'), paste = page.locator('#visual-style-paste');
    await sample.waitFor({ state: 'visible' });
    assert.equal(await sample.getAttribute('role'), 'status');
    const describedBy = (await paste.getAttribute('aria-describedby') || '').split(/\s+/);
    assert.ok(describedBy.includes('visual-style-sample-status'));
    assert.ok((await sample.textContent()).includes(brushSourceId));
    assert.match(await sample.textContent(), /Source label/);
    assert.match(await sample.textContent(), /линия|соединител/i);
    await setStatusBar(page, false);
    assert.equal(await page.locator('.statusbar').isVisible(), false, 'the actual status-bar preference hides the footer');
    assert.equal(await sample.isVisible(), true, 'the sample remains visible beside brush controls');
    const compatibleLine = page.locator('#canvas [data-kind="visualConnector"][data-id="' + canvas.compatibleConnector + '"]');
    await compatibleLine.click();
    assert.equal(await compatibleLine.getAttribute('aria-pressed'), 'true');
    assert.equal(await paste.isEnabled(), true, 'a different line target is compatible with the sampled line');
    const incompatibleNode = page.locator('#canvas [data-kind="visualNode"][data-id="' + canvas.target + '"]');
    await incompatibleNode.click();
    assert.equal(await incompatibleNode.getAttribute('aria-pressed'), 'true');
    assert.equal(await paste.isDisabled(), true, 'a node target is incompatible with the sampled line');
    assert.match(await sample.textContent(), /выберите.*лини|только.*лини/i, 'the disabled Paste control has a human-readable explanation');
    await compatibleLine.click();
    assert.equal(await paste.isEnabled(), true);
    await page.locator('#visual-style-clear').click();
    assert.equal(await paste.isDisabled(), true);
    assert.equal(await page.locator('#visual-style-clear').isDisabled(), true);
    assert.equal(await sample.evaluate(element => element === document.activeElement), true, 'clearing the sample keeps keyboard focus in the live status');
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false');
    assert.deepEqual(await saveThroughBrowser(), brushBytes, 'sampling, readiness and clear preserve exact model bytes');
    assert.equal(await page.locator('#history-state').textContent(), brushHistory, 'sampling and target readiness do not change history');
    await setStatusBar(page, true);
    assert.equal(await page.locator('.statusbar').isVisible(), true, 'restore the status bar for the rest of the smoke');

    const block = page.locator(`[data-kind="visualNode"][data-id="${canvas.block}"]`);
    await page.evaluate(() => document.activeElement?.blur());
    let tabCount = 0;
    for (; tabCount < 160; tabCount++) {
      await page.keyboard.press('Tab');
      if (await block.evaluate(item => item === document.activeElement)) break;
    }
    assert.ok(tabCount < 160, 'Tab traversal reaches the Canvas instruction block');
    assert.equal(await page.locator('#context-hints-panel').isVisible(), false, 'hints start closed in the fresh browser profile');
    await page.keyboard.press('Enter');
    assert.equal(await block.getAttribute('aria-pressed'), 'true');
    const instruction = page.locator('#context-hints-instruction');
    assert.equal(await instruction.isVisible(), true);
    assert.equal(await block.evaluate(item => item === document.activeElement), true, 'showing the instruction preserves keyboard focus');
    assert.match(await instruction.textContent(), /Purpose/);
    assert.ok(await instruction.locator('strong').count());
    assert.equal(await instruction.locator('script').count(), 0);
    assert.equal(await page.evaluate(() => window.canvasPwned), undefined);
    assert.deepEqual(await saveThroughBrowser(), canvas.bytes, 'Canvas hints and Undo leave portable model bytes intact');
    assert.deepEqual(deserializeProjectFile(canvas.bytes).views[0].visualNodes.find(item => item.id === canvas.block).instruction, '**Purpose**\n\n<script>window.canvasPwned = true</script>');

    await block.click();
    assert.equal(await block.getAttribute('aria-pressed'), 'true');
    const nodePaint = await block.evaluate(group => {
      const shape = group.querySelector('.node-box'), selected = getComputedStyle(shape);
      const host = document.createElementNS('http://www.w3.org/2000/svg', 'g'), probe = group.cloneNode(true);
      probe.classList.remove('selected'); probe.removeAttribute('aria-pressed'); probe.removeAttribute('data-id');
      host.style.display = 'none'; host.setAttribute('aria-hidden', 'true'); host.append(probe); group.ownerSVGElement.append(host);
      try {
        const normal = getComputedStyle(probe.querySelector('.node-box'));
        return { normal: { fill: normal.fill, stroke: normal.stroke, width: normal.strokeWidth }, selected: { width: selected.strokeWidth } };
      } finally { host.remove(); }
    });
    assert.notEqual(nodePaint.normal.width, nodePaint.selected.width, 'the fixture exposes the selected-node CSS override');
    await page.locator('#visual-style').click();
    const nodeSummary = await page.locator('#visual-effective-style').textContent();
    assert.match(nodeSummary, /без временной подсветки выбора/i);
    assert.doesNotMatch(nodeSummary, /маршрут/i);
    assert.ok(nodeSummary.includes(nodePaint.normal.fill));
    assert.ok(nodeSummary.includes(nodePaint.normal.stroke));
    assert.ok(nodeSummary.includes(`толщина ${nodePaint.normal.width}`));
    assert.equal(nodeSummary.includes(`толщина ${nodePaint.selected.width}`), false, 'selection width is not reported as a drawing value');
    assert.equal(await block.getAttribute('aria-pressed'), 'true', 'reading style preserves live selection');
    await page.locator('#visual-cancel').click();
    assert.equal(await block.getAttribute('aria-pressed'), 'true', 'Cancel preserves live selection');


    const catalogDuplicateStore = createStore(createProject('Synthetic catalog duplication'));
    const addCatalogDuplicateCommand = command => catalogDuplicateStore.execute(command, catalogDuplicateStore.revision).created;
    const catalogDuplicateViewId = addCatalogDuplicateCommand({ type: 'createView', name: 'Primary' }).viewId;
    const catalogDuplicateSource = addCatalogDuplicateCommand({
      type: 'createElementAndOccurrence', viewId: catalogDuplicateViewId, elementType: 'ApplicationComponent',
      name: 'Source', documentation: 'Retained documentation', properties: [{ key: 'owner', value: 'Ops' }],
      bounds: { x: 80, y: 80, width: 160, height: 80 }
    });
    const catalogDuplicateTarget = addCatalogDuplicateCommand({
      type: 'createElementAndOccurrence', viewId: catalogDuplicateViewId, elementType: 'ApplicationComponent',
      name: 'Target', bounds: { x: 320, y: 80, width: 160, height: 80 }
    });
    const catalogDuplicateSecondViewId = addCatalogDuplicateCommand({ type: 'createView', name: 'Secondary' }).viewId;
    for (const concept of [catalogDuplicateSource, catalogDuplicateTarget]) {
      addCatalogDuplicateCommand({
        type: 'addOccurrence', viewId: catalogDuplicateSecondViewId,
        concept: { kind: 'element', id: concept.elementId }, bounds: { x: 80, y: 80, width: 160, height: 80 }
      });
    }
    addCatalogDuplicateCommand({
      type: 'createRelationshipAndConnection', viewId: catalogDuplicateViewId, relationshipType: 'Association',
      label: 'Uses', source: { kind: 'occurrence', id: catalogDuplicateSource.occurrenceId },
      target: { kind: 'occurrence', id: catalogDuplicateTarget.occurrenceId }
    });
    const catalogDuplicateBytes = Buffer.from(serializeProjectFile(catalogDuplicateStore.snapshot));
    const catalogDuplicateBaseline = deserializeProjectFile(catalogDuplicateBytes);
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'catalog-duplicate.arkita', mimeType: 'application/json', buffer: catalogDuplicateBytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#undo').isDisabled(), true, 'loaded catalog fixture starts with empty history');
    const catalogDuplicateHistory = await page.locator('#history-state').textContent();
    const catalogDuplicateDialog = page.locator('#catalog-folder-dialog');
    const openCatalogDuplicatePreview = async () => {
      const sourceRow = page.locator('#catalog-folders-host [data-element-id="' + catalogDuplicateSource.elementId + '"]');
      await sourceRow.waitFor({ state: 'visible' });
      await sourceRow.click({ button: 'right' });
      const duplicateAction = page.locator('#context-menu [data-context-action="duplicate-concept"]');
      await duplicateAction.waitFor({ state: 'visible' });
      await duplicateAction.click();
      await catalogDuplicateDialog.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#catalog-folder-title').textContent(), 'Дублировать объект');
      const preview = page.locator('#catalog-folder-fields p');
      await preview.waitFor({ state: 'visible' });
      const previewBounds = await preview.boundingBox();
      assert.ok(previewBounds && previewBounds.width > 0 && previewBounds.height > 0, 'duplicate preview has visible rendered bounds');
      assert.match(await preview.textContent(), /Изображений: 2/i, 'preview counts drawings across both views');
      assert.match(await preview.textContent(), /Отношений: 1/i, 'preview counts the retained relationship');
      assert.match(await preview.textContent(), /останутся у исходного объекта/i, 'preview explains what stays with the source');
      assert.equal(await page.locator('#catalog-folder-apply').textContent(), 'Создать копию');
    };
    await openCatalogDuplicatePreview();
    assert.equal(await page.locator('#file-state').getAttribute('data-dirty'), 'false', 'opening preview does not dirty the file');
    assert.deepEqual(await page.locator('#history-state').textContent(), catalogDuplicateHistory);
    await catalogDuplicateDialog.getByRole('button', { name: 'Отмена', exact: true }).click();
    await catalogDuplicateDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#undo').isDisabled(), true, 'Cancel adds no undo entry');
    assert.deepEqual(await page.locator('#history-state').textContent(), catalogDuplicateHistory);
    assert.deepEqual(await saveThroughBrowser(), catalogDuplicateBytes, 'Cancel preserves exact source bytes');

    await openCatalogDuplicatePreview();
    await page.locator('#catalog-folder-apply').click();
    await catalogDuplicateDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#undo').isDisabled(), false, 'confirm creates one undoable command');
    const catalogDuplicateResultBytes = await saveThroughBrowser();
    const catalogDuplicateResult = deserializeProjectFile(catalogDuplicateResultBytes);
    const catalogDuplicateCopies = catalogDuplicateResult.elements.filter(item =>
      !catalogDuplicateBaseline.elements.some(original => original.id === item.id)
    );
    assert.equal(catalogDuplicateCopies.length, 1, 'confirm creates one independent concept');
    const catalogDuplicateCopy = catalogDuplicateCopies[0];
    assert.equal(catalogDuplicateCopy.name, 'Source — копия');
    assert.equal(catalogDuplicateCopy.type, 'ApplicationComponent');
    assert.equal(catalogDuplicateCopy.documentation, 'Retained documentation');
    assert.deepEqual(catalogDuplicateCopy.properties, [{ key: 'owner', value: 'Ops' }]);
    assert.deepEqual(catalogDuplicateResult.relationships, catalogDuplicateBaseline.relationships, 'existing relationship remains with source');
    assert.equal(catalogDuplicateResult.views.reduce((count, entry) =>
      count + entry.occurrences.filter(item => item.concept.id === catalogDuplicateCopy.id).length, 0
    ), 0, 'duplicate starts without drawings');
    await page.locator('#undo').click();
    assert.equal(await page.locator('#undo').isDisabled(), true);
    assert.equal(await page.locator('#redo').isDisabled(), false);
    assert.deepEqual(await saveThroughBrowser(), catalogDuplicateBytes, 'one Undo restores exact source bytes');

    const markerStore = createStore(createProject('Synthetic global unused marker'));
    const markerCommand = command => markerStore.execute(command, markerStore.revision).created;
    const markerFirstView = markerCommand({ type: 'createView', name: 'Marker primary' }).viewId;
    const markerSecondView = markerCommand({ type: 'createView', name: 'Marker secondary' }).viewId;
    const markerSourceFirst = markerCommand({
      type: 'createElementAndOccurrence', viewId: markerFirstView, elementType: 'ApplicationComponent',
      name: 'Shared marker source', bounds: { x: 80, y: 80, width: 180, height: 90 }
    });
    const markerTargetFirst = markerCommand({
      type: 'createElementAndOccurrence', viewId: markerFirstView, elementType: 'ApplicationComponent',
      name: 'Shared marker target', bounds: { x: 360, y: 80, width: 180, height: 90 }
    });
    const markerRelationshipId = markerCommand({
      type: 'createRelationshipAndConnection', viewId: markerFirstView, relationshipType: 'Association',
      label: 'Shared relationship', source: { kind: 'occurrence', id: markerSourceFirst.occurrenceId },
      target: { kind: 'occurrence', id: markerTargetFirst.occurrenceId }
    }).relationshipId;
    const markerSourceSecond = markerCommand({
      type: 'addOccurrence', viewId: markerSecondView,
      concept: { kind: 'element', id: markerSourceFirst.elementId },
      bounds: { x: 80, y: 80, width: 180, height: 90 }
    });
    const markerTargetSecond = markerCommand({
      type: 'addOccurrence', viewId: markerSecondView,
      concept: { kind: 'element', id: markerTargetFirst.elementId },
      bounds: { x: 360, y: 80, width: 180, height: 90 }
    });
    markerCommand({
      type: 'addConnection', viewId: markerSecondView, relationshipId: markerRelationshipId,
      source: { kind: 'occurrence', id: markerSourceSecond.occurrenceId },
      target: { kind: 'occurrence', id: markerTargetSecond.occurrenceId }
    });
    const markerUnusedElementId = markerCommand({
      type: 'createElementInModel', elementType: 'Node', name: 'Unused marker concept'
    }).elementId;
    const markerFixtureBytes = Buffer.from(serializeProjectFile(markerStore.snapshot));
    const markerFixture = deserializeProjectFile(markerFixtureBytes);
    assert.equal(markerFixture.views.length, 2, 'global marker fixture has two views');
    assert.deepEqual(markerFixture.views.map(entry =>
      entry.occurrences.filter(item => item.concept.id === markerSourceFirst.elementId).length
    ), [1, 1], 'shared concept has drawings in both views');
    assert.deepEqual(markerFixture.views.map(entry =>
      entry.connections.filter(item => item.relationshipId === markerRelationshipId).length
    ), [1, 1], 'shared relationship has connections in both views');
    assert.ok(!markerFixture.views.some(entry =>
      entry.occurrences.some(item => item.concept.id === markerUnusedElementId)
    ), 'unused concept has no drawing in either view');

    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({
      name: 'global-unused-marker.arkita', mimeType: 'application/json', buffer: markerFixtureBytes
    });
    await page.locator('#load-project').waitFor({ state: 'visible' });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#undo').isDisabled(), true, 'marker fixture opens with empty history');
    assert.deepEqual(await saveThroughBrowser(), markerFixtureBytes, 'renderer Save preserves the original marker fixture Blob');

    const markerElementRow = page.locator('#catalog-folders-host [data-element-id="' + markerSourceFirst.elementId + '"]');
    const markerRelationshipRow = page.locator('#catalog-folders-host [data-relationship-id="' + markerRelationshipId + '"]');
    const markerUnusedRow = page.locator('#catalog-folders-host [data-element-id="' + markerUnusedElementId + '"]');
    const expectMarker = async (row, unused, description) => {
      await row.waitFor({ state: 'visible' });
      assert.equal(await row.getAttribute('data-unused'), String(unused), description + ' global state');
      const badge = row.locator('.unused-marker');
      assert.equal(await badge.isVisible(), unused, description + ' marker visibility');
      if (unused) assert.equal(await badge.textContent(), '∅', description + ' displays the unused marker');
    };
    const selectMarkerView = async viewId => {
      await page.locator('[data-view-scope="tree"][data-view-id="' + viewId + '"]').click();
    };
    const removeMarkerOccurrence = async (viewId, occurrenceId) => {
      await selectMarkerView(viewId);
      const drawing = page.locator('#canvas [data-kind="occurrence"][data-id="' + occurrenceId + '"] .node-box');
      await drawing.waitFor({ state: 'visible' });
      await drawing.click();
      await page.keyboard.press('Delete');
      const dialog = page.locator('#delete-dialog');
      await dialog.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#delete-title').textContent(), 'Убрать экземпляр из вида?');
      await page.locator('#delete-confirm').click();
      await dialog.waitFor({ state: 'hidden' });
    };

    await selectMarkerView(markerFirstView);
    await expectMarker(markerElementRow, false, 'shared element starts used');
    await expectMarker(markerRelationshipRow, false, 'shared relationship starts used');
    await expectMarker(markerUnusedRow, true, 'separate concept starts unused');
    await removeMarkerOccurrence(markerFirstView, markerSourceFirst.occurrenceId);
    await expectMarker(markerElementRow, false, 'first drawing removal leaves the element used');
    await expectMarker(markerRelationshipRow, false, 'first connection removal leaves the relationship used');
    await selectMarkerView(markerSecondView);
    await expectMarker(markerElementRow, false, 'element marker is global after switching views');
    await expectMarker(markerRelationshipRow, false, 'relationship marker is global after switching views');
    await removeMarkerOccurrence(markerSecondView, markerSourceSecond.occurrenceId);
    await expectMarker(markerElementRow, true, 'last drawing removal marks the shared element unused');
    await expectMarker(markerRelationshipRow, true, 'last connection removal marks the relationship unused');
    await selectMarkerView(markerFirstView);
    await expectMarker(markerElementRow, true, 'unused element marker persists in the first view');
    await expectMarker(markerRelationshipRow, true, 'unused relationship marker persists in the first view');
    await selectMarkerView(markerSecondView);
    await expectMarker(markerElementRow, true, 'unused element marker persists in the second view');
    await expectMarker(markerRelationshipRow, true, 'unused relationship marker persists in the second view');

    await page.locator('#undo').click();
    await expectMarker(markerElementRow, false, 'Undo restores the last shared element drawing');
    await expectMarker(markerRelationshipRow, false, 'Undo restores its dependent relationship connection');
    await page.locator('#undo').click();
    await expectMarker(markerElementRow, false, 'second Undo restores the first shared element drawing');
    await expectMarker(markerRelationshipRow, false, 'second Undo restores the first relationship connection');
    assert.equal(await page.locator('#undo').isDisabled(), true, 'both deletion commands are undone');
    assert.deepEqual(await saveThroughBrowser(), markerFixtureBytes, 'Undo of both Delete actions restores the original fixture Blob exactly');

    await selectMarkerView(markerFirstView);
    await expectMarker(markerUnusedRow, true, 'unused concept marker returns before UI Add');
    await page.locator('#catalog-folders-host [data-add-element-id="' + markerUnusedElementId + '"]').click();
    await expectMarker(markerUnusedRow, false, 'UI Add clears the unused concept marker');
    const markerAfterAddBytes = await saveThroughBrowser();
    const markerAfterAdd = deserializeProjectFile(markerAfterAddBytes);
    assert.notDeepEqual(markerAfterAddBytes, markerFixtureBytes, 'UI Add changes the saved fixture Blob');
    const markerAddedView = markerAfterAdd.views.find(entry => entry.view.id === markerFirstView);
    assert.equal(markerAddedView.occurrences.filter(item => item.concept.id === markerUnusedElementId).length, 1,
      'Save Blob readback contains exactly one new occurrence for the added concept');
    await page.locator('#undo').click();
    await expectMarker(markerUnusedRow, true, 'Undo restores the unused concept marker');
    assert.deepEqual(await saveThroughBrowser(), markerFixtureBytes, 'Undo of UI Add restores the same original fixture Blob exactly');

    const ellipseStore = createStore(createProject('Synthetic ellipse appearance'));
    const addShape = command => ellipseStore.execute(command, ellipseStore.revision).created;
    const { viewId: ellipseView } = addShape({ type: 'createView', name: 'Ellipse appearance' });
    const shapeIds = ['Ellipse', 'Rounded', 'Custom'].map((name, index) => addShape({
      type: 'createElementAndOccurrence', viewId: ellipseView, elementType: 'Role', name,
      bounds: { x: 40 + index * 150, y: 40, width: 120, height: 80 }
    }).occurrenceId);
    const ellipseProject = structuredClone(ellipseStore.snapshot);
    const shapes = ellipseProject.views.find(entry => entry.view.id === ellipseView).occurrences;
    const paints = [{ shape: 'ellipse' }, { shape: 'rounded' }, { shape: 'ellipse', fill: '#aabbcc', stroke: '#223344' }];
    shapeIds.forEach((id, index) => { shapes.find(item => item.id === id).style = paints[index]; });
    const tableConceptId = shapes.find(item => item.id === shapeIds[0]).concept.id;
    ellipseProject.elements.find(item => item.id === tableConceptId).properties = [{ key: 'Theme proof', value: 'Preserved' }];
    const ellipseBytes = Buffer.from(serializeProjectFile(ellipseProject));
    await openFileDialog(page);
    await page.locator('#project-file').setInputFiles({ name: 'ellipse.arkita', mimeType: 'application/json', buffer: ellipseBytes });
    await page.locator('#load-project').click();
    await page.locator('#file-dialog').waitFor({ state: 'hidden' });

    const [ellipse, rounded, custom] = shapeIds.map(id => page.locator(`#canvas [data-kind="occurrence"][data-id="${id}"]`));
    const outline = group => group.locator('.custom-drawing-shape');
    const appearance = group => outline(group).evaluate(shape => {
      const style = getComputedStyle(shape);
      return { fill: style.fill, stroke: style.stroke, width: style.strokeWidth, dash: style.strokeDasharray };
    });
    const luminance = paint => {
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(paint);
      assert.ok(rgb, `expected opaque RGB, got ${paint}`);
      return [0.2126, 0.7152, 0.0722].reduce((value, weight, index) => {
        const channel = Number(rgb[index + 1]) / 255;
        return value + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
      }, 0);
    };
    const contrastRatio = (foreground, background) => {
      const [one, two] = [luminance(foreground), luminance(background)];
      return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
    };
    for (const theme of ['dark', 'light']) {
      const themeControl = page.locator('#theme-mode');
      await themeControl.selectOption(theme);
      await themeControl.focus();
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      for (const group of [ellipse, rounded, custom]) {
        assert.equal(await group.evaluate(item => item.matches(':focus, :focus-visible, .selected, [aria-pressed="true"]')),
          false, `${theme}: baseline shapes have neither focus nor selection`);
      }
      const disabledUndo = page.locator('#undo');
      assert.equal(await disabledUndo.isDisabled(), true, `${theme}: the empty-history Undo control is disabled`);
      assert.equal(await disabledUndo.isVisible(), true, `${theme}: disabled Undo remains visible`);
      const disabledOpacity = await disabledUndo.evaluate(item => getComputedStyle(item).opacity);
      const enabledOpacity = await page.locator('#help-button').evaluate(item => getComputedStyle(item).opacity);
      assert.equal(disabledOpacity, '0.43', `${theme}: disabled Undo has the authored disabled treatment`);
      assert.notEqual(disabledOpacity, enabledOpacity, `${theme}: disabled Undo is distinguishable from an enabled control`);
      const normal = await appearance(rounded);
      assert.notEqual(normal.stroke, 'none', `${theme}: reference Role has a visible border`);
      assert.deepEqual(await appearance(ellipse), normal, `${theme}: unstyled ellipse matches the Role notation paint`);
      const explicit = await appearance(custom);
      assert.deepEqual([explicit.fill, explicit.stroke], ['rgb(170, 187, 204)', 'rgb(34, 51, 68)']);

      await openFileDialog(page);
      const svgDetails = page.locator('#svg-export');
      if (!await svgDetails.evaluate(details => details.open)) await svgDetails.locator('summary').click();
      const pendingSvg = page.waitForEvent('download');
      await page.locator('#download-svg').click();
      const svgBytes = await readFile(await (await pendingSvg).path(), 'utf8');
      await page.locator('#file-dialog [data-close]').click();
      const exported = new JSDOM(svgBytes, { contentType: 'image/svg+xml' });
      const exportedGroup = name => [...exported.window.document.querySelectorAll('g > title')]
        .find(title => title.textContent === name).parentElement;
      const exportedEllipse = exportedGroup('Ellipse').querySelector(':scope > ellipse');
      assert.deepEqual(['rx', 'ry', 'fill', 'stroke'].map(key => exportedEllipse.getAttribute(key)), ['60', '40', normal.fill, normal.stroke]);
      const exportedCustom = exportedGroup('Custom').querySelector(':scope > ellipse');
      assert.deepEqual(['fill', 'stroke'].map(key => exportedCustom.getAttribute(key)), [explicit.fill, explicit.stroke]);
      const caption = [...exportedGroup('Ellipse').querySelectorAll('text')].find(item => item.textContent === 'Ellipse');
      const lights = [luminance(caption.getAttribute('fill')), luminance(exportedEllipse.getAttribute('fill'))];
      assert.ok((Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05) >= 4.5, `${theme}: exported ellipse caption is readable`);
      exported.window.close();

      await page.keyboard.press('Tab');
      await ellipse.focus();
      assert.equal(await ellipse.evaluate(item => item.matches(':focus-visible')), true, `${theme}: ellipse has keyboard focus`);
      const focused = await appearance(ellipse);
      assert.notEqual(focused.stroke, normal.stroke, `${theme}: focus changes the ellipse border`);
      assert.notEqual(focused.dash, 'none', `${theme}: focus has a dashed outline`);
      await page.keyboard.press('Enter');
      assert.equal(await ellipse.getAttribute('aria-pressed'), 'true');
      await page.getByText('Правка', { exact: true }).click();
      await page.locator('[data-command="inspector-button"]').click();
      const propertyTable = page.locator('#inspector-content .property-table');
      await propertyTable.waitFor({ state: 'visible' });
      assert.equal(await propertyTable.locator('tbody tr').count(), 1, `${theme}: inspector shows the synthetic property row`);
      assert.equal(await propertyTable.locator('tbody th').textContent(), 'Theme proof');
      assert.equal(await propertyTable.locator('tbody td').textContent(), 'Preserved');
      const tablePaint = await propertyTable.evaluate(table => {
        const name = table.querySelector('tbody th'), value = table.querySelector('tbody td');
        return {
          nameText: getComputedStyle(name).color,
          nameFill: getComputedStyle(name).backgroundColor,
          valueText: getComputedStyle(value).color,
          surface: getComputedStyle(table.closest('dialog')).backgroundColor
        };
      });
      assert.ok(contrastRatio(tablePaint.nameText, tablePaint.nameFill) >= 4.5, `${theme}: property table heading is readable`);
      assert.ok(contrastRatio(tablePaint.valueText, tablePaint.surface) >= 4.5, `${theme}: property table value is readable`);
      await page.locator('#inspector-close').click();
      await page.locator('#inspector-panel').waitFor({ state: 'hidden' });
      await page.locator('#theme-mode').focus();
      const selected = await appearance(ellipse);
      assert.equal(selected.stroke, focused.stroke, `${theme}: selection retains the notation highlight`);
      assert.notEqual(selected.width, normal.width, `${theme}: selected border is thicker`);
      await ellipse.focus();
      await page.keyboard.press('Escape');
      assert.equal(await ellipse.getAttribute('aria-pressed'), 'false');
    }
    assert.equal(await page.locator('#undo').isDisabled(), true, 'theme, focus and SVG export leave history empty');
    assert.deepEqual(await saveThroughBrowser(), ellipseBytes, 'ellipse appearance checks preserve model bytes');

    await verifyConnectionDetails(browser, url);
    await verifyGalleryKeyboard(browser, url);
    await verifyOfflineContextHints(browser, url);
    await verifyTutorialHandoffs(browser, url);
    await verifyCanvasPaneDetach(browser, url);
    await verifyZoomControls(browser, url);
    await verifyPartialCatalogProperties(browser, url);
    assert.deepEqual(pageErrors, [], 'renderer reports no uncaught errors');
    assert.deepEqual(failedRequests, [], 'renderer reports no failed or HTTP error requests');
    console.log(`PASS: browser renderer smoke · Chromium ${browser.version()} · shared-image Save/Open/Save, A4 report PDF, query navigation, same-name gallery Tab/ArrowDown/Enter exact-ID focus/accessibility/bytes/history, Magic Connector Shift-drop/hit/exact-parent/Undo, Automation batch preview/Apply/Save/Open/Save/Undo, Canvas line-label diagnostics/Undo, hover/focus connection endpoints and cross-window tooltip preference adoption, selection-effect and bend-focus visibility in both themes, keyboard Canvas instructions, native scope details, keyboard/focus, global unused marker across views/Delete/Undo, UI Add/Undo and ellipse notation paint/focus/SVG in both themes, editable zoom/shortcuts/limits/pointer anchor; partial catalog property scope/cancel/Apply/Undo at narrow width; tutorial handoffs and New/Example Cancel preserve dirty-model bytes/history`);
  } finally {
    await browser?.close();
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      await new Promise(resolve => server.once('exit', resolve));
    }
  }
}

try {
  await run();
} catch (error) {
  const blocked = error instanceof BlockedError;
  console.error(`${blocked ? 'BLOCKED' : 'FAIL'}: ${error.message}`);
  if (!blocked && error.stack) console.error(error.stack);
  process.exitCode = blocked ? 2 : 1;
}

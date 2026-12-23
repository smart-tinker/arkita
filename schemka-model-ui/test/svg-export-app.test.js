import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, setStoredGeometry } from './app-test-fixture.js';
import { svgExportProject } from '../fixtures/svg-export-project.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/index.js';
import { exportViewSvg } from '../src/svg-export.js';
import { connectionGeometry, viewGeometryBounds } from '../src/connection-geometry.js';
import { createController } from '../src/controller.js';
import { createProject, createStore, CURRENT_CATALOG } from '../../schemka-model-core/src/index.js';
import { fixtureId } from '../../schemka-model-core/fixtures/relationship-project.js';
import { outlineSvgText } from '../src/svg-text-outlines.js';
import { outlineTextRuns } from '../../electron/text-outline-service.mjs';
import { assertSvgExport } from '../src/svg-export.js';
import { MARKER_KINDS, relationMarkerUrl } from '../src/relation-markers.js';
import { notationRelationship } from '../src/notation.js';

function loadStyle(h) {
  const style = h.document.createElement('style'); style.textContent = readFileSync(new URL('../style.css', import.meta.url), 'utf8'); h.document.head.append(style);
}
const svgDocument = (h, text) => new h.window.DOMParser().parseFromString(text, 'image/svg+xml');

test('actual app canvas SVG snapshot retains only active projection, junctions, self-links, anchors and both geometry modes', async t => {
  const h = await setup(t), fixture = svgExportProject(), bytes = serializeProjectFile(fixture.state);
  loadStyle(h); await h.load(bytes);
  const controller = createController(createStore(fixture.state)), view = controller.view;
  assert.equal(view.occurrences.length, 5); assert.equal(view.connections.length, 5);
  for (const stored of [false, true]) {
    setStoredGeometry(h, stored);
    const canvas = h.$('canvas'), group = canvas.querySelector(`[data-id="${fixture.draws.A}"]`);
    group.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const prior = canvas.outerHTML, history = h.$('history-state').textContent;
    for (const theme of ['light', 'dark']) {
      h.document.documentElement.dataset.theme = theme;
      const text = exportViewSvg({ canvas, bounds: viewGeometryBounds(view.occurrences, view.connections, () => 0, stored), title: view.view.name });
      const exported = svgDocument(h, text);
      assert.equal(exported.querySelector('parsererror'), null);
      assert.equal([...exported.documentElement.children].filter(item => item.localName === 'g').length, 10);
      assert.doesNotMatch(text, /HIDDEN|Other view excluded|PRIVATE documentation|class=|tabindex=|data-/);
      assert.ok([...exported.querySelectorAll('title')].some(item => item.textContent.includes('日本語 😀')));
      for (const line of canvas.querySelectorAll('.connection .line')) {
        const path = [...exported.querySelectorAll('path')].find(item => item.getAttribute('d') === line.getAttribute('d'));
        assert.ok(path, 'every exported path is the actual renderer path');
        for (const property of ['marker-start', 'marker-end']) assert.equal(path.getAttribute(property), line.getAttribute(property));
      }
      assert.ok([...exported.querySelectorAll('text')].some(item => item.firstChild?.textContent === '1..*'));
      assert.ok([...exported.querySelectorAll('text')].some(item => item.textContent.includes('AND')));
      assert.ok([...exported.querySelectorAll('text')].some(item => item.textContent.includes('OR')));
      assert.equal(exported.querySelector('[tabindex],foreignObject,script,image,use'), null);
      assert.equal(canvas.outerHTML, prior); assert.equal(h.$('history-state').textContent, history);
    }
    const self = view.connections.find(item => item.id === fixture.draws.U), shape = connectionGeometry(self, view.occurrences, () => 12, stored, view.connections);
    assert.match(shape.d, /C /, 'the self-link remains the same automatic curve');
    assert.deepEqual(await h.download(), Buffer.from(bytes));
  }
});

test('actual SVG crossing export preserves line order and endpoint guards', async t => {
  const fixture = svgExportProject(), view = fixture.state.views[0];
  const positions = {
    A: { x: 0, y: 0, width: 100, height: 80 },
    B: { x: 1000, y: 0, width: 100, height: 80 },
    D: { x: 300, y: -300, width: 100, height: 80 },
    J: { x: 600, y: 200, width: 32, height: 32 },
    K: { x: 300, y: 400, width: 32, height: 32 },
  };
  for (const [symbol, bounds] of Object.entries(positions)) {
    const item = view.occurrences.find(entry => entry.id === fixture.draws[symbol]);
    assert.ok(item, `fixture occurrence ${symbol} exists`); item.bounds = bounds;
  }
  const connection = symbol => {
    const item = view.connections.find(entry => entry.id === fixture.draws[symbol]);
    assert.ok(item, `fixture connection ${symbol} exists`); return item;
  };
  const flow = connection('R'), crossed = connection('S'), intoJunction = connection('T'), fromJunction = connection('V');
  flow.routePoints = [{ kind: 'anchor', id: fixture.anchors.R, point: { x: 240, y: 40 } }];
  crossed.routePoints = [
    { kind: 'anchor', id: fixture.anchors.S, point: { x: 150, y: 40 } },
    { kind: 'bend', point: { x: 200, y: 80 } },
    { kind: 'bend', point: { x: 200, y: -200 } },
  ];
  intoJunction.routePoints = [
    { kind: 'bend', point: { x: 580, y: 216 } },
    { kind: 'anchor', id: fixture.anchors.T, point: { x: 616, y: 216 } },
  ];
  fromJunction.routePoints = [
    { kind: 'anchor', id: fixture.anchors.V, point: { x: 616, y: 216 } },
    { kind: 'bend', point: { x: 500, y: 300 } },
  ];
  flow.style = { ...flow.style, crossing: 'jump' };
  crossed.style = { ...crossed.style, crossing: 'none' };
  intoJunction.style = { ...intoJunction.style, crossing: 'jump' };
  fromJunction.style = { ...fromJunction.style, crossing: 'jump' };
  const bytes = Buffer.from(serializeProjectFile(fixture.state));
  const h = await setup(t); loadStyle(h); await h.load(bytes);
  const history = h.$('history-state').textContent;
  const path = symbol => h.$('canvas').querySelector(`.connection[data-kind="connection"][data-id="${fixture.draws[symbol]}"] .line`)?.getAttribute('d');
  const paths = { flow: path('R'), crossed: path('S'), intoJunction: path('T'), fromJunction: path('V') };
  for (const [key, value] of Object.entries(paths)) assert.ok(value, `${key} line is rendered`);
  assert.match(paths.flow, /^M 100 40 /); assert.match(paths.crossed, /^M 100 40 /);
  assert.equal((paths.flow.match(/ C /g) ?? []).length, 1, 'only the true interior crossing receives a bridge; the shared source and relationship-anchor endpoints do not');
  assert.match(paths.flow, /L 194 40 C 198 46, 202 46, 206 40/, 'the bridge is centered on the interior crossing at (200, 40)');
  assert.doesNotMatch(paths.crossed, / C /);
  assert.doesNotMatch(paths.intoJunction, / C /); assert.doesNotMatch(paths.fromJunction, / C /);
  const finalPoint = value => /(-?[\d.]+) (-?[\d.]+)$/.exec(value)?.slice(1);
  const firstPoint = value => /^M (-?[\d.]+) (-?[\d.]+)/.exec(value)?.slice(1);
  assert.deepEqual(finalPoint(paths.intoJunction), firstPoint(paths.fromJunction), 'the two jump-enabled lines share one junction endpoint without a bridge');
  const groups = [...h.$('canvas').querySelectorAll('.connection[data-kind="connection"]')]
    .filter(group => group.style.display !== 'none' && group.querySelector('.line'));
  const titles = groups.map(group => group.querySelector('title')?.textContent ?? '');
  const canvasPaths = groups.map(group => group.querySelector('.line').getAttribute('d'));
  assert.equal(new Set(titles).size, titles.length, 'the synthetic connection titles identify each line');
  const first = await h.download('download-svg'), svg = svgDocument(h, first.toString());
  assert.equal(svg.querySelector('parsererror'), null); assert.equal(assertSvgExport(first.toString()), first.toString());
  const exportedGroups = [...svg.documentElement.children]
    .filter(item => item.localName === 'g' && titles.includes(item.querySelector('title')?.textContent));
  assert.deepEqual(exportedGroups.map(group => group.querySelector('title')?.textContent), titles);
  const exportedPaths = exportedGroups.map((group, index) => {
    const matching = [...group.querySelectorAll('path[d]')].filter(item => item.getAttribute('d') === canvasPaths[index]);
    assert.equal(matching.length, 1, `export retains only the visible line path for ${titles[index]}`);
    return matching[0].getAttribute('d');
  });
  assert.deepEqual(exportedPaths, canvasPaths, 'actual SVG export preserves visible canvas line order and bridge geometry');
  const second = await h.download('download-svg'); assert.deepEqual(second, first, 'repeated actual exports are byte-deterministic');
  assert.deepEqual(await h.download(), bytes); assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.equal(h.$('history-state').textContent, history);
});

test('actual SVG file control exports a dirty selected diagram twice without clearing edits, redo or selection', async t => {
  const h = await setup(t), fixture = svgExportProject(); loadStyle(h); await h.load(serializeProjectFile(fixture.state));
  h.$('project-name').click(); let input = h.document.querySelector('.inline-editor input'); input.value = 'First unsaved'; input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  h.$('project-name').click(); input = h.document.querySelector('.inline-editor input'); input.value = 'Redo value'; input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); h.$('undo').click();
  const group = h.$('canvas').querySelector(`[data-id="${fixture.draws.A}"]`); group.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const history = h.$('history-state').textContent, selected = [...h.$('canvas').querySelectorAll('.selected')].map(item => item.dataset.id);
  assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.equal(h.$('redo').disabled, false);
  const first = await h.download('download-svg'), second = await h.download('download-svg');
  assert.deepEqual(second, first); assert.equal(svgDocument(h, first.toString()).querySelector('parsererror'), null);
  assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.equal(h.$('history-state').textContent, history); assert.equal(h.$('redo').disabled, false);
  assert.deepEqual([...h.$('canvas').querySelectorAll('.selected')].map(item => item.dataset.id), selected);
});

test('actual export preview shares one canvas marker set across two complete relationship legends, annotations and an embedded asset', async t => {
  const store = createStore(createProject('Two relationship legends')), run = command => store.execute(command, store.revision).created, viewId = run({ type: 'createView', name: 'Legend export' }).viewId;
  const a = run({ type: 'createElementAndOccurrence', viewId, elementType: 'Service', name: 'Service', bounds: { x: 20, y: 20, width: 180, height: 80 } }), b = run({ type: 'createElementAndOccurrence', viewId, elementType: 'Process', name: 'Process', bounds: { x: 300, y: 20, width: 180, height: 80 } });
  const groupId = run({ type: 'createVisualNode', viewId, kind: 'group', name: 'Заметки', bounds: { x: 0, y: 250, width: 500, height: 200 } }).visualNodeId;
  run({ type: 'createVisualNode', viewId, kind: 'note', name: 'Note', text: 'Первая строка\nВторая строка', parent: { kind: 'visualNode', id: groupId }, bounds: { x: 20, y: 280, width: 260, height: 100 } });
  const data = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#123456"/></svg>').toString('base64'), assetId = run({ type: 'createAsset', name: 'Embedded SVG', mediaType: 'image/svg+xml', data }).assetId;
  run({ type: 'createVisualNode', viewId, kind: 'image', assetId, parent: { kind: 'visualNode', id: groupId }, bounds: { x: 320, y: 280, width: 80, height: 80 } });
  for (const x of [600, 1050]) run({ type: 'createVisualNode', viewId, kind: 'legend', name: 'All relationships', bounds: { x, y: 0, width: 400, height: 700 }, legend: { sort: 'type', columns: 1, showRelationships: true, showElements: false } });
  // Imported diagrams may retain forbidden relationships; rendering must preserve
  // their declared notation without granting any new creation permission.
  const state = store.snapshot, entry = state.views[0];
  CURRENT_CATALOG.relationshipTypes.forEach((type, index) => {
    const id = fixtureId('rel', 1000 + index); state.relationships.push({ id, type, source: { kind: 'element', id: a.elementId }, target: { kind: 'element', id: b.elementId }, label: type, documentation: '', properties: [] });
    entry.connections.push({ id: fixtureId('conn', 1000 + index), relationshipId: id, source: { kind: 'occurrence', id: a.occurrenceId }, target: { kind: 'occurrence', id: b.occurrenceId }, routePoints: [], labelPosition: null, style: {} });
  });
  const h = await setup(t); loadStyle(h); const bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes);
  const geometry = () => [...h.$('canvas').querySelectorAll('[data-kind][data-id]')].map(node => ({ kind: node.dataset.kind, id: node.dataset.id, transform: node.getAttribute('transform'), path: node.querySelector('.line')?.getAttribute('d') ?? null }));
  const before = geometry(), history = h.$('history-state').textContent;
  const legends = [...h.$('canvas').querySelectorAll('.visual-legend')]; assert.equal(legends.length, 2);
  for (const legend of legends) {
    const entries = [...legend.querySelectorAll('.legend-entry')]; assert.equal(entries.length, 15); assert.equal(legend.querySelector('defs'), null, 'legend samples use the existing canvas definitions');
    for (const row of entries) { const type = row.querySelector('.legend-label').textContent, appearance = notationRelationship(state.project.metamodel, type), line = row.querySelector('.line'); assert.equal(line.getAttribute('marker-start'), relationMarkerUrl(appearance.startMarkerKind)); assert.equal(line.getAttribute('marker-end'), relationMarkerUrl(appearance.markerKind)); }
  }
  const ids = [...h.$('canvas').querySelectorAll('[id]')].map(node => node.id); assert.equal(new Set(ids).size, ids.length); assert.equal(h.$('canvas').querySelectorAll('marker').length, MARKER_KINDS.length);
  h.$('export-report-button').click(); h.change('export-report-format', 'svg'); h.change('export-report-text-mode', 'text'); h.$('export-report-generate').click();
  const image = h.$('export-report-preview').querySelector('img'); assert.ok(image, h.$('export-report-feedback').textContent); assert.equal(h.$('export-report-save').disabled, false);
  const svg = decodeURIComponent(image.src.slice(image.src.indexOf(',') + 1)); assert.equal(assertSvgExport(svg), svg); const exported = svgDocument(h, svg);
  assert.equal(exported.querySelectorAll('marker').length, MARKER_KINDS.length); assert.ok(exported.querySelector('image[href^="data:image/svg+xml;base64,"]')); assert.match(exported.documentElement.textContent, /Первая строка/);
  const outlined = await outlineSvgText(svg, { document: h.document, window: h.window, outlineText: runs => outlineTextRuns(runs) }); assert.equal(assertSvgExport(outlined.svg), outlined.svg); assert.equal(svgDocument(h, outlined.svg).querySelector('text,tspan'), null);
  assert.deepEqual(geometry(), before); assert.equal(h.$('history-state').textContent, history); h.$('export-report-cancel').click(); assert.deepEqual(await h.download(), bytes);
});


test('group z-order controls match the renderer and exported SVG through duplicate, Undo and reopen', async t => {
  const store = createStore(createProject('Synthetic z-order')), run = command => store.execute(command, store.revision).created;
  const viewId = run({ type: 'createView', name: 'Overlapping' }).viewId;
  const parentId = run({ type: 'createVisualNode', viewId, kind: 'group', name: 'Parent', bounds: { x: 20, y: 20, width: 260, height: 150 } }).visualNodeId;
  const parent = { kind: 'visualNode', id: parentId }, bounds = { x: 40, y: 40, width: 180, height: 80 };
  const add = (name, zIndex, parentRef = parent) => run({ type: 'createElementAndOccurrence', viewId, elementType: 'Role', name, parent: parentRef, zIndex, bounds });
  const a = add('Layer A', 0), b = add('Layer B', 1), c = add('Layer C', 2), d = add('Layer D', 3), outside = add('Outside sibling', 40, null);
  const baseline = Buffer.from(serializeProjectFile(store.snapshot)), original = deserializeProjectFile(baseline);
  const nameById = new Map(original.elements.map(item => [item.id, item.name]));
  const originalOrder = ['Layer A', 'Layer B', 'Layer C', 'Layer D', 'Outside sibling'], reorderedOrder = ['Layer C', 'Layer D', 'Layer A', 'Layer B', 'Outside sibling'];
  const h = await setup(t); loadStyle(h); await h.load(baseline);
  const canvasOrder = () => [...h.$('canvas').querySelectorAll('[data-kind="occurrence"]')].map(item => nameById.get(item.dataset.renameId));
  const svgOrder = async () => {
    const exported = svgDocument(h, (await h.download('download-svg')).toString());
    assert.equal(exported.querySelector('parsererror'), null);
    return [...exported.querySelectorAll('title')].map(item => originalOrder.concat(reorderedOrder).find(name => item.textContent.startsWith(name + ' · экземпляр '))).filter(Boolean);
  };
  const select = (id, shiftKey = false) => {
    const item = h.$('canvas').querySelector('[data-kind="occurrence"][data-id="' + id + '"]');
    assert.ok(item); item.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
  };
  const namesByOccurrenceId = new Map([[a.occurrenceId, 'Layer A'], [b.occurrenceId, 'Layer B'], [c.occurrenceId, 'Layer C'], [d.occurrenceId, 'Layer D'], [outside.occurrenceId, 'Outside sibling']]);
  const selectedOrder = () => [...h.$('canvas').querySelectorAll('.selected[data-kind="occurrence"]')].map(item => namesByOccurrenceId.get(item.dataset.id));
  assert.deepEqual(canvasOrder(), originalOrder); assert.deepEqual(await svgOrder(), originalOrder);
  select(a.occurrenceId); select(b.occurrenceId, true);
  h.$('diagram-tools-button').click(); h.$('diagram-order-front').click();
  assert.deepEqual(canvasOrder(), reorderedOrder); assert.deepEqual(await svgOrder(), reorderedOrder);
  const boundaryBytes = await h.download(), boundaryHistory = h.$('history-state').textContent;
  h.$('diagram-tools-button').click();
  const frontAtBoundary = h.$('diagram-order-front');
  assert.ok(frontAtBoundary); assert.equal(frontAtBoundary.disabled, false);
  frontAtBoundary.click();
  assert.deepEqual(await h.download(), boundaryBytes);
  assert.equal(h.$('history-state').textContent, boundaryHistory);
  assert.deepEqual(canvasOrder(), reorderedOrder); assert.deepEqual(await svgOrder(), reorderedOrder);
  const reordered = await h.download(), reorderedState = deserializeProjectFile(reordered), current = reorderedState.views.find(entry => entry.view.id === viewId);
  const childOrder = (entry, id) => entry.occurrences.filter(item => item.parent?.kind === 'visualNode' && item.parent.id === id).sort((left, right) => left.zIndex - right.zIndex).map(item => nameById.get(item.concept.id));
  assert.deepEqual(childOrder(current, parentId), reorderedOrder.slice(0, 4));
  assert.equal(current.visualNodes.find(item => item.id === parentId).zIndex, 0);
  assert.equal(current.occurrences.find(item => item.id === outside.occurrenceId).parent, null);
  assert.equal(current.occurrences.find(item => item.id === outside.occurrenceId).zIndex, 40);
  h.$('duplicate-view').click(); h.$('new-view-name').value = 'Ordered copy';
  h.$('view-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  const copied = await h.download(), copiedState = deserializeProjectFile(copied), duplicate = copiedState.views.find(entry => entry.view.name === 'Ordered copy');
  assert.ok(duplicate); const copiedParentId = duplicate.visualNodes.find(item => item.kind === 'group').id;
  assert.notEqual(copiedParentId, parentId); assert.deepEqual(childOrder(duplicate, copiedParentId), reorderedOrder.slice(0, 4));
  assert.equal(duplicate.occurrences.find(item => nameById.get(item.concept.id) === 'Outside sibling').parent, null);
  assert.deepEqual(canvasOrder(), reorderedOrder); assert.deepEqual(await svgOrder(), reorderedOrder);
  h.$('undo').click(); assert.deepEqual(await h.download(), reordered);
  assert.deepEqual(canvasOrder(), reorderedOrder); assert.deepEqual(await svgOrder(), reorderedOrder);
  h.$('undo').click(); assert.deepEqual(await h.download(), baseline);
  assert.deepEqual(canvasOrder(), originalOrder); assert.deepEqual(await svgOrder(), originalOrder);
  await h.load(copied); h.document.querySelector('[data-view-scope="tree"][data-view-id="' + duplicate.view.id + '"]').click();
  assert.deepEqual(canvasOrder(), reorderedOrder); assert.deepEqual(await svgOrder(), reorderedOrder);
  assert.deepEqual(await h.download(), copied);

  const stepOrders = [
    ['forward', [a.occurrenceId, b.occurrenceId], ['Layer C', 'Layer A', 'Layer B', 'Layer D', 'Outside sibling']],
    ['backward', [b.occurrenceId, d.occurrenceId], ['Layer B', 'Layer A', 'Layer D', 'Layer C', 'Outside sibling']],
    ['back', [b.occurrenceId, d.occurrenceId], ['Layer B', 'Layer D', 'Layer A', 'Layer C', 'Outside sibling']]
  ];
  for (const [direction, selection, expected] of stepOrders) {
    await h.load(baseline);
    h.document.querySelector('[data-view-scope="tree"][data-view-id="' + viewId + '"]').click();
    select(selection[0]); select(selection[1], true);
    const selectedNames = selection.map(id => namesByOccurrenceId.get(id));
    assert.deepEqual(selectedOrder(), selectedNames);
    h.$('diagram-tools-button').click();
    const button = h.$('diagram-order-' + direction);
    assert.ok(button); assert.equal(button.disabled, false);
    button.click();
    assert.deepEqual(canvasOrder(), expected);
    assert.deepEqual(await svgOrder(), expected);
    assert.deepEqual(selectedOrder(), selectedNames);
    h.$('undo').click();
    assert.deepEqual(await h.download(), baseline);
    assert.deepEqual(canvasOrder(), originalOrder);
    assert.deepEqual(await svgOrder(), originalOrder);
  }
});

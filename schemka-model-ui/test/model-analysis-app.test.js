import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production } from './app-test-fixture.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { viewpointDefinition, viewpointId, viewpointGraph } from '../../schemka-model-core/fixtures/viewpoint-project.js';
import { fixtureId as id } from '../../schemka-model-core/fixtures/relationship-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { assertSvgExport } from '../src/svg-export.js';
import { queryModelGraph } from '../../schemka-model-core/src/index.js';

const mode = production ? 'production' : 'source';
const stateOf = h => ({ history: h.$('history-state').textContent, undo: h.$('undo').disabled, redo: h.$('redo').disabled, dirty: h.$('file-state').dataset.dirty });
const press = (h, element, key) => element.dispatchEvent(new h.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
function select(h, kind, value) { const item = h.document.querySelector(`[data-${kind}-id="${id(kind === 'element' ? 'el' : kind === 'junction' ? 'jct' : 'rel', value)}"]`); assert.ok(item); item.click(); }
function result(h, kind, value) { const item = h.$('analysis-results').querySelector(`[data-analysis-result-kind="${kind}"][data-analysis-result-id="${id(kind === 'element' ? 'el' : kind === 'junction' ? 'jct' : 'rel', value)}"]`); assert.ok(item); return item; }
function renameProject(h, name) { h.$('project-name').click(); const input = h.document.querySelector('.inline-editor input'); assert.ok(input); input.value = name; input.dispatchEvent(new h.window.Event('input', { bubbles: true })); press(h, input, 'Enter'); }

test(`${mode} analysis dock follows real editor selection, pin/back/home preserve history and the exact model`, async t => {
  const h = await setup(t), state = conceptProject(), bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes);
  select(h, 'element', 1); h.$('model-analysis-button').click();
  assert.equal(h.$('model-analysis-panel').hidden, false); assert.equal(h.$('analysis-generation-dialog').open, false);
  assert.match(h.$('analysis-root').textContent, /Grouping/); const before = stateOf(h);
  h.$('analysis-pin').click(); select(h, 'element', 2); assert.match(h.$('analysis-root').textContent, /Grouping/);
  const oldResult = result(h, 'relationship', 1); oldResult.click(); assert.match(h.$('analysis-root').textContent, /Link 1/);
  h.$('analysis-graph-scroll').scrollTop = 31; h.$('analysis-zoom-in').click(); const zoom = h.$('analysis-zoom-value').textContent;
  result(h, 'junction', 1).click(); assert.match(h.$('analysis-root').textContent, /AndJunction/);
  h.$('analysis-back').click(); assert.match(h.$('analysis-root').textContent, /Link 1/); assert.equal(h.$('analysis-graph-scroll').scrollTop, 31); assert.equal(h.$('analysis-zoom-value').textContent, zoom);
  h.$('analysis-home').click(); assert.match(h.$('analysis-root').textContent, /Grouping/);
  h.$('analysis-pin').click(); assert.match(h.$('analysis-root').textContent, /ApplicationComponent/);
  oldResult.click(); assert.match(h.$('analysis-root').textContent, /ApplicationComponent/);
  assert.deepEqual(stateOf(h), before); assert.deepEqual(await h.download(), bytes);
});

test(`${mode} graph direction/type/depth/layout/zoom controls are read-only and explain hidden roots and size boundaries`, async t => {
  const h = await setup(t), state = conceptProject(); await h.load(serializeProjectFile(state)); select(h, 'relationship', 11); h.$('model-analysis-button').click();
  const before = stateOf(h); h.change('analysis-depth', '0'); assert.equal(h.$('analysis-results').children.length, 1); assert.match(h.$('analysis-summary').textContent, /концы за границей/);
  h.change('analysis-depth', '8'); h.change('analysis-direction', 'incoming'); assert.ok(h.$('analysis-results').children.length > 1);
  h.change('analysis-direction', 'both'); h.change('analysis-layout-direction', 'rows');
  h.$('analysis-orthogonal').checked = true; h.$('analysis-orthogonal').dispatchEvent(new h.window.Event('change'));
  assert.ok(h.$('analysis-graph').querySelector('[data-analysis-edge]'));
  const zoom = parseInt(h.$('analysis-zoom-value').textContent); h.$('analysis-zoom-in').click(); assert.ok(parseInt(h.$('analysis-zoom-value').textContent) >= zoom);
  const type = h.document.querySelector('[data-analysis-type-kind="relationship"][value="Association"]'); type.checked = false; type.dispatchEvent(new h.window.Event('change'));
  assert.equal(h.$('analysis-results').children.length, 0); assert.match(h.$('analysis-summary').textContent, /Корень скрыт/); assert.equal(h.$('analysis-generate').disabled, true);
  h.$('analysis-reset-filters').click(); assert.ok(h.$('analysis-results').children.length > 1);
  assert.deepEqual(stateOf(h), before); assert.deepEqual(await h.download(), Buffer.from(serializeProjectFile(state)));
});

test(mode + ' analysis viewpoint and element-type filters restore exact IDs without model edits', async t => {
  const h = await setup(t), state = conceptProject();
  state.elements[1].name = state.elements[0].name;
  state.viewpoints = [{ id: viewpointId, ...viewpointDefinition() }];
  const bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes); select(h, 'junction', 1); h.$('model-analysis-button').click();
  const before = stateOf(h), resultIds = () => [...h.$('analysis-results').querySelectorAll('[data-analysis-result-id]')].map(item => item.dataset.analysisResultKind + ':' + item.dataset.analysisResultId).sort();
  const allIds = [
    'element:' + id('el', 1), 'element:' + id('el', 2), 'junction:' + id('jct', 1), 'junction:' + id('jct', 2),
    ...[1, 2, 3, 4, 7, 11, 12].map(number => 'relationship:' + id('rel', number)),
  ].sort();
  const applicationOnlyIds = [
    'element:' + id('el', 2), 'junction:' + id('jct', 1), 'junction:' + id('jct', 2),
    ...[3, 4, 11, 12].map(number => 'relationship:' + id('rel', number)),
  ].sort();
  const unchanged = async () => { assert.deepEqual(stateOf(h), before); assert.deepEqual(await h.download(), bytes); };
  assert.equal(state.elements[0].name, state.elements[1].name); assert.notEqual(state.elements[0].type, state.elements[1].type); assert.notEqual(state.elements[0].id, state.elements[1].id);
  assert.deepEqual(resultIds(), allIds);
  assert.ok(h.$('analysis-viewpoint').querySelector('option[value="' + viewpointId + '"]'));
  h.change('analysis-viewpoint', viewpointId);
  assert.match(h.$('analysis-summary').textContent, /Корень скрыт: исключён viewpoint/); assert.deepEqual(resultIds(), []);
  await unchanged();
  h.$('analysis-reset-filters').click(); assert.equal(h.$('analysis-viewpoint').value, '');
  assert.deepEqual(resultIds(), allIds); await unchanged();

  h.document.querySelector('.analysis-type-details').open = true;
  const elementTypes = [...h.document.querySelectorAll('[data-analysis-type-kind="element"]')];
  assert.ok(elementTypes.some(input => input.value === 'Grouping')); assert.ok(elementTypes.some(input => input.value === 'ApplicationComponent'));
  for (const input of elementTypes) if (input.checked && input.value !== 'ApplicationComponent') input.click();
  assert.deepEqual(elementTypes.filter(input => input.checked).map(input => input.value), ['ApplicationComponent']);
  assert.deepEqual(resultIds(), applicationOnlyIds); assert.ok(resultIds().includes('element:' + id('el', 2))); assert.equal(resultIds().includes('element:' + id('el', 1)), false);
  await unchanged();
  h.$('analysis-reset-filters').click(); assert.ok(elementTypes.every(input => input.checked));
  assert.deepEqual(resultIds(), allIds); await unchanged();
});

test(`${mode} generation preview lists relation endpoint closure, cancellation is inert, confirmed view reuses concepts and one Undo restores exact bytes`, async t => {
  const h = await setup(t), state = conceptProject(), bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes); select(h, 'relationship', 11); h.$('model-analysis-button').click(); h.change('analysis-depth', '0');
  h.$('analysis-generate').click(); h.change('analysis-generation-relationships', 'selected');
  assert.equal(h.$('analysis-generation-dialog').open, true); assert.equal(h.$('analysis-generation-details').children.length, 3);
  h.$('analysis-generation-dialog').querySelector('[data-close]').click(); assert.deepEqual(await h.download(), bytes);
  h.$('analysis-generate').click(); h.change('analysis-generation-relationships', 'selected'); h.$('analysis-generation-name').value = 'Связи связей';
  h.$('analysis-generation-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('analysis-generation-dialog').open, false); assert.equal(h.$('views').children.length, 3);
  const after = await h.download(), next = deserializeProjectFile(after.toString());
  assert.deepEqual(next.elements, deserializeProjectFile(bytes.toString()).elements); assert.deepEqual(next.relationships, deserializeProjectFile(bytes.toString()).relationships);
  const generated = next.views.find(entry => entry.view.name === 'Связи связей'); assert.equal(generated.occurrences.length, 2); assert.equal(generated.connections.length, 2);
  h.$('undo').click(); assert.deepEqual(await h.download(), bytes); h.$('redo').click(); assert.deepEqual(await h.download(), after);
});

test(`${mode} generation rejects stale preview without a second mutation and preserves redo`, async t => {
  const h = await setup(t), state = conceptProject(), bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes);
  renameProject(h, 'Временное имя'); select(h, 'element', 1); h.$('analysis-generation-selection').click(); assert.equal(h.$('analysis-generation-dialog').open, true);
  // A programmatic external revision change simulates a stale preview; real dialog blocks background input.
  h.$('undo').click(); const before = stateOf(h);
  h.$('analysis-generation-form').dispatchEvent(new h.window.Event('submit', { cancelable: true }));
  assert.match(h.$('analysis-generation-error').textContent, /Модель изменилась/); assert.equal(h.$('views').children.length, 2); assert.deepEqual(stateOf(h), before);
  h.$('analysis-generation-dialog').querySelector('[data-close]').click(); assert.deepEqual(await h.download(), bytes);
});

test(`${mode} SVG export keeps filtered graph and inert Unicode labels; clipboard denial is visible and neither action edits the model`, async t => {
  const h = await setup(t), state = conceptProject(); state.elements[0].name = 'Платёж <script> 🙂 漢字'; const bytes = Buffer.from(serializeProjectFile(state)); await h.load(bytes);
  select(h, 'element', 1); h.$('model-analysis-button').click(); h.change('analysis-depth', '0'); const before = stateOf(h);
  let download = null; h.window.HTMLAnchorElement.prototype.click = function () { download = { name: this.download, url: this.href }; };
  const blobs = new Map(); h.window.URL.createObjectURL = blob => { blobs.set('blob:analysis', blob); return 'blob:analysis'; }; h.window.URL.revokeObjectURL = () => {};
  h.$('analysis-export').click(); await new Promise(resolve => setImmediate(resolve)); assert.ok(download); assert.match(download.name, /\.svg$/);
  const svg = await blobs.get(download.url).text(); assert.equal(assertSvgExport(svg), svg); assert.match(svg, /Платёж &lt;script&gt; 🙂 漢字/); assert.equal(/<script|<foreignObject|data-analysis/.test(svg), false);
  const parsed = new h.window.DOMParser().parseFromString(svg, 'image/svg+xml'); assert.equal(parsed.querySelector('parsererror'), null); assert.equal(parsed.querySelectorAll('g').length, 1);
  h.$('analysis-copy').click(); await new Promise(resolve => setImmediate(resolve)); assert.match(h.$('analysis-feedback').textContent, /Буфер изображений недоступен/); assert.deepEqual(stateOf(h), before);
});

test(`${mode} quality analysis reports full-model issues, changes active rules, navigates by ID and invalidates stale results`, async t => {
  const h = await setup(t), state = conceptProject(); state.elements[1].name = state.elements[0].name; state.elements[1].type = state.elements[0].type;
  await h.load(serializeProjectFile(state)); h.$('model-analysis-button').click(); h.$('analysis-quality-run').click();
  assert.equal(h.$('analysis-quality-results').querySelectorAll('[data-analysis-rule="empty-views"]').length, 1);
  const duplicate = h.$('analysis-quality-results').querySelector('[data-analysis-rule="duplicate-names"]'); assert.ok(duplicate); assert.equal(duplicate.querySelectorAll('button').length, 2);
  const before = stateOf(h); h.$('tree-common').open = false; duplicate.querySelector('button').click(); assert.deepEqual(stateOf(h), before); assert.ok(h.$('inspector-content').textContent.includes(id('el', 1)));
  assert.equal(h.$('tree-common').open, true); assert.equal(h.document.activeElement.dataset.elementId, id('el', 1));
  for (const input of h.document.querySelectorAll('[data-analysis-rule]')) input.checked = false;
  h.$('analysis-quality-run').click(); assert.match(h.$('analysis-quality-summary').textContent, /^0 замечаний/); assert.equal(h.$('analysis-quality-results').children.length, 0);
  h.document.querySelector('[data-analysis-rule][value="empty-views"]').checked = true; h.$('analysis-quality-run').click(); const old = h.$('analysis-quality-results').querySelector('button');
  renameProject(h, 'Изменено'); assert.match(h.$('analysis-quality-summary').textContent, /Модель изменилась/); assert.equal(old.disabled, true);
  const currentView = h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId; old.click(); assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, currentView);
});

test(`${mode} quality rule preferences persist independently of the model, reset explicitly and report unavailable storage`, async t => {
  const h = await setup(t); await h.load(serializeProjectFile(conceptProject())); h.$('model-analysis-button').click(); const before = stateOf(h);
  const inputs = [...h.document.querySelectorAll('input[data-analysis-rule]')];
  for (const input of inputs) { input.checked = false; input.dispatchEvent(new h.window.Event('change', { bubbles: true })); }
  assert.deepEqual(JSON.parse(h.window.localStorage.getItem('arkita.analysis.rules.v1')), []);
  h.$('analysis-quality-run').click(); assert.match(h.$('analysis-quality-summary').textContent, /Включены: нет/); assert.match(h.$('analysis-quality-summary').textContent, /Исключены: Пустые виды/);
  h.$('analysis-quality-reset').click(); assert.ok(inputs.every(input => input.checked)); assert.deepEqual(JSON.parse(h.window.localStorage.getItem('arkita.analysis.rules.v1')), inputs.map(input => input.value));
  Object.defineProperty(h.window, 'localStorage', { configurable: true, get() { throw Error('Storage denied'); } });
  inputs[0].checked = false; inputs[0].dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.match(h.$('analysis-quality-settings').textContent, /сохранить.*не удалось/); assert.deepEqual(stateOf(h), before);
});

test(`${mode} analysis keyboard and load lifecycle keep editor movement separate and remove pinned stale roots`, async t => {
  const h = await setup(t), state = conceptProject(); await h.load(serializeProjectFile(state)); select(h, 'element', 1); h.$('model-analysis-button').click();
  const before = stateOf(h), first = h.$('analysis-graph').querySelector('[data-analysis-id]'); first.focus(); press(h, first, 'ArrowRight'); press(h, first, 'Delete'); assert.deepEqual(stateOf(h), before);
  h.$('analysis-pin').click(); const next = conceptProject(); next.elements[0].name = 'Новая модель'; await h.load(serializeProjectFile(next));
  assert.equal(h.$('analysis-pin').getAttribute('aria-pressed'), 'false'); assert.match(h.$('analysis-root').textContent, /Выберите элемент/);
  press(h, h.$('analysis-close'), 'Escape'); assert.equal(h.$('model-analysis-panel').hidden, true); assert.equal(h.document.activeElement, h.$('model-analysis-button'));
});

test(`${mode} analysis triggers preserve an unfinished inline draft and do not change model history`, async t => {
  const h = await setup(t); await h.load(serializeProjectFile(conceptProject())); select(h, 'element', 1);
  h.$('project-name').click(); const input = h.document.querySelector('.inline-editor input'); assert.ok(input);
  input.value = 'Незавершённая правка'; input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const before = stateOf(h);
  for (const trigger of [h.$('model-analysis-button'), h.$('analysis-generation-selection'), h.document.querySelector('[data-inspector-action="analysis"]')]) {
    assert.ok(trigger); trigger.dispatchEvent(new h.window.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); trigger.click();
    assert.equal(h.document.querySelector('.inline-editor input'), input); assert.equal(input.value, 'Незавершённая правка');
    assert.equal(h.document.activeElement, input); assert.equal(h.$('model-analysis-panel').hidden, true); assert.equal(h.$('analysis-generation-dialog').open, false);
  }
  assert.deepEqual(stateOf(h), before); press(h, input, 'Escape');
});

function fakeWorkers(h) {
  const workers = [];
  h.window.Worker = class {
    constructor(url, options) { this.url = url; this.options = options; this.terminated = false; workers.push(this); }
    postMessage(data) { this.data = structuredClone(data); this.deliver = this.onmessage; }
    terminate() { this.terminated = true; }
    complete() { this.deliver({ data: { result: queryModelGraph(this.data.state, this.data.options) } }); }
  };
  return workers;
}

test(`${mode} cancellable worker keeps the completed graph, controls, scroll and history and rejects late results`, async t => {
  const h = await setup(t); const bytes = Buffer.from(serializeProjectFile(conceptProject())); await h.load(bytes); select(h, 'element', 1);
  const workers = fakeWorkers(h); h.$('model-analysis-button').click(); assert.equal(workers.length, 1);
  assert.equal(workers[0].options.type, 'module'); assert.match(workers[0].url.pathname, /model-analysis-worker\.js$/);
  assert.equal(h.$('model-analysis-panel').getAttribute('aria-busy'), 'true'); assert.equal(h.$('analysis-generate').disabled, true);
  workers[0].complete(); assert.equal(workers[0].terminated, true); assert.equal(h.$('model-analysis-panel').getAttribute('aria-busy'), 'false');
  h.$('analysis-zoom-in').click(); h.$('analysis-graph-scroll').scrollTop = 33; const graph = h.$('analysis-graph').outerHTML, zoom = h.$('analysis-zoom-value').textContent, before = stateOf(h);
  h.change('analysis-depth', '8'); assert.equal(workers.length, 2); assert.equal(h.$('analysis-graph').outerHTML, graph);
  h.$('analysis-cancel-build').click(); assert.equal(workers[1].terminated, true); assert.equal(h.$('analysis-depth').value, '1'); assert.equal(h.$('analysis-zoom-value').textContent, zoom); assert.equal(h.$('analysis-graph-scroll').scrollTop, 33);
  assert.equal(h.$('analysis-graph').outerHTML, graph); assert.match(h.$('analysis-feedback').textContent, /отменено/);
  workers[1].complete(); assert.equal(h.$('analysis-graph').outerHTML, graph); assert.equal(h.$('analysis-depth').value, '1');
  assert.deepEqual(stateOf(h), before); assert.deepEqual(await h.download(), bytes);
});

test(`${mode} newer worker requests replace older ones, errors retain completed output, load cancels pending work`, async t => {
  const h = await setup(t); await h.load(serializeProjectFile(conceptProject())); select(h, 'element', 1); const workers = fakeWorkers(h);
  h.$('model-analysis-button').click(); workers[0].complete(); const before = h.$('analysis-graph').outerHTML;
  h.change('analysis-depth', '4'); h.change('analysis-depth', '8'); assert.equal(workers[1].terminated, true);
  workers[1].complete(); assert.equal(h.$('model-analysis-panel').getAttribute('aria-busy'), 'true'); assert.equal(h.$('analysis-graph').outerHTML, before);
  workers[2].onmessage({ data: { error: { message: 'Synthetic worker failure' } } }); assert.match(h.$('analysis-feedback').textContent, /Synthetic worker failure/); assert.equal(h.$('analysis-depth').value, '1');
  assert.equal(h.$('analysis-graph').outerHTML, before);
  h.change('analysis-depth', '8'); const pending = workers.at(-1), next = conceptProject(); next.project.name = 'Другой сеанс'; const bytes = Buffer.from(serializeProjectFile(next));
  await h.load(bytes); assert.equal(pending.terminated, true); pending.complete(); assert.equal(h.$('analysis-graph').children.length, 0); assert.deepEqual(await h.download(), bytes);
});

test(mode + ' nesting quality separates relationship evidence from decorative groups in same-name views without mutation', async t => {
  const h = await setup(t), state = conceptProject(), [entry, repeated] = state.views;
  const parent = entry.occurrences[0], child = entry.occurrences[1];
  const relation = state.relationships[0];
  assert.equal(relation.source.id, parent.concept.id);
  assert.equal(relation.target.id, child.concept.id);
  parent.bounds = { x: 0, y: 0, width: 800, height: 600 };
  child.bounds = { x: 40, y: 80, width: 160, height: 90 };
  child.parent = { kind: 'occurrence', id: parent.id };
  assert.ok(entry.connections.some(item => item.relationshipId === relation.id));

  const unrelated = { ...structuredClone(state.elements[1]), id: id('el', 3), name: 'Separate application component' };
  state.elements.push(unrelated);
  repeated.view.name = entry.view.name;
  const copy = (item, number, parentRef, bounds) => ({
    ...structuredClone(item), id: id('occ', number), parent: parentRef, bounds,
  });
  const repeatedParent = copy(parent, 101, null, parent.bounds);
  const repeatedAllowed = copy(child, 102, { kind: 'occurrence', id: repeatedParent.id }, child.bounds);
  const missing = copy(child, 103, { kind: 'occurrence', id: repeatedParent.id }, { x: 240, y: 80, width: 160, height: 90 });
  missing.concept = { kind: 'element', id: unrelated.id };
  const group = {
    id: id('vnd', 1), kind: 'group', name: 'Decorative group', documentation: '',
    properties: [], bounds: { x: 440, y: 80, width: 200, height: 180 }, zIndex: 0, parent: null, style: {},
  };
  const groupChild = copy(missing, 104, { kind: 'visualNode', id: group.id }, { x: 460, y: 100, width: 100, height: 70 });
  repeated.occurrences = [repeatedParent, repeatedAllowed, missing, groupChild];
  repeated.connections = [];
  repeated.visualNodes = [group];
  repeated.visualConnectors = [];
  assert.equal(entry.view.name, repeated.view.name);
  assert.notEqual(entry.view.id, repeated.view.id);
  assert.equal(repeated.connections.length, 0);

  const bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const before = stateOf(h);
  h.$('model-analysis-button').click();
  for (const input of h.document.querySelectorAll('[data-analysis-rule]')) input.checked = input.value === 'nesting-review';
  h.$('analysis-quality-run').click();
  const rows = [...h.$('analysis-quality-results').querySelectorAll('[data-analysis-rule="nesting-review"]')];
  assert.equal(rows.length, 3);
  const rowFor = (viewId, parentId, childId) => rows.find(row => row.textContent.includes(
    'Вид ' + viewId + ': родитель ' + parentId + ' → вложенный рисунок ' + childId + '.',
  ));
  const firstAllowed = rowFor(entry.view.id, parent.id, child.id);
  const repeatedAllowedRow = rowFor(repeated.view.id, repeatedParent.id, repeatedAllowed.id);
  const missingRow = rowFor(repeated.view.id, repeatedParent.id, missing.id);
  assert.ok(firstAllowed); assert.ok(repeatedAllowedRow); assert.ok(missingRow);
  for (const row of [firstAllowed, repeatedAllowedRow, missingRow]) assert.match(row.textContent, /Кандидат проверки вложенности/);
  assert.match(missingRow.textContent, /Границы вложенного рисунка внутри родителя/);
  assert.match(missingRow.textContent, /нет явного отношения.*кандидат для ручного рассмотрения, а не доказанная ошибка/i);
  assert.match(missingRow.textContent, /UNKNOWN/);
  assert.doesNotMatch(missingRow.textContent, /FORBIDDEN|ALLOWED/);
  assert.equal(rows.some(row => row.textContent.includes(group.id) || row.textContent.includes(groupChild.id)), false);

  const evidence = repeatedAllowedRow.querySelector('details');
  assert.ok(evidence);
  evidence.open = true;
  evidence.dispatchEvent(new h.window.Event('toggle'));
  assert.ok(evidence.textContent.includes(relation.id));
  assert.match(evidence.textContent, /ALLOWED · Допустимое сочетание типов концов/);
  assert.match(evidence.textContent, /C260/);
  assert.match(h.$('analysis-quality-summary').textContent, /Ревизия 1\./);
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);
});


test(mode + ' analysis shows incoming and outgoing links for an undrawn concept by exact ID without mutation', async t => {
  const h = await setup(t), state = conceptProject();
  const root = { ...structuredClone(state.elements[0]), id: id('el', 3), name: 'Analysis root' };
  const sameName = 'Twin neighbor';
  const first = { ...structuredClone(state.elements[0]), id: id('el', 4), name: sameName };
  const second = { ...structuredClone(state.elements[0]), id: id('el', 5), name: sameName };
  state.elements.push(root, first, second);
  const makeLink = (number, type, source, target, label) => ({
    ...structuredClone(state.relationships[0]),
    id: id('rel', number), type, label,
    source: { kind: 'element', id: source.id },
    target: { kind: 'element', id: target.id },
  });
  const outgoing = makeLink(13, 'Flow', root, first, 'Outgoing test link');
  const incoming = makeLink(14, 'Access', second, root, 'Incoming test link');
  state.relationships.push(outgoing, incoming);
  const bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const before = stateOf(h), emptyViewId = state.views[1].view.id;
  const emptyViewSelector = '[data-view-scope="tree"][data-view-id="' + emptyViewId + '"]';
  assert.ok(h.document.querySelector(emptyViewSelector));
  h.document.querySelector(emptyViewSelector).click();
  assert.equal(h.document.querySelector(emptyViewSelector).getAttribute('aria-pressed'), 'true');
  assert.equal(state.views[1].occurrences.some(item => item.concept.id === root.id), false);
  select(h, 'element', 3);
  h.$('model-analysis-button').click();
  assert.ok(h.$('analysis-root').textContent.includes(root.id));
  h.change('analysis-direction', 'both');
  const outgoingRow = result(h, 'relationship', 13), incomingRow = result(h, 'relationship', 14);
  const arrow = String.fromCodePoint(0x2192);
  assert.ok(outgoingRow.textContent.includes('Flow'));
  assert.ok(outgoingRow.textContent.includes(root.name + ' ' + arrow + ' ' + sameName));
  assert.ok(outgoingRow.textContent.includes(outgoing.id));
  assert.ok(incomingRow.textContent.includes('Access'));
  assert.ok(incomingRow.textContent.includes(sameName + ' ' + arrow + ' ' + root.name));
  assert.ok(incomingRow.textContent.includes(incoming.id));
  assert.equal(first.name, second.name); assert.notEqual(first.id, second.id);
  const graphIds = [...h.$('analysis-graph').querySelectorAll('[data-analysis-kind][data-analysis-id]')].map(item => item.dataset.analysisId).sort();
  assert.deepEqual(graphIds, [root.id, first.id, second.id, outgoing.id, incoming.id].sort());
  incomingRow.click();
  assert.ok(h.$('analysis-root').textContent.includes(incoming.id));
  assert.ok(h.$('analysis-root').textContent.includes('Access'));
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);
});


test(mode + ' deleting a pinned analysis root in the same model clears stale actions and one Undo restores exact bytes', async t => {
  const h = await setup(t), state = conceptProject(), bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const rootId = id('el', 1), otherId = id('el', 2), clean = stateOf(h);
  select(h, 'element', 1); h.$('model-analysis-button').click(); h.$('analysis-pin').click();
  assert.equal(h.$('analysis-pin').getAttribute('aria-pressed'), 'true');
  const staleRoot = result(h, 'element', 1);
  select(h, 'element', 2);
  assert.ok(h.$('inspector-content').textContent.includes(otherId));
  assert.ok(h.$('analysis-root').textContent.includes(rootId));
  assert.equal(h.$('analysis-pin').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(stateOf(h), clean);
  assert.deepEqual(await h.download(), bytes);
  h.$('analysis-select').click();
  assert.ok(h.$('inspector-content').textContent.includes(rootId));
  assert.deepEqual(stateOf(h), clean);
  assert.deepEqual(await h.download(), bytes);

  const deleteButton = h.$('inspector-content').querySelector('.inspector-actions button.danger');
  assert.ok(deleteButton);
  assert.ok(deleteButton.textContent.includes('Удалить элемент из модели'));
  deleteButton.click();
  assert.equal(h.$('delete-dialog').open, true);
  assert.match(h.$('delete-title').textContent, /Удалить элемент из всей модели/);
  h.$('delete-confirm').click();

  const afterDelete = await h.download(), deleted = deserializeProjectFile(afterDelete.toString());
  assert.notDeepEqual(afterDelete, bytes);
  assert.equal(deleted.elements.some(item => item.id === rootId), false);
  assert.equal(stateOf(h).undo, false);
  assert.equal(h.$('analysis-pin').getAttribute('aria-pressed'), 'true');
  assert.match(h.$('analysis-root').textContent, /Объект удалён или недоступен/);
  assert.ok(h.$('analysis-root').textContent.includes(rootId));
  assert.equal(h.$('analysis-results').children.length, 0);
  assert.equal(h.$('analysis-graph').children.length, 0);
  assert.equal(h.$('analysis-summary').textContent, '');
  for (const control of ['analysis-select', 'analysis-add', 'analysis-generate', 'analysis-export', 'analysis-copy', 'analysis-layout']) {
    assert.equal(h.$(control).disabled, true, control);
  }
  assert.equal(h.$('inspector-content').textContent.includes(rootId), false);
  const deletedState = stateOf(h);
  staleRoot.click();
  assert.match(h.$('analysis-root').textContent, /Объект удалён или недоступен/);
  assert.deepEqual(stateOf(h), deletedState);
  assert.deepEqual(await h.download(), afterDelete);

  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes);
  assert.equal(stateOf(h).undo, true);
  assert.equal(stateOf(h).redo, false);
  assert.ok(h.$('analysis-root').textContent.includes(rootId));
  assert.equal(h.$('analysis-pin').getAttribute('aria-pressed'), 'true');
  assert.ok(h.$('analysis-results').children.length > 0);
});

test(mode + ' analysis result Add to current view creates a fresh occurrence with the same concept and Undo restores exact bytes', async t => {
  const h = await setup(t), state = conceptProject(), bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const before = stateOf(h);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);

  select(h, 'element', 1);
  h.$('model-analysis-button').click();
  result(h, 'element', 2).click();
  assert.equal(h.$('analysis-add').disabled, false);
  h.$('analysis-add').click();

  const after = await h.download(), next = deserializeProjectFile(after.toString()), original = deserializeProjectFile(bytes.toString());
  assert.notDeepEqual(after, bytes);
  const originalIds = new Set(original.views[0].occurrences.map(item => item.id));
  const added = next.views[0].occurrences.filter(item => !originalIds.has(item.id));
  assert.equal(added.length, 1);
  assert.equal(added[0].concept.kind, 'element');
  assert.equal(added[0].concept.id, id('el', 2));
  assert.deepEqual(next.elements, original.elements);
  assert.deepEqual(next.relationships, original.relationships);
  assert.equal(h.$('undo').disabled, false);

  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes);
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
});

function analysisAddRelationshipProject() {
  const state = conceptProject(), current = state.views[0], other = state.views[1];
  const source = current.occurrences.find(item => item.concept.kind === 'element' && item.concept.id === id('el', 1));
  const target = current.occurrences.find(item => item.concept.kind === 'junction' && item.concept.id === id('jct', 1));
  const duplicate = (drawing, number, x, zIndex) => ({ ...structuredClone(drawing), id: id('occ', number), bounds: { ...drawing.bounds, x, y: drawing.bounds.y + 180 }, zIndex });
  current.occurrences.push(duplicate(source, 200, 700, 20), duplicate(target, 201, 850, 21));
  other.occurrences.push(duplicate(source, 202, 400, 20), duplicate(target, 203, 550, 21));
  current.connections = current.connections.filter(item => item.relationshipId !== id('rel', 2));
  return state;
}

function endpointChoice(dialog, conceptName) {
  const label = [...dialog.querySelectorAll('label')].find(item => item.textContent.includes('Рисунок конца: ' + conceptName));
  assert.ok(label, 'Expected endpoint chooser for ' + conceptName);
  return label.querySelector('select');
}

test(mode + ' analysis dock Add to current view restricts endpoint choices, Cancel is inert and Apply binds the chosen drawings', async t => {
  const h = await setup(t), state = analysisAddRelationshipProject(), bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const before = stateOf(h);
  select(h, 'element', 1);
  h.$('model-analysis-button').click();
  result(h, 'relationship', 2).click();
  assert.equal(h.$('analysis-add').disabled, false);
  h.$('analysis-add').click();
  const dialog = h.$('related-drawings-dialog');
  assert.equal(dialog.open, true);
  assert.ok([...h.$('related-drawings-list').options].some(item => item.value === id('rel', 2) && item.selected));
  h.$('related-drawings-preview').click();

  const source = endpointChoice(dialog, 'Grouping 1'), target = endpointChoice(dialog, 'AndJunction 1');
  assert.deepEqual([...source.options].map(item => item.value).sort(), [id('occ', 1), id('occ', 200)].sort());
  assert.deepEqual([...target.options].map(item => item.value).sort(), [id('occ', 3), id('occ', 201)].sort());
  assert.equal([...source.options].some(item => item.value === id('occ', 202)), false);
  assert.equal([...target.options].some(item => item.value === id('occ', 203)), false);

  h.$('related-drawings-cancel').click();
  assert.equal(dialog.open, false);
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), bytes);
  assert.deepEqual(stateOf(h), before);

  h.$('analysis-add').click();
  assert.equal(dialog.open, true);
  h.$('related-drawings-preview').click();
  endpointChoice(dialog, 'Grouping 1').value = id('occ', 200);
  endpointChoice(dialog, 'Grouping 1').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  endpointChoice(dialog, 'AndJunction 1').value = id('occ', 201);
  endpointChoice(dialog, 'AndJunction 1').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.equal(h.$('related-drawings-apply').disabled, true);
  h.$('related-drawings-preview').click();
  assert.equal(h.$('related-drawings-apply').disabled, false);
  h.$('related-drawings-apply').click();
  assert.equal(dialog.open, false);

  const after = await h.download(), next = deserializeProjectFile(after.toString()), original = deserializeProjectFile(bytes.toString());
  assert.notDeepEqual(after, bytes);
  assert.deepEqual(next.elements, original.elements);
  assert.deepEqual(next.relationships, original.relationships);
  assert.deepEqual(next.views[0].occurrences, original.views[0].occurrences);
  const connections = next.views[0].connections.filter(item => item.relationshipId === id('rel', 2));
  assert.equal(connections.length, 1);
  assert.equal(connections[0].source.kind, 'occurrence');
  assert.equal(connections[0].source.id, id('occ', 200));
  assert.equal(connections[0].target.kind, 'occurrence');
  assert.equal(connections[0].target.id, id('occ', 201));
  assert.equal(original.views[0].connections.some(item => item.id === connections[0].id), false);
  assert.equal(h.$('undo').disabled, false);

  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes);
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
});


test(`${mode} closed quality report invalidates stale same-name actions after replacement in the same store`, async t => {
  const h = await setup(t), state = conceptProject();
  state.elements[1].name = state.elements[0].name;
  state.elements[1].type = state.elements[0].type;
  const name = state.elements[0].name, type = state.elements[0].type;
  await h.load(serializeProjectFile(state));
  h.$('model-analysis-button').click(); h.$('analysis-quality-run').click();
  const oldId = id('el', 1), survivorId = id('el', 2);
  const duplicate = h.$('analysis-quality-results').querySelector('[data-analysis-rule="duplicate-names"]');
  assert.ok(duplicate);
  const staleAction = [...duplicate.querySelectorAll('button')].find(button => button.textContent.includes(oldId));
  assert.ok(staleAction, `Initial analysis includes the exact target ${oldId}`);

  h.$('analysis-close').click();
  assert.equal(h.$('model-analysis-panel').hidden, true);
  h.$('tree-common').open = true;
  const row = h.document.querySelector(`.catalog button[data-element-id="${oldId}"]`);
  assert.ok(row);
  row.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 220 }));
  h.$('context-menu').querySelector('[data-context-action="delete-element"]').click();
  assert.equal(h.$('delete-dialog').open, true);
  h.$('delete-confirm').click();
  assert.equal(h.$('delete-dialog').open, false);
  const create = h.$(`create-${type.toLowerCase()}`); assert.ok(create); create.click();
  h.$('element-name').value = name;
  h.$('edit-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('edit-dialog').open, false, h.$('edit-error').textContent);
  const replacementId = h.$('canvas').querySelector('.node.selected')?.dataset.renameId;
  assert.ok(replacementId); assert.notEqual(replacementId, oldId);

  select(h, 'element', 2);
  const catalogButton = elementId => h.document.querySelector(`.catalog button[data-element-id="${elementId}"]`);
  const survivor = catalogButton(survivorId), replacement = catalogButton(replacementId);
  assert.ok(survivor); assert.ok(replacement);
  const savedBytes = Buffer.from(await h.download());
  const saved = deserializeProjectFile(savedBytes.toString());
  assert.equal(saved.elements.some(item => item.id === oldId), false);
  assert.ok(saved.elements.some(item => item.id === survivorId && item.name === name && item.type === type));
  assert.ok(saved.elements.some(item => item.id === replacementId && item.name === name && item.type === type));
  const before = stateOf(h), viewId = h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId;
  assert.equal(survivor.getAttribute('aria-pressed'), 'true');
  assert.equal(replacement.getAttribute('aria-pressed'), 'false');

  h.$('model-analysis-button').click();
  assert.equal(h.$('model-analysis-panel').hidden, false);
  staleAction.click();
  assert.equal(catalogButton(survivorId).getAttribute('aria-pressed'), 'true');
  assert.equal(catalogButton(replacementId).getAttribute('aria-pressed'), 'false');
  assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, viewId);
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), savedBytes);
  assert.ok(!staleAction.isConnected || staleAction.disabled, 'A stale report action is removed or disabled after reopening');
  assert.match(h.$('analysis-quality-summary').textContent, /Модель изменилась/);
  assert.ok([...h.$('analysis-quality-results').querySelectorAll('button')].every(button => button.disabled));

  h.$('analysis-quality-run').click();
  assert.doesNotMatch(h.$('analysis-quality-summary').textContent, /Модель изменилась/);
  const fresh = h.$('analysis-quality-results').querySelector('[data-analysis-rule="duplicate-names"]'); assert.ok(fresh);
  const currentAction = [...fresh.querySelectorAll('button')].find(button => button.textContent.includes(replacementId));
  assert.ok(currentAction); assert.equal(currentAction.disabled, false); currentAction.click();
  assert.equal(catalogButton(replacementId).getAttribute('aria-pressed'), 'true');
  assert.equal(catalogButton(survivorId).getAttribute('aria-pressed'), 'false');
  assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, viewId);
  assert.deepEqual(stateOf(h), before);
  assert.deepEqual(await h.download(), savedBytes);
});

test(mode + ' viewpoint-hidden quality findings navigate to exact off-camera targets without changing the saved projection', async t => {
  const h = await setup(t), fixture = viewpointGraph(), [governed, unbound] = fixture.state.views;
  const hiddenDrawing = governed.occurrences.find(item => item.concept.id === fixture.ids.X);
  const hiddenConnection = governed.connections.find(item => item.relationshipId === fixture.ids.S);
  assert.ok(hiddenDrawing); assert.ok(hiddenConnection);
  hiddenDrawing.bounds = { x: 50000, y: 40000, width: 120, height: 60 };
  const bytes = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(bytes);
  const unboundTreeItem = h.$('views').querySelector('[data-view-scope="tree"][data-view-id="' + unbound.view.id + '"]');
  assert.ok(unboundTreeItem); unboundTreeItem.click();
  assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, unbound.view.id);
  const before = stateOf(h);

  h.$('model-analysis-button').click(); h.$('analysis-quality-run').click();
  const finding = h.$('analysis-quality-results').querySelector('[data-analysis-rule="viewpoint-hidden"]');
  assert.ok(finding);
  assert.match(finding.querySelector('p').textContent, /Фильтр текущего вида скрывает часть сохранённых рисунков/);
  assert.match(finding.querySelector('p').textContent, /Данные остаются в модели; это информация о проекции/);
  assert.match(finding.querySelector('p').textContent, /Количество: 2/);
  const targets = [...finding.querySelectorAll('button')];
  const exact = (kind, targetId) => targets.find(button => button.textContent.endsWith(' · ' + kind + ' · ' + targetId));
  const viewTarget = exact('view', governed.view.id);
  const hiddenElementTarget = exact('element', fixture.ids.X);
  const hiddenRelationshipTarget = exact('relationship', fixture.ids.S);
  assert.equal(targets.length, 3, 'the finding exposes only its exact view and hidden semantic IDs');
  assert.ok(viewTarget); assert.ok(hiddenElementTarget); assert.ok(hiddenRelationshipTarget);

  viewTarget.click();
  assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, governed.view.id);
  const camera = h.$('canvas').getAttribute('viewBox');
  assert.ok(camera);
  const [left, top, width, height] = camera.trim().split(/[ ,]+/).map(Number);
  assert.equal([left, top, width, height].every(Number.isFinite), true);
  assert.ok(hiddenDrawing.bounds.x + hiddenDrawing.bounds.width <= left || hiddenDrawing.bounds.x >= left + width
    || hiddenDrawing.bounds.y + hiddenDrawing.bounds.height <= top || hiddenDrawing.bounds.y >= top + height,
  'the saved drawing is off camera');
  assert.equal(h.$('canvas').querySelector('[data-id="' + hiddenDrawing.id + '"]'), null, 'the viewpoint keeps the exact drawing hidden');

  hiddenElementTarget.click();
  const selected = h.document.querySelector('.catalog button[data-element-id="' + fixture.ids.X + '"]');
  assert.ok(selected); assert.equal(selected.getAttribute('aria-pressed'), 'true', 'navigation selects the exact hidden model concept');
  assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, governed.view.id);
  assert.equal(h.$('canvas').querySelector('[data-id="' + hiddenDrawing.id + '"]'), null);
  assert.equal(h.$('canvas').getAttribute('viewBox'), camera, 'selection leaves the camera unchanged and does not reveal a filtered drawing');
  assert.match(finding.querySelector('p').textContent, /Данные остаются в модели/);
  assert.deepEqual(stateOf(h), before);

  const savedBytes = await h.download();
  assert.deepEqual(savedBytes, bytes);
  assert.deepEqual(stateOf(h), before);
  const saved = deserializeProjectFile(savedBytes.toString());
  const stored = saved.views.find(entry => entry.view.id === governed.view.id);
  assert.equal(stored.view.viewpointId, governed.view.viewpointId);
  assert.deepEqual(stored.occurrences.find(item => item.id === hiddenDrawing.id), hiddenDrawing);
  assert.deepEqual(stored.connections.find(item => item.id === hiddenConnection.id), hiddenConnection);
  assert.deepEqual(saved.viewpoints, fixture.state.viewpoints);
});

test(mode + ' selected drawing concepts preview viewpoint exclusions, Cancel preserves history and one Undo restores exact bytes', async t => {
  const h = await setup(t), store = createStore(createProject('Selected concepts'));
  const run = command => store.execute(command, store.revision).created;
  const viewId = run({ type: 'createView', name: 'Source view' }).viewId;
  const drawings = [
    { elementType: 'ApplicationComponent', name: 'Application 1', x: 40 },
    { elementType: 'ApplicationComponent', name: 'Application 2', x: 260 },
    { elementType: 'Device', name: 'Device 3', x: 480 },
  ].map(({ elementType, name, x }) => run({
    type: 'createElementAndOccurrence', viewId, elementType, name, bounds: { x, y: 40, width: 120, height: 60 },
  }));
  const selectedIds = drawings.map(item => item.elementId);
  const relationshipId = run({
    type: 'createRelationshipAndConnection', viewId, relationshipType: 'Association', label: 'Selected association',
    source: { kind: 'occurrence', id: drawings[0].occurrenceId },
    target: { kind: 'occurrence', id: drawings[1].occurrenceId },
  }).relationshipId;
  const viewpoint = { elementTypes: ['ApplicationComponent'], junctionTypes: [], relationshipTypes: ['Association'] };
  const viewpointId = run({ type: 'createViewpoint', definition: viewpointDefinition(viewpoint) }).viewpointId;
  const state = store.snapshot, sourceView = state.views.find(item => item.view.id === viewId);
  const bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const initial = stateOf(h);
  let nextPointerId = 40;
  const clickDrawing = (drawing, x, y, shiftKey = false) => {
    const pointerId = ++nextPointerId;
    for (const type of ['pointerdown', 'pointerup']) {
      const event = new h.window.Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { button: 0, isPrimary: true, pointerId, clientX: x, clientY: y, shiftKey });
      drawing.dispatchEvent(event);
    }
  };
  for (const [index, conceptId] of selectedIds.entries()) {
    const occurrence = sourceView.occurrences.find(item => item.concept.kind === 'element' && item.concept.id === conceptId);
    const drawing = h.$('canvas').querySelector('[data-kind="occurrence"][data-id="' + occurrence.id + '"]');
    assert.ok(drawing);
    clickDrawing(drawing, occurrence.bounds.x + 20, occurrence.bounds.y + 20, index > 0);
  }
  assert.match(h.$('selection-summary').textContent, /Выбрано: 3/);
  assert.deepEqual(selectedIds.map(conceptId => {
    const occurrence = sourceView.occurrences.find(item => item.concept.id === conceptId);
    return h.$('canvas').querySelector('[data-kind="occurrence"][data-id="' + occurrence.id + '"]').getAttribute('aria-pressed');
  }), ['true', 'true', 'true']);
  assert.deepEqual(stateOf(h), initial);

  h.$('model-analysis-button').click();
  const cancelState = stateOf(h);
  h.$('analysis-generation-selection').click();
  assert.equal(h.$('analysis-generation-source').value, 'selection');
  assert.equal(h.$('analysis-generation-relationships').value, 'between');
  h.change('analysis-generation-viewpoint', viewpointId);
  assert.match(h.$('analysis-generation-summary').textContent, /2 экземпляров · 1 соединений/);
  const excludedLine = [...h.$('analysis-generation-details').children].find(item => item.textContent.includes(selectedIds[2]));
  assert.ok(excludedLine);
  assert.match(excludedLine.textContent, /Device 3/);
  assert.match(excludedLine.textContent, /исключён viewpoint/);
  h.$('analysis-generation-dialog').querySelector('[data-close]').click();
  assert.deepEqual(stateOf(h), cancelState);
  assert.deepEqual(await h.download(), bytes);

  h.$('analysis-generation-selection').click();
  h.change('analysis-generation-viewpoint', viewpointId);
  h.$('analysis-generation-name').value = 'Selected concepts';
  h.$('analysis-generation-name').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  assert.equal(h.$('analysis-generation-submit').disabled, false);
  h.$('analysis-generation-submit').click();
  assert.equal(h.$('analysis-generation-dialog').open, false);
  assert.equal(h.$('undo').disabled, false);
  assert.equal(h.$('redo').disabled, true);

  const after = await h.download(), original = deserializeProjectFile(bytes.toString()), next = deserializeProjectFile(after.toString());
  assert.deepEqual(next.elements, original.elements);
  assert.deepEqual(next.relationships, original.relationships);
  assert.equal(next.views.length, original.views.length + 1);
  const generated = next.views.find(entry => entry.view.name === 'Selected concepts');
  assert.ok(generated);
  assert.equal(generated.view.viewpointId, viewpointId);
  assert.deepEqual(generated.occurrences.map(item => item.concept.id).sort(), selectedIds.slice(0, 2).sort());
  assert.deepEqual(generated.connections.map(item => item.relationshipId), [relationshipId]);
  assert.equal(generated.occurrences.some(item => item.concept.id === selectedIds[2]), false);
  const priorOccurrenceIds = new Set(original.views.flatMap(entry => entry.occurrences.map(item => item.id)));
  const priorConnectionIds = new Set(original.views.flatMap(entry => entry.connections.map(item => item.id)));
  assert.ok(generated.occurrences.every(item => !priorOccurrenceIds.has(item.id)));
  assert.ok(generated.connections.every(item => !priorConnectionIds.has(item.id)));

  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes);
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('redo').disabled, false);
});

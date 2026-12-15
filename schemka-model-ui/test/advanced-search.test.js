import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createStore } from '../../schemka-model-core/src/index.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { fixtureId } from '../../schemka-model-core/fixtures/relationship-project.js';
import { createController } from '../src/controller.js';
import { createProjectSession } from '../src/project-session.js';
import { searchModel, planNameReplacement } from '../../schemka-model-core/src/model-search.js';
import { customizationProject, profileId } from '../../schemka-model-core/fixtures/customization-project.js';
import { viewpointGraph } from '../../schemka-model-core/fixtures/viewpoint-project.js';
import { installAdvancedSearch } from '../src/advanced-search.js';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function setup(t, taskOverride, initial = conceptProject()) {
  const dom = new JSDOM('<!doctype html><body><section id="model-search-region"></section></body>', { pretendToBeVisual: true }); t.after(() => dom.window.close());
  const { document } = dom.window, $ = id => document.getElementById(id), state = structuredClone(initial);
  state.elements[0].name = 'Сервер 2'; state.elements[1].name = 'Сервер 10';
  state.elements[0].properties = [{ key: 'owner', value: 'A' }, { key: 'owner', value: 'B' }, { key: 'keep', value: '<img src=x>' }];
  state.elements[1].properties = [{ key: 'owner', value: 'C' }];
  const store = createStore(state), model = createController(store), session = createProjectSession(store), opened = [], revealed = [], messages = [];
  const task = taskOverride || { run: async (state, options, replacement = null, owners) => replacement === null ? searchModel(state, options) : planNameReplacement(state, options, replacement, owners), cancel() {} };
  const ui = installAdvancedSearch({ document, model, task, openDialog(id) { $(id).setAttribute('open', ''); }, render() { ui.refresh(); }, status: text => messages.push(text), openOwner: owner => opened.push(owner), revealDrawing: ref => revealed.push(ref) });
  const dialog = $('advanced-search-dialog');
  dialog.close = () => { dialog.removeAttribute('open'); dialog.dispatchEvent(new dom.window.Event('close')); };
  const input = (id, value) => { const el = $(id); el.value = value; el.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const submit = () => { $('advanced-search-run').click(); return tick(); };
  ui.open(); await tick();
  return { dom, document, $, store, model, session, state, ui, dialog, input, submit, opened, revealed, messages,
    capture: () => ({ files: store.exportFiles(), revision: store.revision, history: store.history, dirty: session.dirty }) };
}

test('search/filter/preview/cancel never mutate files, history, redo or local dirty', async t => {
  const h = await setup(t); assert.equal(h.$('model-search-advanced').hidden, true); assert.equal(h.$('model-search-region').children.length, 0); h.store.execute({ type: 'renameProject', name: 'Future' }, 0); h.store.undo(h.store.revision); h.ui.refresh(); const before = h.capture();
  h.input('advanced-query', 'Сервер'); await h.submit(); assert.equal(h.$('advanced-search-results').children.length, 2);
  h.input('advanced-replacement', 'Host'); h.$('advanced-replace-all').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Host 2/); assert.match(h.$('advanced-search-preview').textContent, new RegExp(h.state.elements[0].id));
  assert.deepEqual(h.capture(), before); h.$('advanced-search-discard').click(); assert.deepEqual(h.capture(), before);
  h.$('advanced-search-close').click(); assert.deepEqual(h.capture(), before);
});

test('confirmed replace is one command, literal safe text, stale previews and repeated Apply cannot overwrite', async t => {
  const h = await setup(t); h.input('advanced-query', 'Сервер'); await h.submit(); const before = h.capture();
  h.input('advanced-replacement', '<img src=x>'); h.$('advanced-replace-all').click(); await tick();
  assert.equal(h.document.querySelector('img'), null);
  h.$('advanced-search-apply').click(); h.$('advanced-search-apply').click(); await tick();
  assert.equal(h.store.history.undo, 1); assert.equal(h.session.dirty, true); assert.equal(h.store.snapshot.elements[0].name, '<img src=x> 2');
  h.model.undo(); assert.deepEqual(h.store.exportFiles(), before.files); h.ui.refresh(); await h.submit();
  h.$('advanced-replace-all').click(); await tick(); h.model.execute({ type: 'renameProject', name: 'Later' }); const newer = h.capture();
  h.$('advanced-search-apply').click(); assert.deepEqual(h.capture(), newer); assert.match(h.$('advanced-search-error').textContent, /изменилась/);
});

test('property preview scopes checked owners, counts duplicate rows, preserves individuals and requires collision choice', async t => {
  const h = await setup(t); h.input('advanced-query', 'Сервер'); await h.submit();
  assert.match(h.$('advanced-property-common').textContent, /значения различаются.*владельцев 2, записей 3/);
  assert.equal(h.$('advanced-property-sort').disabled, true);
  const check = h.$('advanced-search-results').querySelector('input'); check.click(); h.input('advanced-property-scope', 'checked');
  h.input('advanced-property-key', 'owner'); h.input('advanced-property-new-key', 'keep'); h.$('advanced-property-rename').click();
  assert.match(h.$('advanced-search-preview').textContent, /Коллизии/); assert.equal(h.$('advanced-search-apply').disabled, true);
  h.input('advanced-property-collision', 'merge'); h.$('advanced-property-rename').click(); h.$('advanced-search-apply').click(); await tick();
  assert.deepEqual(h.store.snapshot.elements[0].properties, [{ key: 'keep', value: 'A' }, { key: 'keep', value: 'B' }, { key: 'keep', value: '<img src=x>' }]);
  assert.deepEqual(h.store.snapshot.elements[1].properties, [{ key: 'owner', value: 'C' }]);
  h.model.undo(); assert.deepEqual(h.store.snapshot.elements[0].properties, h.state.elements[0].properties);
});

test('query changes require refresh; invalid regex leaves usable dialog; current-view navigation identifies exact drawing', async t => {
  const h = await setup(t); h.input('advanced-query', 'Сервер'); h.input('advanced-property-key', 'owner');
  h.$('advanced-property-remove').click(); assert.match(h.$('advanced-search-error').textContent, /обновите поиск/);
  h.input('advanced-scope', 'view'); await h.submit(); h.$('advanced-search-prev').click();
  const last = h.revealed.at(-1); h.$('advanced-search-next').click(); const first = h.revealed.at(-1);
  const expectedLast = h.store.snapshot.views.find(entry => entry.view.id === h.model.viewId).occurrences.find(item => item.concept.id === h.state.elements[1].id);
  assert.equal(last.id, expectedLast.id, 'previous from the first result wraps to the last result');
  assert.equal(h.revealed.length, 2); assert.notEqual(first.id, last.id);
  h.$('advanced-search-next').click(); assert.equal(h.revealed.at(-1).id, last.id, 'navigation wraps to the prior result');
  assert.ok(h.revealed.every(ref => ref.viewId === h.model.viewId && ref.kind === 'occurrence'));
  h.$('advanced-regex').click(); h.input('advanced-query', '['); await h.submit(); assert.match(h.$('advanced-search-error').textContent, /Некорректное/);
  assert.equal(h.dialog.open, true); assert.equal(h.store.history.undo, 0);
});

test('model-wide previous and next reveal the exact drawing across views', async t => {
  const state = conceptProject(), sourceView = state.views[0], startView = state.views[1];
  const alphaId = state.elements[0].id, betaId = state.elements[1].id;
  const alphaViewId = 'view-10000000-0000-4000-8000-000000000002', betaViewId = 'view-10000000-0000-4000-8000-000000000003';
  const alternateViewId = 'view-10000000-0000-4000-8000-000000000004';
  const alphaDrawingId = 'occ-10000000-0000-4000-8000-000000000001', betaDrawingId = 'occ-10000000-0000-4000-8000-000000000002';
  const alternateDrawingId = 'occ-10000000-0000-4000-8000-000000000003';
  const drawing = (ownerId, id) => ({ ...structuredClone(sourceView.occurrences.find(item => item.concept.id === ownerId)), id });
  const view = (id, name, occurrences = []) => ({ ...structuredClone(startView), view: { ...structuredClone(startView.view), id, name }, occurrences, connections: [], visualNodes: [], visualConnectors: [] });
  state.junctions = []; state.relationships = [];
  state.views = [
    view(startView.view.id, 'Start'),
    view(alphaViewId, 'Alpha view', [drawing(alphaId, alphaDrawingId)]),
    view(betaViewId, 'Beta view', [drawing(betaId, betaDrawingId)]),
    view(alternateViewId, 'Alpha alternate', [drawing(alphaId, alternateDrawingId)])
  ];
  const h = await setup(t, undefined, state);
  h.input('advanced-query', 'Сервер'); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 2);

  h.$('advanced-search-next').click();
  assert.deepEqual(h.revealed.at(-1), { viewId: betaViewId, kind: 'occurrence', id: betaDrawingId });
  assert.equal(h.document.activeElement.id, 'advanced-result-1');
  h.model.switchView(betaViewId); h.ui.refresh();

  h.$('advanced-search-prev').click();
  assert.deepEqual(h.revealed.at(-1), { viewId: alphaViewId, kind: 'occurrence', id: alphaDrawingId });
  assert.equal(h.document.activeElement.id, 'advanced-result-0');
  h.model.switchView(alphaViewId); h.ui.refresh();

  h.$('advanced-search-next').click();
  assert.deepEqual(h.revealed.at(-1), { viewId: betaViewId, kind: 'occurrence', id: betaDrawingId });
});

test('current-view search excludes viewpoint-hidden objects unless explicitly included', async t => {
  const graph = viewpointGraph({ selection: { elementTypes: ['ApplicationComponent'], junctionTypes: [], relationshipTypes: [] } });
  const h = await setup(t, undefined, graph.state); h.input('advanced-query', 'Сервер'); h.input('advanced-scope', 'view'); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 1);
  assert.match(h.$('advanced-search-results').textContent, new RegExp(h.state.elements[0].id));
  assert.doesNotMatch(h.$('advanced-search-results').textContent, new RegExp(h.state.elements[1].id));
  h.input('advanced-visibility', 'all'); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 2);
  assert.match(h.$('advanced-search-results').textContent, new RegExp(h.state.elements[1].id));
});

test('current-view search and replacement exclude a title-only match in both visibility modes while model scope keeps it', async t => {
  const state = conceptProject(); state.views[0].view.name = 'TitleOnlyToken';
  const h = await setup(t, undefined, state), before = h.store.exportFiles();
  h.input('advanced-query', 'TitleOnlyToken'); h.input('advanced-scope', 'view'); h.input('advanced-replacement', 'Renamed');
  for (const visibility of ['visible', 'all']) {
    h.input('advanced-visibility', visibility); await h.submit();
    assert.equal(h.$('advanced-search-results').children.length, 0, visibility);
    h.$('advanced-replace-all').click(); await tick();
    assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 0/);
    assert.match(h.$('advanced-search-message').textContent, /Изменений нет/);
    assert.equal(h.$('advanced-search-apply').disabled, true);
    assert.deepEqual(h.store.exportFiles(), before);
    h.$('advanced-search-discard').click();
    h.$('advanced-replace-selected').click(); await tick();
    assert.match(h.$('advanced-search-error').textContent, /Выберите объекты/);
    assert.deepEqual(h.store.exportFiles(), before);
  }

  h.input('advanced-scope', 'model'); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 1);
  assert.match(h.$('advanced-search-results').textContent, new RegExp(h.state.views[0].view.id));
  h.$('advanced-replace-all').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 1/);
  assert.match(h.$('advanced-search-preview').textContent, /Renamed/);
  h.$('advanced-search-apply').click(); await tick();
  assert.equal(h.store.snapshot.views[0].view.name, 'Renamed');
  h.model.undo(); assert.deepEqual(h.store.exportFiles(), before);
});

test('current-view replacement keeps one shared owner, exact drawing navigation and byte-exact Undo', async t => {
  const state = conceptProject(), active = state.views[0], other = state.views[1], sharedId = state.elements[0].id;
  active.view.name = 'Сервер 2 view title';
  const first = active.occurrences.find(item => item.concept.id === sharedId), firstDrawingId = first.id;
  active.occurrences.push({ ...structuredClone(first), id: 'occ-10000000-0000-4000-8000-000000000101' });
  other.occurrences.push({ ...structuredClone(first), id: 'occ-10000000-0000-4000-8000-000000000102' });
  const h = await setup(t, undefined, state), before = h.store.exportFiles(), activeViewId = active.view.id;
  assert.equal(h.model.viewId, activeViewId);
  h.input('advanced-query', 'Сервер 2'); h.input('advanced-scope', 'view'); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 1);
  assert.match(h.$('advanced-search-results').textContent, new RegExp(sharedId));
  assert.doesNotMatch(h.$('advanced-search-results').textContent, new RegExp(activeViewId));
  h.$('advanced-search-next').click();
  assert.deepEqual(h.revealed.at(-1), { viewId: activeViewId, kind: 'occurrence', id: firstDrawingId });

  h.input('advanced-replacement', 'Host'); h.$('advanced-replace-all').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 1/);
  h.$('advanced-search-discard').click();
  h.$('advanced-search-results').querySelector('input').click();
  h.$('advanced-replace-selected').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 1/);
  h.$('advanced-search-apply').click(); await tick();
  assert.equal(h.store.snapshot.elements.find(item => item.id === sharedId).name, 'Host');
  assert.equal(h.store.history.undo, 1);
  h.model.undo(); assert.deepEqual(h.store.exportFiles(), before);
});

test('search refreshes after deleting an owner and changing its profile application', async t => {
  const h = await setup(t, undefined, customizationProject());
  const profile = h.$('advanced-profiles').querySelector(`option[value="${profileId}"]`); assert.ok(profile); profile.selected = true;
  h.input('advanced-query', 'Сервер'); await h.submit(); assert.equal(h.$('advanced-search-results').children.length, 2);
  const deletedId = h.state.elements[0].id, retainedId = h.state.elements[1].id;
  h.model.execute({ type: 'deleteElementFromModel', elementId: deletedId }); h.ui.refresh();
  assert.equal(h.$('advanced-search-results').children.length, 0); assert.match(h.$('advanced-search-message').textContent, /Модель изменилась/);
  await h.submit(); assert.equal(h.$('advanced-search-results').children.length, 1);
  assert.match(h.$('advanced-search-results').textContent, new RegExp(retainedId)); assert.doesNotMatch(h.$('advanced-search-results').textContent, new RegExp(deletedId));
  h.model.execute({ type: 'removeProfileApplication', concept: { kind: 'element', id: retainedId }, profileId }); h.ui.refresh();
  assert.equal(h.$('advanced-search-results').children.length, 0); assert.match(h.$('advanced-search-message').textContent, /Модель изменилась/);
  await h.submit(); assert.equal(h.$('advanced-search-results').children.length, 0);
});

test('cancelled and stale asynchronous search results cannot reappear in another session', async t => {
  const pending = []; const task = { run: (...args) => new Promise(resolve => pending.push({ resolve, args })), cancel() {} };
  const h = await setup(t, task); h.$('advanced-search-stop').click(); pending[0].resolve(searchModel(h.state, {})); await tick();
  assert.equal(h.$('advanced-search-results').children.length, 0);
  h.$('advanced-search-run').click(); h.dialog.close(); pending[1].resolve(searchModel(h.state, {})); await tick(); assert.equal(h.dialog.open, false); assert.equal(h.$('advanced-search-results').children.length, 0);
  h.ui.open(); h.model.store = createStore(conceptProject()); h.ui.refresh(); pending[2].resolve(searchModel(h.state, {})); await tick(); assert.equal(h.$('advanced-search-results').children.length, 0);
});

test('replace-all respects the actual result set when a disabled name field would match extra owners', async t => {
  const h = await setup(t); h.model.execute({ type: 'updateMetadata', owner: { kind: 'element', id: h.state.elements[0].id }, documentation: 'Сервер' }); h.ui.refresh();
  h.input('advanced-query', 'Сервер'); h.$('advanced-name').click(); h.$('advanced-properties').click(); await h.submit();
  assert.equal(h.$('advanced-search-results').children.length, 1);
  h.input('advanced-replacement', 'Host'); h.$('advanced-replace-all').click(); await tick(); h.$('advanced-search-apply').click(); await tick();
  assert.equal(h.store.snapshot.elements[0].name, 'Host 2'); assert.equal(h.store.snapshot.elements[1].name, 'Сервер 10');
});

test('multi-selection property preview refuses a changed selection even without a model revision change', async t => {
  const h = await setup(t), drawings = h.model.view.occurrences.filter(item => item.concept.kind === 'element');
  h.model.selectMany(drawings.map(item => ({ kind: 'occurrence', id: item.id })));
  h.input('advanced-property-scope', 'selection'); h.input('advanced-property-key', 'owner'); h.input('advanced-property-value', 'Unified');
  h.$('advanced-property-set').click(); assert.equal(h.$('advanced-search-apply').disabled, false);
  h.model.selectMany([{ kind: 'occurrence', id: drawings[0].id }]); const before = h.capture(); h.$('advanced-search-apply').click();
  assert.deepEqual(h.capture(), before); assert.match(h.$('advanced-search-error').textContent, /изменилась/);
});

test('global property manager rejects a stale preview and can prepare a fresh one without reopening', async t => {
  const h = await setup(t);
  h.dialog.close(); h.ui.open({ propertiesOnly: true });
  const ownerRow = () => [...h.$('advanced-property-common').querySelectorAll('button')].find(button => button.textContent.startsWith('owner:'));
  ownerRow().click(); h.input('advanced-property-new-key', 'stale-rename'); h.$('advanced-property-rename').click();
  assert.equal(h.$('advanced-search-apply').disabled, false);

  h.model.execute({ type: 'renameProject', name: 'Externally changed' });
  const externalState = h.capture(); h.$('advanced-search-apply').click();
  assert.deepEqual(h.capture(), externalState, 'The stale preview must not apply over the external change');
  assert.match(h.$('advanced-search-error').textContent, /изменилась/);
  assert.equal(h.$('advanced-search-apply').disabled, true);

  ownerRow().click(); h.input('advanced-property-new-key', 'fresh-rename'); h.$('advanced-property-rename').click();
  assert.equal(h.$('advanced-search-apply').disabled, false, h.$('advanced-search-error').textContent);
  h.$('advanced-search-apply').click();
  assert.ok(h.store.snapshot.elements[0].properties.some(item => item.key === 'fresh-rename'));
});

test('normal catalogue owner scope previews common/mixed properties and applies only the fixed owners in one Undo', async t => {
 const h = await setup(t), owners = [{ kind: 'project', id: h.state.project.id }, { kind: 'element', id: h.state.elements[0].id }]; h.dialog.close(); h.ui.open({ owners });
 assert.equal(h.$('advanced-property-scope').value, 'catalog'); assert.equal(h.$('advanced-search-results').children.length, 2); const before = h.capture();
 h.input('advanced-property-key', 'owner'); h.input('advanced-property-value', 'Team'); h.$('advanced-property-set').click(); assert.match(h.$('advanced-search-preview').textContent, /Team/); assert.deepEqual(h.capture(), before);
 h.$('advanced-search-apply').click(); await tick(); assert.deepEqual(h.store.snapshot.project.properties, [{ key: 'owner', value: 'Team' }]); assert.equal(h.store.snapshot.elements[0].properties.filter(item => item.key === 'owner').every(item => item.value === 'Team'), true); assert.deepEqual(h.store.snapshot.elements[1].properties, h.state.elements[1].properties); assert.equal(h.store.history.undo, 1); h.model.undo(); assert.deepEqual(h.store.exportFiles(), before.files);
 h.dialog.close(); assert.throws(() => h.ui.open({ owners: [{ kind: 'element', id: 'missing' }] }), /устарело/); assert.deepEqual(h.store.exportFiles(), before.files);
});

test('combined search refreshes selected property and resets filters', async t => {
  const state = customizationProject();
  const secondProfile = fixtureId('prf', 2);
  state.customizationProfiles.push({ ...structuredClone(state.customizationProfiles[0]), id: secondProfile, name: 'Second' });
  state.elements[1].profileApplications = [{ profileId: secondProfile, values: {} }];
  const h = await setup(t, undefined, state);
  const [a, b] = h.state.elements.map(item => item.id);
  const select = (id, values) => {
    const el = h.$(id);
    for (const option of el.options) option.selected = values.includes(option.value);
    el.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  };
  const ids = () => [...h.$('advanced-search-results').querySelectorAll('.advanced-search-result > p')]
    .map(p => p.textContent.split(' · ').at(-1));
  select('advanced-types', ['Grouping', 'ApplicationComponent']);
  select('advanced-profiles', [profileId, secondProfile]);
  h.input('advanced-query', 'Сервер');
  await h.submit();
  assert.deepEqual(ids().sort(), [a, b].sort());
  assert.match(h.dialog.textContent, /через И; варианты внутри одного списка — через ИЛИ/);
  select('advanced-profiles', [secondProfile]);
  await h.submit();
  assert.deepEqual(ids(), [b]);
  select('advanced-profiles', [profileId, secondProfile]);
  select('advanced-keys', ['owner']);
  h.$('advanced-name').click();
  h.$('advanced-documentation').click();
  h.model.execute({ type: 'updateMetadata', owner: { kind: 'element', id: a }, properties: [{ key: 'owner', value: 'Сервер' }, { key: 'owner', value: 'B' }] });
  h.ui.refresh();
  await h.submit();
  assert.deepEqual(ids(), [a]);
  h.$('advanced-search-results').querySelector('input').click();
  h.model.execute({ type: 'updateMetadata', owner: { kind: 'element', id: a }, properties: [{ key: 'owner', value: 'Z' }, { key: 'owner', value: 'B' }] });
  h.ui.refresh();
  assert.deepEqual(ids(), [], 'stale results are invalidated');
  assert.match(h.$('advanced-search-message').textContent, /Наймите|Найти \/ обновить/);
  await h.submit();
  assert.deepEqual(ids(), [], 'fresh search excludes the disabled name field');
  h.$('advanced-search-reset').click(); await tick();
  assert.equal(h.$('advanced-query').value, '');
  assert.ok([...h.$('advanced-types').selectedOptions].length === 0);
  assert.ok([...h.$('advanced-profiles').selectedOptions].length === 0);
  assert.ok(ids().includes(a) && ids().includes(b));
  assert.equal(new Set(ids()).size, ids().length);
  assert.equal(h.$('advanced-search-results').querySelector('input:checked'), null);
});



test('catalog Replace All previews exact owners under case, word and kind filters and undoes once', async t => {
  const state = conceptProject();
  const shared = state.elements[0].id, relation = state.relationships[0].id;
  const folder = fixtureId('fld', 1);
  state.relationships = [state.relationships[0]];
  state.relationships[0].label = 'Сервер 2';
  for (const view of state.views) view.connections = [];
  state.junctions[0].name = 'Сервер 20';
  state.junctions[1].name = 'сервер 2';
  state.folders = [{ id: folder, name: 'Сервер 2', parentFolderId: null,
    members: [{ kind: 'element', id: shared }], documentation: '', properties: [] }];
  const occurrence = state.views[0].occurrences.find(item => item.concept.id === shared);
  state.views[1].occurrences.push({ ...structuredClone(occurrence), id: fixtureId('occ', 101) });

  const h = await setup(t, undefined, state);
  const before = h.capture(), snapshot = structuredClone(h.store.snapshot);
  const ids = () => [...h.$('advanced-search-results').querySelectorAll('.advanced-search-result > p')]
    .map(row => row.textContent.split(' · ').at(-1)).sort();
  const kinds = values => {
    const select = h.$('advanced-kinds');
    for (const option of select.options) option.selected = values.includes(option.value);
    select.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  };
  const preview = async () => { h.$('advanced-replace-all').click(); await tick(); };
  const checkPreview = expected => {
    const panel = h.$('advanced-search-preview');
    assert.equal(panel.hidden, false);
    assert.equal(panel.querySelector('h3').textContent, 'Будут изменены объекты: ' + expected.length);
    assert.deepEqual([...panel.querySelectorAll('details > summary')].map(row => row.textContent).sort(), expected.slice().sort());
    assert.equal(h.$('advanced-search-apply').disabled, false);
  };
  h.input('advanced-query', 'Сервер 2');
  h.input('advanced-replacement', 'Узел');
  h.$('advanced-documentation').click();
  h.$('advanced-properties').click();
  kinds(['element', 'junction', 'folder', 'relationship']);
  await h.submit();
  const near = state.junctions.map(item => item.id);
  assert.deepEqual(ids(), [shared, relation, folder, ...near].sort());
  h.$('advanced-case').click();
  await h.submit();
  assert.deepEqual(ids(), [shared, relation, folder, near[0]].sort());
  h.$('advanced-whole').click();
  await h.submit();
  assert.deepEqual(ids(), [shared, relation, folder].sort());

  kinds(['element']);
  await preview();
  assert.match(h.$('advanced-search-error').textContent, /обновите поиск/);
  await h.submit();
  await preview();
  checkPreview(['element · ' + shared]);
  h.$('advanced-search-discard').click();
  assert.deepEqual(h.capture(), before);

  kinds(['element', 'folder', 'relationship']);
  await h.submit();
  await preview();
  const expectedIds = ['element · ' + shared, 'folder · ' + folder, 'relationship · ' + relation];
  checkPreview(expectedIds);
  h.$('advanced-search-discard').click();
  assert.deepEqual(h.capture(), before);
  await preview();
  checkPreview(expectedIds);
  h.$('advanced-search-apply').click();
  h.$('advanced-search-apply').click();
  await tick();
  snapshot.elements.find(item => item.id === shared).name = 'Узел';
  snapshot.relationships.find(item => item.id === relation).label = 'Узел';
  snapshot.folders.find(item => item.id === folder).name = 'Узел';
  assert.deepEqual(h.store.snapshot, snapshot);
  assert.equal(h.store.history.undo, before.history.undo + 1);
  h.model.undo();
  assert.deepEqual(h.store.exportFiles(), before.files);
  assert.equal(h.store.history.undo, before.history.undo);
});

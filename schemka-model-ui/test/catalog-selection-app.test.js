import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, production } from './app-test-fixture.js';
import { conceptProject } from '../../schemka-model-core/fixtures/concept-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/project-file.js';
import { fixtureId } from '../../schemka-model-core/fixtures/relationship-project.js';
import { viewpointGraph } from '../../schemka-model-core/fixtures/viewpoint-project.js';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
test(`${production ? 'production' : 'source'} ordinary tree mixed selection reaches group inspector and fixed-owner bulk properties with exact Undo`, async t => {
 const h = await setup(t), state = conceptProject(); state.elements[0].properties = [{ key: 'owner', value: 'A' }]; state.relationships[0].properties = [{ key: 'owner', value: 'B' }]; const before = Buffer.from(serializeProjectFile(state)); await h.load(before);
 for (const el of h.document.querySelectorAll('.catalog details')) if (['tree-model', 'tree-common', 'tree-relationships'].includes(el.id) || el.dataset.catalogSection) el.open = true;
 const element = h.document.querySelector(`.catalog button[data-element-id="${state.elements[0].id}"]`); element.click();
 const relationship = h.document.querySelector(`.catalog button[data-relationship-id="${state.relationships[0].id}"]`); relationship.dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
 assert.equal(h.$('catalog-selection-summary').hidden, false); assert.match(h.$('catalog-selection-status').textContent, /2/); assert.equal(h.$('undo').disabled, true);
 assert.equal(h.$('catalog-selection-properties'), null);
 const hit = h.document.querySelector(`.catalog button[data-element-id="${state.elements[0].id}"]`); hit.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 320 }));
 const properties = h.$('context-menu').querySelector('[data-context-action="properties"]'); assert.equal(properties.getAttribute('role'), 'menuitem'); properties.click(); assert.equal(h.$('catalog-selection-dialog').open, true); assert.match(h.$('catalog-selection-details').textContent, /owner: Разные значения/);
 h.$('catalog-selection-edit').click(); assert.equal(h.$('catalog-selection-dialog').open, false); assert.equal(h.$('advanced-search-dialog').open, true); assert.equal(h.$('advanced-property-scope').value, 'catalog'); assert.equal(h.$('advanced-search-results').children.length, 2);
 h.change('advanced-property-key', 'owner'); h.change('advanced-property-value', 'Team'); h.$('advanced-property-set').click(); assert.match(h.$('advanced-search-preview').textContent, /Team/); h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
 const after = deserializeProjectFile(await h.download()); assert.equal(after.elements[0].properties[0].value, 'Team'); assert.equal(after.relationships[0].properties[0].value, 'Team'); assert.deepEqual(after.elements[1].properties, state.elements[1].properties); assert.match(h.$('history-state').textContent, /1 действий/);
 h.$('undo').click(); assert.deepEqual(await h.download(), before);
 h.pointer(h.$('canvas'), 'pointerdown'); assert.equal(h.$('catalog-selection-summary').hidden, true);
 h.pointer(h.$('canvas'), 'pointerup');
});

test('actual catalogue group moves all selected concepts through context preview and one Undo', async t => {
 const { createProject, createStore } = await import('../../schemka-model-core/src/index.js');
 const store = createStore(createProject('Catalogue group')), run = command => store.execute(command, store.revision).created;
 run({ type: 'createView', name: 'Main' }); const folderId = run({ type: 'createFolder', name: 'Target' }).folderId;
 const ids = ['Role', 'Process'].map((elementType, index) => run({ type: 'createElementInModel', elementType, name: `Selected ${index}` }).elementId);
 const h = await setup(t), bytes = Buffer.from(serializeProjectFile(store.snapshot)); await h.load(bytes);
 for (const element of h.document.querySelectorAll('.catalog details')) element.open = true;
 const row = id => h.document.querySelector(`.catalog button[data-element-id="${id}"]`);
 row(ids[0]).click(); row(ids[1]).dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
 assert.equal(h.$('catalog-new-concept'), null);
 row(ids[0]).dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 350 }));
 const move = h.$('context-menu').querySelector('[data-context-action="move-concept"]'); assert.ok(move); assert.equal(move.getAttribute('role'), 'menuitem'); move.click();
 assert.equal(h.$('catalog-folder-dialog').open, true); h.$('catalog-move-target').value = folderId; h.$('catalog-move-target').dispatchEvent(new h.window.Event('change'));
 h.$('catalog-folder-dialog').querySelector('form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true })); assert.equal(h.$('catalog-folder-dialog').open, false, h.$('catalog-folder-dialog').querySelector('.error').textContent);
 const state = deserializeProjectFile(await h.download()); assert.deepEqual(state.folders.find(folder => folder.id === folderId).members.map(item => item.id).sort(), [...ids].sort()); assert.match(h.$('history-state').textContent, /1 действий/);
 h.$('undo').click(); assert.deepEqual(await h.download(), bytes);
});

test(`${production ? 'production' : 'source'} catalogue explains a missing or viewpoint-hidden drawing without changing the model`, async t => {
  const h = await setup(t), { state, ids, draws } = viewpointGraph();
  const baseline = Buffer.from(serializeProjectFile(state));
  const style = h.document.createElement('style');
  style.textContent = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  h.document.head.append(style);
  await h.load(baseline);

  const activate = name => {
    const id = state.views.find(entry => entry.view.name === name).view.id;
    h.document.querySelector(`.catalog [data-view-scope="tree"][data-view-id="${id}"]`).click();
    assert.equal(h.$('view-title').textContent, name);
  };
  const choose = (kind, id) => {
    const selector = `.catalog button[data-${kind}-id="${id}"]`;
    h.document.querySelector(selector).click();
    assert.equal(h.document.querySelector(selector).getAttribute('aria-pressed'), 'true');
  };
  const canvas = h.$('canvas'), status = h.$('status'), external = h.$('external-feedback');
  const unchanged = name => {
    assert.equal(h.$('view-title').textContent, name);
    assert.match(h.$('history-state').textContent, /0 действий/);
    assert.equal(h.$('undo').disabled, true);
    assert.equal(h.$('redo').disabled, true);
    assert.equal(h.$('file-state').dataset.dirty, 'false');
  };

  activate('Governed');
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  for (const [kind, symbol] of [['element', 'X'], ['relationship', 'S']]) {
    assert.equal(canvas.querySelector(`[data-id="${draws[symbol]}"]`), null);
    choose(kind, ids[symbol]);
    assert.match(status.textContent, /рисунок в текущем виде скрыт фильтром viewpoint/i);
    assert.equal(canvas.querySelector('.selected'), null);
    unchanged('Governed');
  }

  choose('element', ids.A);
  assert.equal(canvas.querySelector(`[data-id="${draws.A}"]`).getAttribute('aria-pressed'), 'true');
  assert.match(status.textContent, /^Объект выбран(?:$| · )/);
  unchanged('Governed');

  activate('Unbound');
  h.$('preferences-button').click();
  h.$('preferences-display-statusBar').checked = false;
  h.$('preferences-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.window.getComputedStyle(status.closest('footer')).display, 'none');
  choose('element', ids.A);
  assert.equal(external.hidden, false);
  assert.notEqual(h.window.getComputedStyle(external).display, 'none');
  assert.equal(external.getAttribute('role'), 'alert');
  assert.match(external.textContent, /в текущем виде нет рисунка этого объекта/i);
  assert.equal(canvas.querySelector('.selected'), null);
  unchanged('Unbound');
  assert.deepEqual(await h.download(), baseline);
});

test('linked selection can be disabled independently of drawing effects and keeps explicit navigation and exact model bytes', async t => {
  const h = await setup(t), { state, ids, draws } = viewpointGraph();
  const bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  const viewId = state.views.find(entry => entry.view.name === 'Governed').view.id;
  h.document.querySelector('.catalog [data-view-scope="tree"][data-view-id="' + viewId + '"]').click();
  for (const section of h.document.querySelectorAll('.catalog details')) section.open = true;

  const tree = ref => h.document.querySelector('.catalog button[data-element-id="' + ids[ref] + '"]');
  const shape = ref => h.$('canvas').querySelector('[data-id="' + draws[ref] + '"]');
  const pressed = element => element.getAttribute('aria-pressed');
  const key = (symbol, shiftKey = false) => shape(symbol).dispatchEvent(new h.window.KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true, shiftKey,
  }));
  const changeLink = (from, to) => {
    h.$('preferences-button').click();
    const input = h.$('preferences-behavior-linkedSelection');
    assert.equal(input.type, 'checkbox');
    assert.equal(input.checked, from);
    input.checked = to;
    h.$('preferences-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(h.$('preferences-dialog').open, false);
    assert.equal(JSON.parse(h.window.localStorage.getItem('arkita.preferences.v1')).settings.behavior.linkedSelection, to);
  };

  tree('A').click();
  assert.equal(pressed(shape('A')), 'true');
  key('D');
  assert.equal(pressed(tree('D')), 'true');
  assert.equal(pressed(tree('A')), 'false');

  changeLink(true, false);
  tree('A').click();
  assert.equal(pressed(tree('A')), 'true');
  assert.equal(pressed(tree('D')), 'false');
  assert.equal(pressed(shape('D')), 'true');

  const properties = h.document.querySelector('[data-command="inspector-button"]');
  h.$('project-name').click();
  const draft = h.document.querySelector('.inline-editor input');
  assert.ok(draft);
  properties.click();
  assert.equal(h.$('inspector-panel').open, false);
  assert.equal(draft.isConnected, true, 'Properties must preserve an active edit');
  draft.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  properties.click();
  assert.equal(h.$('inspector-panel').open, true);
  assert.equal(h.$('inspector-content').querySelector('.object-name').dataset.renameId, ids.A);
  assert.deepEqual([pressed(tree('A')), pressed(shape('D'))], ['true', 'true'],
    'viewing catalogue properties must preserve both independent selections');
  assert.equal(h.$('view-title').textContent, 'Governed');
  assert.equal(h.$('undo').disabled, true);
  h.$('inspector-close').click();
  assert.deepEqual([pressed(tree('A')), pressed(shape('D'))], ['true', 'true']);
  assert.deepEqual(await h.download(), bytes);

  tree('D').dispatchEvent(new h.window.MouseEvent('click', { bubbles: true, ctrlKey: true }));
  assert.equal(pressed(tree('A')), 'true');
  assert.equal(pressed(tree('D')), 'true');
  assert.equal(pressed(shape('A')), 'false');

  key('A');
  assert.equal(pressed(tree('A')), 'true');
  assert.equal(pressed(tree('D')), 'true');
  assert.equal(pressed(shape('D')), 'false');
  key('D', true);
  assert.equal(pressed(shape('A')), 'true');
  assert.equal(pressed(shape('D')), 'true');
  assert.equal(h.$('catalog-selection-summary').hidden, false);

  tree('X').click();
  assert.doesNotMatch(h.$('status').textContent, /рисунок .* скрыт фильтром/);
  assert.equal(pressed(shape('A')), 'true');
  h.$('model-search').value = ids.D;
  h.$('model-search').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('model-search-results').querySelector('[data-search-id="' + ids.D + '"]').click();
  assert.equal(pressed(shape('D')), 'true');
  assert.equal(pressed(shape('A')), 'false');
  h.$('model-search-clear').click();

  changeLink(false, true);
  tree('X').click();
  assert.match(h.$('status').textContent, /рисунок в текущем виде скрыт фильтром viewpoint/i);
  assert.equal(h.$('view-title').textContent, 'Governed');
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('redo').disabled, true);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.deepEqual(await h.download(), bytes);
});

test(`${production ? 'production' : 'source'} Where-used Escape returns to independent catalogue properties`, async t => {
  const h = await setup(t), { state, ids, draws } = viewpointGraph();
  const governed = state.views.find(entry => entry.view.name === 'Governed');
  const unbound = state.views.find(entry => entry.view.name === 'Unbound');
  const otherDrawingId = fixtureId('occ', 100);
  const original = governed.occurrences.find(item => item.id === draws.A);
  unbound.occurrences.push({ ...structuredClone(original), id: otherDrawingId });
  const bytes = Buffer.from(serializeProjectFile(state));
  await h.load(bytes);
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${governed.view.id}"]`).click();
  for (const section of h.document.querySelectorAll('.catalog details')) section.open = true;

  h.$('preferences-button').click();
  h.$('preferences-behavior-linkedSelection').checked = false;
  h.$('preferences-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('preferences-dialog').open, false);

  const rowA = () => h.document.querySelector(`.catalog button[data-element-id="${ids.A}"]`);
  const activeView = () => h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId;
  const selectedDrawing = () => h.$('canvas').querySelector('[data-kind="occurrence"].selected');
  const inspectorId = () => h.$('inspector-content').querySelector('.object-name').dataset.renameId;
  const historyState = () => [h.$('history-state').textContent, h.$('undo').disabled, h.$('redo').disabled, h.$('file-state').dataset.dirty];
  h.$('canvas').querySelector(`[data-id="${draws.D}"]`).dispatchEvent(new h.window.KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true,
  }));
  rowA().click();
  assert.equal(rowA().getAttribute('aria-pressed'), 'true');
  assert.equal(selectedDrawing().dataset.id, draws.D);
  const history = historyState();

  const dialog = h.$('where-used-dialog');
  const openUsagesOfA = () => {
    h.document.querySelector('[data-command="inspector-button"]').click();
    assert.equal(h.$('inspector-panel').open, true);
    assert.equal(inspectorId(), ids.A, 'Properties starts on catalogue A');
    const action = h.$('inspector-content').querySelector('[data-inspector-action="where-used"]');
    action.focus();
    action.click();
    assert.equal(dialog.open, true);
    assert.equal(h.$('inspector-panel').open, false);
  };
  openUsagesOfA();
  dialog.dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(dialog.open, false);
  assert.equal(h.$('inspector-panel').open, true);
  const restoredId = inspectorId();
  assert.equal(h.document.activeElement.dataset.inspectorAction, 'where-used');
  assert.equal(rowA().getAttribute('aria-pressed'), 'true');
  assert.equal(selectedDrawing().dataset.id, draws.D);
  assert.equal(activeView(), governed.view.id);
  assert.deepEqual(historyState(), history);
  h.$('inspector-close').click();
  assert.deepEqual(await h.download(), bytes, 'Escape preserves saved bytes');

  openUsagesOfA();
  h.$('where-used-list').querySelector(`[data-drawing-id="${otherDrawingId}"]`).click();
  assert.equal(dialog.open, false);
  assert.equal(activeView(), unbound.view.id);
  assert.equal(selectedDrawing().dataset.id, otherDrawingId);
  assert.equal(h.document.activeElement, selectedDrawing());
  assert.deepEqual(historyState(), history);
  assert.deepEqual(await h.download(), bytes, 'Explicit Where-used navigation preserves saved bytes');

  assert.equal(restoredId, ids.A, 'Escape must restore catalogue A properties, not the selected canvas D');
});


test(`${production ? 'production' : 'source'} context-menu Where-used Escape restores catalogue properties after a canvas selection`, async t => {
  const h = await setup(t), { state, ids, draws } = viewpointGraph();
  const bytes = Buffer.from(serializeProjectFile(state));
  const governed = state.views.find(entry => entry.view.name === 'Governed');
  await h.load(bytes);
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${governed.view.id}"]`).click();
  for (const section of h.document.querySelectorAll('.catalog details')) section.open = true;

  h.$('preferences-button').click();
  h.$('preferences-behavior-linkedSelection').checked = false;
  h.$('preferences-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('preferences-dialog').open, false);

  const rowA = () => h.document.querySelector(`.catalog button[data-element-id="${ids.A}"]`);
  const activeView = () => h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId;
  const selectedDrawing = () => h.$('canvas').querySelector('[data-kind="occurrence"].selected');
  const inspectorId = () => h.$('inspector-content').querySelector('.object-name').dataset.renameId;
  const historyState = () => [h.$('history-state').textContent, h.$('undo').disabled, h.$('redo').disabled, h.$('file-state').dataset.dirty];

  h.$('canvas').querySelector(`[data-id="${draws.D}"]`).dispatchEvent(new h.window.KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true,
  }));
  assert.equal(selectedDrawing().dataset.id, draws.D);
  assert.equal(rowA().getAttribute('aria-pressed'), 'false', 'Canvas selection must leave the catalogue row unselected');
  const history = historyState();

  rowA().dispatchEvent(new h.window.MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 320,
  }));
  const properties = h.$('context-menu').querySelector('[data-context-action="properties"]');
  assert.equal(properties.getAttribute('role'), 'menuitem');
  properties.click();
  assert.equal(h.$('inspector-panel').open, true);
  assert.equal(inspectorId(), ids.A, 'Context-menu Properties opens catalogue A directly');

  const action = h.$('inspector-content').querySelector('[data-inspector-action="where-used"]');
  action.focus();
  action.click();
  const dialog = h.$('where-used-dialog');
  assert.equal(dialog.open, true);
  assert.equal(h.$('inspector-panel').open, false);
  dialog.dispatchEvent(new h.window.Event('cancel', { cancelable: true }));

  assert.equal(dialog.open, false);
  assert.equal(h.$('inspector-panel').open, true);
  const restoredId = inspectorId();
  assert.equal(rowA().getAttribute('aria-pressed'), 'false');
  assert.equal(selectedDrawing().dataset.id, draws.D);
  assert.equal(activeView(), governed.view.id);
  assert.deepEqual(historyState(), history);
  h.$('inspector-close').click();
  assert.deepEqual(await h.download(), bytes);

  assert.equal(restoredId, ids.A, 'Escape must restore catalogue A, not the selected canvas D');
});
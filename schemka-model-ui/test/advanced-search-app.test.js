import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production, richLifecycleFixture } from './app-test-fixture.js';
import { fixtureId } from '../../schemka-model-core/fixtures/relationship-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
test(`${production ? 'production' : 'source'} global property manager preserves an advanced property draft when switching modes`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture();
  await h.load(Buffer.from(serializeProjectFile(fixture.state)));
  const advanced = () => { const command = h.document.querySelector('[data-command="model-search-advanced"]'); command.closest('.app-menu').open = true; command.click(); };
  const manager = () => { const command = h.document.querySelector('[data-command="user-properties-manager"]'); command.closest('.app-menu').open = true; command.click(); };
  advanced(); await tick();
  h.$('advanced-property-key').value = 'owner';
  h.$('advanced-property-value').value = 'unfinished value';
  h.$('advanced-property-new-key').value = 'unfinished rename';
  h.change('advanced-property-collision', 'merge');
  h.$('advanced-search-close').click();

  manager(); await tick();
  h.$('advanced-search-close').click();
  advanced(); await tick();

  assert.equal(h.$('advanced-property-key').value, 'owner');
  assert.equal(h.$('advanced-property-value').value, 'unfinished value');
  assert.equal(h.$('advanced-property-new-key').value, 'unfinished rename');
  assert.equal(h.$('advanced-property-collision').value, 'merge');
});

test(`${production ? 'production' : 'source'} global property manager remains usable after an external model change`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture();
  await h.load(Buffer.from(serializeProjectFile(fixture.state)));
  h.$('new-view').click(); h.$('new-view-name').value = 'Temporary view';
  h.$('view-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('undo').disabled, false);

  const command = h.document.querySelector('[data-command="user-properties-manager"]');
  command.closest('.app-menu').open = true; command.click(); await tick();
  h.$('undo').click(); await tick();

  const owner = [...h.$('advanced-property-common').querySelectorAll('button')].find(item => item.textContent.startsWith('owner:'));
  assert.ok(owner, 'The global property list remains visible after the model changes');
  owner.click(); h.$('advanced-property-new-key').value = 'owner-updated';
  h.$('advanced-property-rename').click();
  assert.equal(h.$('advanced-search-apply').disabled, false, h.$('advanced-search-error').textContent);
});

test(`${production ? 'production' : 'source'} advanced search is reachable, applies one rename command, preserves metadata and roundtrips through Save/Undo`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), original = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(original);
  assert.equal(h.$('model-search-advanced').hidden, true); assert.equal(h.$('model-search-region').contains(h.$('model-search-advanced')), false);
  const command = h.document.querySelector('[data-command="model-search-advanced"]'); assert.ok(command); command.closest('.app-menu').open = true; command.click(); assert.equal(h.$('advanced-search-dialog').open, true); await tick();
  const input = (id, value) => { h.$(id).value = value; h.$(id).dispatchEvent(new h.window.Event('input', { bubbles: true })); };
  input('advanced-query', 'Shared'); h.$('advanced-search-run').click(); await tick();
  input('advanced-replacement', 'Updated'); h.$('advanced-replace-all').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Updated collaboration/);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
  assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.match(h.$('history-state').textContent, /1 действий/);
  const saved = await h.download(), state = deserializeProjectFile(saved);
  assert.equal(state.elements.find(item => item.id === fixture.a.elementId).name, 'Updated collaboration');
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, fixture.state.elements.find(item => item.id === fixture.a.elementId).properties);
  h.$('undo').click(); assert.deepEqual(await h.download(), original);
  h.$('redo').click(); assert.deepEqual(await h.download(), saved);
});

test(`${production ? 'production' : 'source'} global property manager previews collisions, cancels safely and applies one undoable rename`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), stateWithProjectProperty = structuredClone(fixture.state);
  stateWithProjectProperty.project.properties = [{ key: 'owner', value: 'Project' }];
  const original = Buffer.from(serializeProjectFile(stateWithProjectProperty));
  await h.load(original);
  const input = (id, value) => { h.$(id).value = value; h.$(id).dispatchEvent(new h.window.Event('input', { bubbles: true })); };
  const searchCommand = h.document.querySelector('[data-command="model-search-advanced"]');
  searchCommand.closest('.app-menu').open = true; searchCommand.click(); input('advanced-query', 'Shared'); h.$('advanced-search-run').click(); await tick(); await tick();
  const propertyScope = h.$('advanced-property-scope'); propertyScope.value = 'checked'; propertyScope.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  h.$('advanced-search-close').click();
  const command = h.document.querySelector('[data-command="user-properties-manager"]'); assert.ok(command);
  command.closest('.app-menu').open = true; command.click(); await tick();
  assert.equal(h.$('advanced-search-dialog').dataset.mode, 'properties');
  assert.equal(h.$('advanced-search-properties').open, true);
  assert.equal(h.$('advanced-search-dialog').querySelector('form').hidden, true);
  assert.equal(h.$('advanced-query').value, 'Shared', 'Opening the manager preserves advanced-search criteria');
  await tick();
  const propertyRow = key => [...h.$('advanced-property-common').querySelectorAll('button')].find(item => item.textContent.startsWith(`${key}:`));
  assert.match(propertyRow('owner').textContent, /владельцев 2, записей 2/);
  propertyRow('owner').click();
  input('advanced-property-new-key', 'escaped'); h.$('advanced-property-rename').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Коллизии ключей/);
  assert.equal(h.$('advanced-search-apply').disabled, true);
  h.$('advanced-search-close').click();
  assert.equal(h.$('advanced-query').value, 'Shared');
  assert.equal(propertyScope.value, 'checked', 'Opening and cancelling the global manager preserves the search property scope');
  assert.deepEqual(await h.download(), original, 'Cancel after a collision leaves the model unchanged');

  searchCommand.closest('.app-menu').open = true; searchCommand.click(); await tick();
  assert.equal(propertyScope.value, 'checked', 'Reopening advanced search keeps its prior property scope');
  h.$('advanced-search-close').click();

  command.closest('.app-menu').open = true; command.click(); propertyRow('owner').click();
  input('advanced-property-new-key', 'cancelled-rename'); h.$('advanced-property-rename').click(); await tick();
  assert.equal(h.$('advanced-search-apply').disabled, false, 'A valid rename preview can be cancelled');
  const escape = new h.window.Event('cancel', { cancelable: true }); h.$('advanced-search-dialog').dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true); assert.equal(h.$('advanced-search-dialog').open, false);
  assert.deepEqual(await h.download(), original, 'Escape closes the valid preview without changing the model');

  command.closest('.app-menu').open = true; command.click(); await tick(); await tick(); propertyRow('owner').click();
  input('advanced-property-new-key', 'owner-renamed'); h.$('advanced-property-rename').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 2/);
  assert.match(h.$('advanced-search-preview').textContent, /owner-renamed/);
  h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
  assert.match(h.$('history-state').textContent, /1 действий/);
  const saved = await h.download(), state = deserializeProjectFile(saved);
  assert.deepEqual(state.project.properties, [{ key: 'owner-renamed', value: 'Project' }]);
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, [
    { key: 'owner-renamed', value: 'Synthetic' },
    ...fixture.state.elements.find(item => item.id === fixture.a.elementId).properties.slice(1),
  ]);
  h.$('undo').click(); assert.deepEqual(await h.download(), original);
  h.$('redo').click(); assert.deepEqual(await h.download(), saved);

  command.closest('.app-menu').open = true; command.click(); propertyRow('owner-renamed').click(); h.$('advanced-property-remove').click(); await tick();
  assert.match(h.$('advanced-search-preview').textContent, /Будут изменены объекты: 2/);
  h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
  const removed = await h.download(), withoutProperty = deserializeProjectFile(removed);
  assert.deepEqual(withoutProperty.project.properties, []);
  assert.equal(withoutProperty.elements.find(item => item.id === fixture.a.elementId).properties.some(item => item.key === 'owner-renamed'), false);
  h.$('undo').click(); assert.deepEqual(await h.download(), saved);
  h.$('redo').click(); assert.deepEqual(await h.download(), removed);
});
for (const mode of ['all', 'missing']) test('queued property preview distinguishes all and missing without applying a cancelled set (' + mode + ')', async t => {
  const h = await setup(t), { state, a, b } = richLifecycleFixture();
  const first = state.elements.find(item => item.id === a.elementId);
  const second = state.elements.find(item => item.id === b.elementId);
  first.name = 'BulkProbe A'; second.name = 'BulkProbe B';
  first.properties = [{ key: 'owner', value: 'A' }];
  second.properties = [{ key: 'owner', value: 'B' }, { key: 'keep', value: 'untouched' }];
  const original = Buffer.from(serializeProjectFile(state));
  await h.load(original);
  const history = h.$('history-state').textContent;
  const input = (id, value) => {
    const el = h.$(id); el.value = value;
    el.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  };
  const command = h.document.querySelector('[data-command="model-search-advanced"]');
  command.closest('.app-menu').open = true; command.click(); await tick();
  input('advanced-query', 'BulkProbe'); h.$('advanced-search-run').click(); await tick(); await tick();
  h.change('advanced-property-mode', mode);
  const entries = [{ key: 'owner', value: 'new' }, { key: 'alpha', value: '1' }, { key: 'beta', value: '2' }];
  for (const row of entries) {
    input('advanced-property-key', row.key); input('advanced-property-value', row.value);
    h.$('advanced-property-queue').click();
  }
  assert.equal(h.$('advanced-property-draft').children.length, 3);
  h.$('advanced-property-add').click();
  const preview = h.$('advanced-search-preview');
  assert.equal(preview.hidden, false);
  const rows = [...preview.querySelectorAll('details')];
  assert.equal(rows.length, 2);
  for (const item of [first, second]) {
    const row = rows.find(el => el.querySelector('summary').textContent === 'element · ' + item.id);
    assert.ok(row, 'Preview includes the exact owner ' + item.id);
    const after = [...item.properties, ...entries.filter(entry => mode === 'all' || entry.key !== 'owner')];
    assert.equal(row.querySelector('pre').textContent,
      'До:\n' + JSON.stringify({ properties: item.properties }, null, 2) +
      '\nПосле:\n' + JSON.stringify({ properties: after }, null, 2));
  }
  assert.equal(h.$('history-state').textContent, history);
  h.$('advanced-search-discard').click();
  assert.equal(preview.hidden, true); assert.equal(h.$('advanced-search-apply').disabled, true);
  h.$('advanced-search-close').click();
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('undo').disabled, true); assert.equal(h.$('redo').disabled, true);
  assert.deepEqual(await h.download(), original);
});

test(`${production ? 'production' : 'source'} property suggestions, add/remove and saved order survive native-file reopen`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture();
  await h.load(Buffer.from(serializeProjectFile(fixture.state)));
  const openSearch = async query => {
    const command = h.document.querySelector('[data-command="model-search-advanced"]');
    command.closest('.app-menu').open = true; command.click(); await tick();
    h.$('advanced-query').value = query; h.$('advanced-query').dispatchEvent(new h.window.Event('input', { bubbles: true }));
    h.$('advanced-search-run').click(); await tick();
  };
  const input = (id, value) => {
    h.$(id).value = value; h.$(id).dispatchEvent(new h.window.Event('input', { bubbles: true }));
  };
  const apply = async action => {
    h.$(action).click(); assert.equal(h.$('advanced-search-apply').disabled, false, h.$('advanced-search-error').textContent);
    h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
  };

  await openSearch('Shared collaboration');
  input('advanced-property-key', 'owner');
  assert.deepEqual([...h.$('advanced-property-keys').options].map(option => option.value).includes('owner'), true);
  assert.deepEqual([...h.$('advanced-property-values').options].map(option => option.value), ['Synthetic']);
  input('advanced-property-value', 'Synthetic'); h.change('advanced-property-mode', 'all'); h.$('advanced-property-queue').click();
  await apply('advanced-property-add');
  let saved = await h.download(), state = deserializeProjectFile(saved);
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, [
    { key: 'owner', value: 'Synthetic' }, { key: 'escaped', value: '<script>\r\n日本語 & "' }, { key: 'owner', value: 'Synthetic' },
  ]);
  await h.load(saved);
  state = deserializeProjectFile(await h.download());
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, [
    { key: 'owner', value: 'Synthetic' }, { key: 'escaped', value: '<script>\r\n日本語 & "' }, { key: 'owner', value: 'Synthetic' },
  ]);

  await openSearch('Shared collaboration'); input('advanced-property-key', 'owner');
  await apply('advanced-property-remove');
  saved = await h.download(); state = deserializeProjectFile(saved);
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, [{ key: 'escaped', value: '<script>\r\n日本語 & "' }]);
  await h.load(saved);
  state = deserializeProjectFile(await h.download());
  assert.deepEqual(state.elements.find(item => item.id === fixture.a.elementId).properties, [{ key: 'escaped', value: '<script>\r\n日本語 & "' }]);
});

test(`${production ? 'production' : 'source'} property row reorder is saved and restored without changing values`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture();
  await h.load(Buffer.from(serializeProjectFile(fixture.state)));
  const command = h.document.querySelector('[data-command="model-search-advanced"]');
  command.closest('.app-menu').open = true; command.click(); await tick();
  h.$('advanced-query').value = 'Shared collaboration'; h.$('advanced-query').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('advanced-search-run').click(); await tick();
  const order = h.$('advanced-property-order'); assert.equal(order.options.length, 2);
  order.options[1].selected = true; h.$('advanced-property-up').click();
  assert.equal(h.$('advanced-search-apply').disabled, false);
  h.$('advanced-search-apply').click(); await tick(); h.$('advanced-search-close').click();
  const saved = await h.download(), expected = [
    { key: 'escaped', value: '<script>\r\n日本語 & "' }, { key: 'owner', value: 'Synthetic' },
  ];
  assert.deepEqual(deserializeProjectFile(saved).elements.find(item => item.id === fixture.a.elementId).properties, expected);
  await h.load(saved);
  assert.deepEqual(deserializeProjectFile(await h.download()).elements.find(item => item.id === fixture.a.elementId).properties, expected);
});

test(`${production ? 'production' : 'source'} catalogue folders survive search, property edits and reset`, async t => {
  const h = await setup(t), { state, a, b } = richLifecycleFixture();
  const expanded = fixtureId('fld', 1), collapsed = fixtureId('fld', 2);
  state.folders = [
    { id: expanded, name: 'Expanded', parentFolderId: null, members: [{ kind: 'element', id: a.elementId }], documentation: '', properties: [] },
    { id: collapsed, name: 'Collapsed', parentFolderId: null, members: [{ kind: 'element', id: b.elementId }], documentation: '', properties: [] },
  ];
  const original = Buffer.from(serializeProjectFile(state));
  await h.load(original);
  const folder = id => h.document.querySelector('.catalog details[data-folder-id="' + id + '"]');
  const checkFolders = () => {
    assert.ok(folder(expanded)); assert.ok(folder(collapsed));
    assert.equal(folder(expanded).open, true);
    assert.equal(folder(collapsed).open, false);
  };
  assert.ok(folder(expanded)); assert.ok(folder(collapsed));
  if (!folder(expanded).open) folder(expanded).querySelector('summary > button').click();
  if (folder(collapsed).open) folder(collapsed).querySelector('summary > button').click();
  checkFolders();

  const input = (id, value) => {
    h.$(id).value = value;
    h.$(id).dispatchEvent(new h.window.Event('input', { bubbles: true }));
  };
  input('model-search', 'Shared collaboration');
  h.change('model-search-category', 'element');
  assert.equal(h.$('tree-model').hidden, true);
  assert.deepEqual([...h.$('model-search-results').querySelectorAll('[data-search-id]')].map(el => el.dataset.searchId), [a.elementId]);
  h.$('model-search-clear').click();
  assert.equal(h.$('tree-model').hidden, false);
  assert.equal(h.$('model-search-category').value, 'all'); checkFolders();

  const command = h.document.querySelector('[data-command="model-search-advanced"]');
  const openSearch = () => { command.closest('.app-menu').open = true; command.click(); };
  const ids = () => [...h.$('advanced-search-results').querySelectorAll('.advanced-search-result > p')]
    .map(el => el.textContent.split(' · ').at(-1)).sort();
  const search = async () => { h.$('advanced-search-run').click(); await tick(); };
  openSearch();
  h.$('advanced-name').click(); h.$('advanced-documentation').click();
  h.$('advanced-kinds').value = 'element';
  h.$('advanced-kinds').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  input('advanced-query', 'Synthetic'); await search();
  assert.deepEqual(ids(), [a.elementId]);
  const oldResult = h.$('advanced-search-results').querySelector('.advanced-search-result');
  h.$('advanced-search-close').click();
  assert.equal(h.$('undo').disabled, true);

  const element = folder(expanded).querySelector('button[data-element-id="' + a.elementId + '"]');
  assert.ok(element); element.click();
  if (!h.$('inspector-panel').open) h.document.querySelector('[data-command="inspector-button"]').click();
  assert.equal(h.$('inspector-panel').open, true);
  h.$('object-properties-edit').click();
  assert.equal(h.$('object-properties-dialog').open, true);
  const owner = [...h.$('object-properties-fields').querySelectorAll('.property-row')]
    .find(row => row.querySelector('[name=name]').value === 'owner')?.querySelector('[name=value]');
  assert.ok(owner); owner.value = 'Updated owner'; owner.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('object-properties-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('object-properties-dialog').open, false);
  const saved = await h.download(), expected = structuredClone(state);
  expected.elements.find(item => item.id === a.elementId).properties.find(row => row.key === 'owner').value = 'Updated owner';
  assert.deepEqual(deserializeProjectFile(saved), expected);
  assert.match(h.$('history-state').textContent, /1 действий/);
  checkFolders();

  openSearch(); await tick();
  assert.equal(oldResult.isConnected, false, 'the previous result was replaced after the edit');
  input('advanced-query', 'Synthetic'); await search();
  assert.deepEqual(ids(), [], 'the old property value no longer matches');
  input('advanced-query', 'Updated owner');
  assert.match(h.$('advanced-search-message').textContent, /Параметры изменены/);
  await search(); assert.deepEqual(ids(), [a.elementId], 'explicit refresh finds the edited owner');
  h.$('advanced-search-reset').click(); await tick();
  assert.equal(h.$('advanced-query').value, '');
  for (const id of ['kinds', 'types', 'views', 'profiles', 'keys']) assert.equal(h.$('advanced-' + id).selectedOptions.length, 0);
  for (const id of ['name', 'documentation', 'properties']) assert.equal(h.$('advanced-' + id).checked, true);
  assert.equal(h.$('advanced-scope').value, 'model');
  assert.equal(h.$('advanced-visibility').value, 'visible');
  const allIds = [state.project.id, ...state.elements.map(x => x.id), ...state.junctions.map(x => x.id),
    ...state.relationships.map(x => x.id), ...state.folders.map(x => x.id),
    ...state.views.flatMap(x => [x.view.id, ...(x.visualNodes || []).map(y => y.id), ...(x.visualConnectors || []).map(y => y.id)])];
  assert.deepEqual(ids(), allIds.sort(), 'reset returns each exact model ID once');
  h.$('advanced-search-close').click(); checkFolders();
  assert.deepEqual(await h.download(), saved);
  h.$('undo').click(); assert.deepEqual(await h.download(), original); checkFolders();
  h.$('redo').click(); assert.deepEqual(await h.download(), saved); checkFolders();
});

test(`${production ? 'production' : 'source'} search selects an unmatched folder when all folders are shown`, async t => {
  const h = await setup(t), { state, a } = richLifecycleFixture();
  const folderA = fixtureId('fld', 323), folderB = fixtureId('fld', 324);
  state.elements.find(item => item.id === a.elementId).name = 'UniqueProbe323';
  state.folders = [folderA, folderB].map((id, index) => ({
    id, name: 'Unmatched folder ' + index, parentFolderId: null,
    members: [], documentation: '', properties: [],
  }));
  const original = Buffer.from(serializeProjectFile(state));
  await h.load(original);
  const history = h.$('history-state').textContent;
  const command = h.document.querySelector('[data-command="model-search-advanced"]');
  command.closest('.app-menu').open = true; command.click(); await tick();
  h.$('advanced-query').value = 'UniqueProbe323';
  h.$('advanced-query').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const search = async () => { h.$('advanced-search-run').click(); await tick(); await tick(); };
  const rows = () => [...h.$('advanced-search-results').querySelectorAll('.advanced-search-result')];
  const id = row => row.querySelector('p').textContent.split(' · ').at(-1);
  await search();
  assert.deepEqual(rows().map(id), [a.elementId]);

  const folders = h.$('advanced-folders'), filters = folders.closest('details');
  filters.querySelector('summary').click();
  assert.equal(filters.open, true);
  folders.click(); await search();
  assert.deepEqual(rows().map(id).sort(), [a.elementId, folderA, folderB].sort());
  const target = rows().find(row => id(row) === folderB);
  assert.ok(target);
  target.querySelector('input[type=checkbox]').click();
  assert.deepEqual(rows().filter(row => row.querySelector('input').checked).map(id), [folderB]);
  assert.equal(h.$('history-state').textContent, history);

  h.$('advanced-search-reset').click(); await tick(); await tick();
  const resetIds = rows().map(id);
  assert.equal(new Set(resetIds).size, resetIds.length);
  for (const expected of [a.elementId, folderA, folderB]) assert.ok(resetIds.includes(expected));
  h.$('advanced-search-close').click();
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('undo').disabled, true); assert.equal(h.$('redo').disabled, true);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.deepEqual(await h.download(), original);
});


// Each scenario owns one app fixture; loading a saved file never resets the Undo session.
async function propertyScopeFixture(t, propertiesA, propertiesB, multiple = false) {
  const h = await setup(t), fixture = richLifecycleFixture();
  fixture.state.elements.find(item => item.id === fixture.a.elementId).properties = propertiesA;
  fixture.state.elements.find(item => item.id === fixture.b.elementId).properties = propertiesB;
  const original = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(original);
  h.$('views').querySelector('[data-view-id="' + fixture.viewId + '"]').click();
  const select = (id, shiftKey = false) => {
    const drawing = h.$('canvas').querySelector('[data-kind="occurrence"][data-id="' + id + '"]');
    assert.ok(drawing);
    drawing.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
  };
  select(fixture.a.occurrenceId);
  if (multiple) select(fixture.b.occurrenceId, true);
  assert.equal(h.$('canvas').querySelectorAll('.selected[data-kind="occurrence"]').length, multiple ? 2 : 1);
  const input = (id, value) => {
    h.$(id).value = value;
    h.$(id).dispatchEvent(new h.window.Event('input', { bubbles: true }));
  };
  const command = h.document.querySelector('[data-command="model-search-advanced"]');
  command.closest('.app-menu').open = true; command.click();
  input('advanced-query', 'Shared'); h.$('advanced-search-run').click();
  await tick(); await tick(); await tick();
  h.change('advanced-property-scope', 'selection');
  const apply = async () => {
    assert.equal(h.$('advanced-search-apply').disabled, false, h.$('advanced-search-error').textContent);
    h.$('advanced-search-apply').click(); await tick(); await tick(); await tick();
  };
  return { h, fixture, original, input, apply };
}

test('app property suggestions track creation, rename and deletion in the selected drawing', async t => {
  const { h, fixture, original, input, apply } = await propertyScopeFixture(t,
    [{ key: 'ProbeAlpha', value: 'red' }], [{ key: 'ProbeBeta', value: 'blue' }]);
  const keys = () => [...h.$('advanced-property-keys').options].map(option => option.value);
  const values = key => {
    input('advanced-property-key', key);
    return [...h.$('advanced-property-values').options].map(option => option.value);
  };
  assert.ok(keys().includes('ProbeAlpha')); assert.ok(keys().includes('ProbeBeta'));
  assert.deepEqual(values('ProbeAlpha'), ['red']); assert.deepEqual(values('ProbeBeta'), ['blue']);
  input('advanced-property-key', 'ProbeNew'); input('advanced-property-value', 'amber');
  h.$('advanced-property-queue').click(); h.$('advanced-property-add').click(); await apply();
  assert.ok(keys().includes('ProbeNew')); assert.deepEqual(values('ProbeNew'), ['amber']);
  input('advanced-property-new-key', 'ProbeRenamed'); h.$('advanced-property-rename').click(); await apply();
  assert.equal(keys().includes('ProbeNew'), false); assert.ok(keys().includes('ProbeRenamed'));
  assert.deepEqual(values('ProbeRenamed'), ['amber']); assert.deepEqual(values('ProbeBeta'), ['blue']);
  input('advanced-property-key', 'ProbeRenamed');
  h.$('advanced-property-remove').click(); await apply();
  assert.equal(keys().includes('ProbeRenamed'), false); assert.deepEqual(values('ProbeRenamed'), []);
  h.$('advanced-search-close').click();
  const expected = deserializeProjectFile(original);
  assert.deepEqual(expected.elements.find(item => item.id === fixture.b.elementId).properties, [{ key: 'ProbeBeta', value: 'blue' }]);
  assert.deepEqual(await h.download(), original, 'Other owners and all original data survive');
});

test('app property order moves multiple rows and stably sorts duplicate keys with Undo in the original session', async t => {
  const initial = [{ key: 'z', value: '0' }, { key: 'a', value: 'first' }, { key: 'b', value: 'middle' }, { key: 'a', value: 'second' }];
  const { h, fixture, original, apply } = await propertyScopeFixture(t, initial, [{ key: 'other', value: 'untouched' }]);
  const order = h.$('advanced-property-order');
  assert.equal(order.disabled, false); assert.equal(order.options.length, 4);
  order.options[1].selected = true; order.options[2].selected = true;
  h.$('advanced-property-up').click(); await apply();
  h.$('advanced-property-sort').click(); await apply();
  h.$('advanced-search-close').click();
  const saved = await h.download(), reopened = deserializeProjectFile(saved);
  const expected = deserializeProjectFile(original);
  expected.elements.find(item => item.id === fixture.a.elementId).properties = [initial[1], initial[3], initial[2], initial[0]];
  assert.deepEqual(reopened, expected, 'Separate decode of saved order keeps duplicate values stable');
  h.$('undo').click();
  const moved = deserializeProjectFile(await h.download());
  expected.elements.find(item => item.id === fixture.a.elementId).properties = [initial[1], initial[2], initial[0], initial[3]];
  assert.deepEqual(moved, expected);
  h.$('undo').click(); assert.deepEqual(await h.download(), original);
});

test('app mixed canvas properties edit only the selected owners and never persist the mixed marker', async t => {
  const a = [{ key: 'shared', value: 'A' }, { key: 'onlyA', value: 'keep A' }];
  const b = [{ key: 'shared', value: 'B' }, { key: 'onlyB', value: 'keep B' }];
  const { h, fixture, original, input, apply } = await propertyScopeFixture(t, a, b, true);
  const rows = [...h.$('advanced-property-common').querySelectorAll('button')];
  const shared = rows.find(row => row.textContent.startsWith('shared:'));
  assert.ok(shared); assert.match(shared.textContent, /значения различаются/);
  assert.equal(h.$('advanced-property-sort').disabled, true);
  assert.equal(h.$('advanced-property-up').disabled, true);
  assert.equal(h.$('advanced-property-down').disabled, true);
  assert.match(h.$('advanced-property-sort').parentElement.textContent, /Для группы объектов они отключены/);
  shared.click(); input('advanced-property-value', 'Unified');
  h.$('advanced-property-set').click(); await apply();
  h.$('advanced-search-close').click();
  const expected = deserializeProjectFile(original);
  expected.elements.find(item => item.id === fixture.a.elementId).properties = [{ key: 'shared', value: 'Unified' }, a[1]];
  expected.elements.find(item => item.id === fixture.b.elementId).properties = [{ key: 'shared', value: 'Unified' }, b[1]];
  assert.deepEqual(deserializeProjectFile(await h.download()), expected);
  assert.match(h.$('history-state').textContent, /1 действий/);
  h.$('undo').click(); assert.deepEqual(await h.download(), original);
});

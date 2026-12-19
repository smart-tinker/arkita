import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { createStore } from '../../schemka-model-core/src/index.js';
import { production, setup, richLifecycleFixture } from './app-test-fixture.js';

const mode = production ? 'production' : 'source';
function command(h, name) {
  if (name === 'object-properties-edit') {
    command(h, 'inspector-button');
    assert.equal(h.$('inspector-panel').open, true);
    h.$('object-properties-edit').click();
    assert.equal(h.$('inspector-panel').open, false);
    return;
  }
  const button = h.document.querySelector(`[data-command="${name}"]`);
  assert.ok(button, `Workbench menu exposes ${name}`); button.click();
}
function selectDrawing(h, id) {
  const drawing = h.$('canvas').querySelector(`[data-id="${id}"]`);
  assert.ok(drawing); drawing.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}
function input(h, field, value) {
  field.value = value; field.dispatchEvent(new h.window.Event('input', { bubbles: true }));
}
const submit = (h, prefix) => h.$(`${prefix}-form`).dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
const property = (h, key) => [...h.$('object-properties-fields').querySelectorAll('.property-row')]
  .find(row => row.querySelector('[name=name]').value === key)?.querySelector('[name=value]');
function beforeUnload(h) {
  const event = new h.window.Event('beforeunload', { cancelable: true }); h.window.dispatchEvent(event); return event.defaultPrevented;
}

function propertyScopeFixture() {
  const fixture = richLifecycleFixture();
  fixture.state.elements.find(item => item.id === fixture.a.elementId).properties.push({ key: 'scope-key', value: 'semantic owner value' });
  const store = createStore(fixture.state), run = command => store.execute(command, store.revision).created;
  const folderId = run({ type: 'createFolder', name: 'Scoped folder' }).folderId;
  const junction = run({ type: 'createJunctionAndOccurrence', viewId: fixture.viewId, junctionType: 'AndJunction', name: 'Scoped junction', bounds: { x: 620, y: 80, width: 60, height: 60 } });
  const visualNodeId = run({ type: 'createVisualNode', viewId: fixture.viewId, kind: 'note', name: 'Scoped note', text: 'Local drawing metadata', properties: [
    { key: 'scope-key', value: 'first visual value' }, { key: 'scope-key', value: '' }, { key: 'scope-key', value: 'last visual value' }
  ], bounds: { x: 620, y: 220, width: 180, height: 100 } }).visualNodeId;
  const groupId = run({ type: 'createVisualNode', viewId: fixture.viewId, kind: 'group', name: 'Scoped group', bounds: { x: 900, y: 220, width: 180, height: 100 } }).visualNodeId;
  const visualConnectorId = run({ type: 'createVisualConnector', viewId: fixture.viewId, name: 'Scoped connector',
    source: { kind: 'visualNode', id: visualNodeId }, target: { kind: 'visualNode', id: groupId }, routePoints: [] }).visualConnectorId;
  return { ...fixture, state: deserializeProjectFile(serializeProjectFile(store.snapshot)), folderId,
    junctionId: junction.junctionId, junctionOccurrenceId: junction.occurrenceId, visualNodeId, visualConnectorId };
}

function openPropertiesForOwner(h, owner) {
  if (owner.kind === 'project') {
    h.$('project-metadata').click();
    h.$('metadata-properties').click();
  } else if (owner.kind === 'view') {
    h.document.querySelector('[data-view-scope="tree"][data-view-id="' + owner.id + '"]').click();
    h.$('view-metadata').click();
    h.$('metadata-properties').click();
  } else if (owner.kind === 'folder') {
    const target = h.document.querySelector('.catalog details[data-folder-id="' + owner.id + '"] > summary button');
    assert.ok(target, 'The exact folder is present in the catalogue');
    target.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 220 }));
    const action = h.$('context-menu').querySelector('[data-context-action="properties"]');
    assert.ok(action, 'Folder context exposes its properties action');
    action.click();
    assert.equal(h.$('metadata-dialog').open, true);
    h.$('metadata-properties').click();
  } else if (owner.kind === 'visualNode' || owner.kind === 'visualConnector') {
    const view = h.document.querySelector(`.catalog [data-view-scope="tree"][data-view-id="${owner.viewId}"]`);
    assert.ok(view, 'The exact drawing view is present in the catalogue');
    view.click();
    selectDrawing(h, owner.id);
    command(h, 'inspector-button');
    assert.equal(h.$('visual-dialog').open, true, 'The selected drawing opens its visual editor');
    h.$('visual-metadata').click();
    assert.equal(h.$('metadata-dialog').open, true);
    h.$('metadata-properties').click();
  } else {
    selectDrawing(h, owner.drawingId);
    if (!h.$('inspector-panel').open) h.$('inspector-button').click();
    assert.ok(h.$('object-properties-edit'));
    h.$('object-properties-edit').click();
  }
  assert.equal(h.$('object-properties-dialog').open, true, 'The selected owner opens the properties editor');
}

const scopeRows = h => [...h.$('object-properties-fields').querySelectorAll('.property-row')]
  .filter(row => row.querySelector('[name="name"]').value === 'scope-key');
function removeEmptyScopeRow(h) {
  const rows = scopeRows(h);
  assert.equal(rows.length, 3);
  assert.equal(rows[1].querySelector('[name="value"]').value, '');
  rows[1].querySelector('.property-remove').click();
  assert.deepEqual(scopeRows(h).map(row => row.querySelector('[name="value"]').value), ['first visual value', 'last visual value']);
}


test(mode + ' app: property scope follows the exact project, view, folder, semantic and drawing owner', async t => {
  const h = await setup(t), fixture = propertyScopeFixture(), initial = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(initial);
  const state = fixture.state;
  const owners = [
    { kind: 'project', id: state.project.id, name: state.project.name, scope: 'Свойства всей модели.' },
    { kind: 'view', id: fixture.viewId, name: state.views.find(item => item.view.id === fixture.viewId).view.name, scope: 'Свойства этого представления.' },
    { kind: 'folder', id: fixture.folderId, name: 'Scoped folder', scope: 'Свойства этой папки модели.' },
    { kind: 'element', id: fixture.a.elementId, drawingId: fixture.a.occurrenceId, name: state.elements.find(item => item.id === fixture.a.elementId).name, scope: 'Свойства общие для всех представлений объекта.' },
    { kind: 'junction', id: fixture.junctionId, drawingId: fixture.junctionOccurrenceId, name: 'Scoped junction', scope: 'Свойства общие для всех представлений объекта.' },
    { kind: 'relationship', id: fixture.relation.relationshipId, drawingId: fixture.relation.connectionId, name: 'Shared flow', scope: 'Свойства общие для всех представлений объекта.' },
    { kind: 'visualNode', id: fixture.visualNodeId, viewId: fixture.viewId, name: 'Scoped note', scope: 'Свойства этого рисунка только в этом представлении.' },
    { kind: 'visualConnector', id: fixture.visualConnectorId, viewId: fixture.viewId, name: 'Scoped connector', scope: 'Свойства этого рисунка только в этом представлении.' }
  ];
  const history = h.$('history-state').textContent, undoDisabled = h.$('undo').disabled, redoDisabled = h.$('redo').disabled;
  for (const owner of owners) {
    openPropertiesForOwner(h, owner);
    assert.equal(h.$('object-properties-reference').textContent, '«' + owner.name + '» · ' + owner.scope, owner.kind + ' scope');
    h.$('object-properties-cancel').click();
    if (h.$('inspector-panel').open) h.$('inspector-close').click();
  }
  assert.deepEqual(await h.download(), initial);
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.equal(h.$('undo').disabled, undoDisabled);
  assert.equal(h.$('redo').disabled, redoDisabled);
});

test(mode + ' app: deleting a duplicate empty-value property is row-local, cancellable and one exact Undo', async t => {
  const h = await setup(t), fixture = propertyScopeFixture(), initial = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(initial);
  const owner = { kind: 'visualNode', id: fixture.visualNodeId, viewId: fixture.viewId };
  const history = h.$('history-state').textContent, undoDisabled = h.$('undo').disabled, redoDisabled = h.$('redo').disabled;
  openPropertiesForOwner(h, owner); removeEmptyScopeRow(h); h.$('object-properties-cancel').click();
  assert.deepEqual(await h.download(), initial);
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.equal(h.$('undo').disabled, undoDisabled);
  assert.equal(h.$('redo').disabled, redoDisabled);

  openPropertiesForOwner(h, owner); removeEmptyScopeRow(h); submit(h, 'object-properties');
  assert.equal(h.$('object-properties-dialog').open, false);
  const expected = structuredClone(fixture.state);
  expected.views.find(item => item.view.id === fixture.viewId).visualNodes.find(item => item.id === fixture.visualNodeId).properties =
    [{ key: 'scope-key', value: 'first visual value' }, { key: 'scope-key', value: 'last visual value' }];
  assert.equal(h.$('file-state').dataset.dirty, 'true');
  assert.deepEqual(await h.download(), Buffer.from(serializeProjectFile(expected)));
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.deepEqual(expected.elements.find(item => item.id === fixture.a.elementId).properties.filter(item => item.key === 'scope-key'),
    [{ key: 'scope-key', value: 'semantic owner value' }]);
  assert.equal(h.$('undo').disabled, false);

  command(h, 'undo');
  assert.equal(h.$('file-state').dataset.dirty, 'true');
  assert.deepEqual(await h.download(), initial);
  assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('redo').disabled, false);
});

test(`${mode} app: properties open explicitly for the context target and cancelling a name draft preserves the model`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(); await h.load(serializeProjectFile(fixture.state));
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  selectDrawing(h, fixture.a.occurrenceId);
  assert.equal(h.$('inspector-panel').open, false);
  assert.equal(h.document.querySelector('.toolbox #inspector-content'), null);
  const target = h.$('canvas').querySelector(`[data-id="${fixture.b.occurrenceId}"]`);
  target.dispatchEvent(new h.window.MouseEvent('contextmenu', { button: 2, clientX: 120, clientY: 120, bubbles: true, cancelable: true }));
  h.$('context-menu').querySelector('[data-context-action="properties"]').click();
  assert.equal(h.$('inspector-panel').open, true);
  assert.equal(h.$('context-menu').hidden, true);
  assert.equal(h.$('inspector-content').querySelector('.object-name').dataset.renameId, fixture.b.elementId);
  assert.equal(h.$('inspector-content').querySelector('.inspector-advanced').open, false);
  h.$('inspector-content').querySelector('.object-name').click();
  const field = h.$('inspector-content').querySelector('.inline-editor input'); assert.ok(field);
  input(h, field, 'Cancelled name');
  const history = h.$('history-state').textContent;
  command(h, 'save'); assert.equal(h.$('file-dialog').open, false);
  h.$('inspector-panel').dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(h.$('inspector-panel').open, false); assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.equal(h.$('history-state').textContent, history);
  assert.deepEqual(deserializeProjectFile(await h.download()), fixture.state);
});

test(`${mode} app: inspector explains protected ID and type without changing the model or history`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), initial = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(initial);
  const history = h.$('history-state').textContent, undoDisabled = h.$('undo').disabled, redoDisabled = h.$('redo').disabled;
  h.document.querySelector(`[data-element-id="${fixture.a.elementId}"]`).click();
  if (!h.$('inspector-panel').open) command(h, 'inspector-button');
  const content = h.$('inspector-content'), kind = content.querySelector('.object-kind');
  assert.match(kind.textContent, /Collaboration/);
  const typeHelp = content.querySelector('.object-kind-explanation');
  assert.ok(typeHelp, 'inspector explains the read-only type and the supported change action');
  assert.equal(typeHelp.closest('.inspector-advanced'), null, 'type help stays visible beside the type');
  assert.match(typeHelp.textContent, /только для чтения/i);
  assert.match(typeHelp.textContent, /Изменить тип/);
  assert.match(typeHelp.textContent, /связанные отношения/i);
  assert.equal(kind.querySelector('input'), null);

  content.querySelector('.inspector-advanced').open = true;
  const identity = content.querySelector('.object-identity'); identity.open = true;
  const idHelp = identity.querySelector('.object-identity-explanation');
  assert.ok(idHelp, 'inspector explains why the stable ID cannot be edited');
  assert.match(idHelp.textContent, /закреплён за объектом/i);
  assert.match(idHelp.textContent, /отношения и рисунки/i);
  assert.match(idHelp.textContent, /сохраняется/i);
  assert.equal(identity.querySelector('.object-id input'), null);

  assert.deepEqual(await h.download(), initial);
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('undo').disabled, undoDisabled);
  assert.equal(h.$('redo').disabled, redoDisabled);
});

test(`${mode} app: modal properties hand documentation editing one dialog and one undoable change`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(); await h.load(serializeProjectFile(fixture.state));
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click(); selectDrawing(h, fixture.a.occurrenceId);
  command(h, 'inspector-button');
  h.$('inspector-content').querySelector('[data-inspector-action="documentation"]').click();
  assert.deepEqual([...h.document.querySelectorAll('dialog[open]')].map(item => item.id), ['documentation-dialog']);
  input(h, h.$('documentation-value'), 'Shared documentation'); submit(h, 'documentation');
  assert.equal(h.document.querySelector('dialog[open]'), null);
  const edited = structuredClone(fixture.state); edited.elements.find(item => item.id === fixture.a.elementId).documentation = 'Shared documentation';
  assert.deepEqual(deserializeProjectFile(await h.download()), edited);
  command(h, 'undo'); assert.deepEqual(deserializeProjectFile(await h.download()), fixture.state);
  command(h, 'redo'); assert.deepEqual(deserializeProjectFile(await h.download()), edited);
});

test(`${mode} app: modal name F2 edits only its focused title, guards modified/IME keys and preserves cancellation and atomic undo`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), initial = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(initial); h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  selectDrawing(h, fixture.a.occurrenceId); command(h, 'inspector-button');
  const title = () => h.$('inspector-content').querySelector('.object-name');
  const press = (target, key, extra = {}) => {
    const event = new h.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(event); return event;
  };
  const history = h.$('history-state').textContent;
  title().focus();
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    assert.equal(press(title(), 'F2', modifiers).defaultPrevented, false);
    assert.equal(h.document.querySelector('.inline-editor'), null);
  }
  h.$('inspector-close').focus(); press(h.$('inspector-close'), 'F2');
  assert.equal(h.document.querySelector('.inline-editor'), null);
  title().focus(); assert.equal(press(title(), 'F2').defaultPrevented, true);
  let field = h.$('inspector-content').querySelector('.inline-editor input'); assert.ok(field);
  assert.equal(h.document.activeElement, field); input(h, field, 'Cancelled name');
  press(field, 'Escape');
  assert.equal(h.$('inspector-panel').open, true); assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.equal(h.document.activeElement, title()); assert.equal(h.$('history-state').textContent, history);
  press(title(), 'F2'); field = h.$('inspector-content').querySelector('.inline-editor input'); input(h, field, 'Shared F2 name');
  press(field, 'Enter'); press(field, 'Enter');
  assert.equal(h.$('inspector-panel').open, true); assert.equal(title().textContent, 'Shared F2 name');
  assert.equal(h.document.activeElement, title()); assert.match(h.$('history-state').textContent, /1 действий/);
  const changed = structuredClone(fixture.state); changed.elements.find(element => element.id === fixture.a.elementId).name = 'Shared F2 name';
  press(title(), 'F2'); field = h.$('inspector-content').querySelector('.inline-editor input'); input(h, field, 'Discard on close');
  h.$('inspector-panel').dispatchEvent(new h.window.Event('cancel', { cancelable: true }));
  assert.equal(h.$('inspector-panel').open, false); assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.deepEqual(deserializeProjectFile(await h.download()), changed);
  command(h, 'undo'); assert.deepEqual(await h.download(), initial);
  command(h, 'redo'); assert.deepEqual(deserializeProjectFile(await h.download()), changed);
});

test(`${mode} app: advanced properties stay expanded after an undoable action redraws the modal`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(); await h.load(serializeProjectFile(fixture.state));
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click(); selectDrawing(h, fixture.a.occurrenceId);
  command(h, 'inspector-button'); h.$('inspector-content').querySelector('.inspector-advanced').open = true;
  const add = [...h.$('inspector-content').querySelectorAll('button')].find(button => button.textContent === 'Добавить экземпляр в этот вид');
  add.focus(); add.click();
  assert.equal(h.$('inspector-panel').open, true);
  assert.equal(h.$('inspector-content').querySelector('.inspector-advanced').open, true);
  assert.equal(h.document.activeElement.textContent, 'Добавить экземпляр в этот вид');
  h.$('inspector-close').click(); command(h, 'undo');
  assert.deepEqual(deserializeProjectFile(await h.download()), fixture.state);
});

test(`${mode} app: workbench property and size commands save shared metadata and view-local geometry with exact undo/redo`, async t => {
  if (production) assert.equal(readFileSync(new URL('../../dist/model/src/object-properties.js', import.meta.url), 'utf8'),
    readFileSync(new URL('../src/object-properties.js', import.meta.url), 'utf8'), 'Production properties module must match source; rebuild first');
  const h = await setup(t), fixture = richLifecycleFixture(), initial = fixture.state;
  await h.load(serializeProjectFile(initial));
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click(); selectDrawing(h, fixture.a.occurrenceId);
  command(h, 'object-properties-edit'); assert.equal(h.$('object-properties-dialog').open, true);
  input(h, property(h, 'owner'), 'Arkita colleagues <img src=x>'); submit(h, 'object-properties'); submit(h, 'object-properties');
  assert.equal(h.$('object-properties-dialog').open, false);
  assert.match(h.$('inspector-content').querySelector('.property-table').textContent, /Arkita colleagues <img src=x>/);
  assert.equal(h.$('inspector-content').querySelector('img'), null);
  const metadata = structuredClone(initial); metadata.elements.find(item => item.id === fixture.a.elementId).properties.find(row => row.key === 'owner').value = 'Arkita colleagues <img src=x>';
  assert.deepEqual(deserializeProjectFile(await h.download()), metadata);
  assert.match(h.$('history-state').textContent, /1 действий/);
  command(h, 'undo'); assert.deepEqual(deserializeProjectFile(await h.download()), initial);
  command(h, 'redo'); assert.deepEqual(deserializeProjectFile(await h.download()), metadata);
  selectDrawing(h, fixture.a.occurrenceId); command(h, 'occurrence-size-edit');
  assert.equal(h.$('occurrence-size-dialog').open, true);
  input(h, h.$('occurrence-size-width'), '310.5'); input(h, h.$('occurrence-size-height'), '140.2'); submit(h, 'occurrence-size');
  const resized = structuredClone(metadata);
  Object.assign(resized.views.find(entry => entry.view.id === fixture.viewId).occurrences.find(item => item.id === fixture.a.occurrenceId).bounds, { width: 310.5, height: 140.2 });
  assert.deepEqual(deserializeProjectFile(await h.download()), resized);
  command(h, 'undo'); assert.deepEqual(deserializeProjectFile(await h.download()), metadata);
  command(h, 'redo'); assert.deepEqual(deserializeProjectFile(await h.download()), resized);
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.otherViewId}"]`).click();
  const other = initial.views.find(entry => entry.view.id === fixture.otherViewId).occurrences.find(item => item.concept.id === fixture.a.elementId);
  selectDrawing(h, other.id); assert.match(h.$('inspector-content').querySelector('.property-table').textContent, /Arkita colleagues/);
  command(h, 'occurrence-size-edit'); assert.equal(Number(h.$('occurrence-size-width').value), other.bounds.width);
  h.$('occurrence-size-cancel').click(); assert.deepEqual(deserializeProjectFile(await h.download()), resized);
});

test(`${mode} app: property drafts guard menu/save/unload and cancel on selection, view and direct history transitions`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), bytes = Buffer.from(serializeProjectFile(fixture.state)); await h.load(bytes);
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  const open = () => {
    selectDrawing(h, fixture.a.occurrenceId); command(h, 'object-properties-edit'); input(h, property(h, 'owner'), 'uncommitted');
  };
  open(); const history = h.$('history-state').textContent;
  h.window.dispatchEvent(new h.window.Event('blur')); h.window.dispatchEvent(new h.window.Event('resize'));
  assert.equal(h.$('object-properties-dialog').open, true); assert.equal(property(h, 'owner').value, 'uncommitted'); assert.equal(beforeUnload(h), true);
  for (const action of ['save', 'new', 'undo']) {
    command(h, action); assert.equal(h.$('object-properties-dialog').open, true); assert.equal(h.$('history-state').textContent, history);
  }
  h.$('object-properties-cancel').click(); assert.equal(beforeUnload(h), false); assert.deepEqual(await h.download(), bytes);
  open(); h.document.querySelector(`[data-element-id="${fixture.b.elementId}"]`).click();
  assert.equal(h.$('object-properties-dialog').open, false); submit(h, 'object-properties');
  open(); h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.otherViewId}"]`).click();
  assert.equal(h.$('object-properties-dialog').open, false); submit(h, 'object-properties');
  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click(); open(); submit(h, 'object-properties');
  open(); h.$('undo').click(); assert.equal(h.$('object-properties-dialog').open, false); submit(h, 'object-properties');
  assert.deepEqual(await h.download(), bytes); assert.equal(beforeUnload(h), false);
});

test(`${mode} app: ordinary relationship properties remain editable from the model tree with no views`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), initial = fixture.state; initial.views = [];
  await h.load(serializeProjectFile(initial));
  h.document.querySelector(`[data-relationship-id="${fixture.relation.relationshipId}"]`).click();
  command(h, 'object-properties-edit'); assert.equal(h.$('object-properties-dialog').open, true);
  input(h, property(h, 'payload'), 'Shared contract'); submit(h, 'object-properties');
  const edited = structuredClone(initial); edited.relationships.find(item => item.id === fixture.relation.relationshipId).properties.find(row => row.key === 'payload').value = 'Shared contract';
  assert.deepEqual(deserializeProjectFile(await h.download()), edited);
  command(h, 'undo'); assert.deepEqual(deserializeProjectFile(await h.download()), initial);
});

test(`${mode} app: capture-phase Ctrl+S cannot escape an inline name draft or open a native save picker`, async t => {
  let saves = 0;
  const h = await setup(t, { saveProject: async () => { saves++; return { status: 'cancelled' }; }, saveCurrentProject: async () => { saves++; return { status: 'cancelled' }; } });
  const history = h.$('history-state').textContent;
  h.$('project-name').click(); const field = h.document.querySelector('.inline-editor input'); assert.ok(field);
  input(h, field, 'Uncommitted name');
  for (const shiftKey of [false, true]) for (const keys of [{ key: 's' }, { key: 'ы', code: 'KeyS' }]) {
    const key = new h.window.KeyboardEvent('keydown', { ...keys, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
    field.dispatchEvent(key); assert.equal(key.defaultPrevented, true);
    assert.equal(h.document.querySelector('.inline-editor input'), field); assert.equal(field.value, 'Uncommitted name');
    assert.equal(saves, 0); assert.equal(h.$('file-dialog').open, false); assert.equal(h.$('history-state').textContent, history);
    assert.equal(h.$('file-state').dataset.dirty, 'false'); assert.equal(beforeUnload(h), true);
  }
  field.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(h.document.querySelector('.inline-editor input'), null); assert.equal(beforeUnload(h), false);
  h.document.body.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(saves, 1); assert.equal(h.$('file-state').dataset.dirty, 'false');
});

test(`${mode} app: Russian Ctrl/Meta Undo and Redo restore exact serialized geometry after a canvas move`, async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), initial = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(initial); h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  const drawing = h.$('canvas').querySelector(`[data-id="${fixture.a.occurrenceId}"]`);
  h.pointer(drawing, 'pointerdown', 100, 100); h.pointer(h.$('canvas'), 'pointermove', 150, 130); h.pointer(h.$('canvas'), 'pointerup', 150, 130);
  const changed = await h.download(); assert.notDeepEqual(changed, initial);
  const expected = structuredClone(fixture.state), occurrence = expected.views.find(entry => entry.view.id === fixture.viewId).occurrences.find(item => item.id === fixture.a.occurrenceId);
  occurrence.bounds.x += 50; occurrence.bounds.y += 30; assert.deepEqual(deserializeProjectFile(changed), expected);
  const press = keys => {
    const event = new h.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...keys });
    h.document.body.dispatchEvent(event); return event;
  };
  for (const ignored of [{ isComposing: true }, { keyCode: 229 }, { altKey: true }]) {
    assert.equal(press({ key: 'я', code: 'KeyZ', ctrlKey: true, ...ignored }).defaultPrevented, false);
    assert.deepEqual(await h.download(), changed);
  }
  for (const modifier of ['ctrlKey', 'metaKey']) {
    assert.equal(press({ key: 'я', code: 'KeyZ', [modifier]: true }).defaultPrevented, true); assert.deepEqual(await h.download(), initial);
    assert.equal(press({ key: 'н', code: 'KeyY', [modifier]: true }).defaultPrevented, true); assert.deepEqual(await h.download(), changed);
    press({ key: 'я', code: 'KeyZ', [modifier]: true }); assert.deepEqual(await h.download(), initial);
    assert.equal(press({ key: 'Я', code: 'KeyZ', [modifier]: true, shiftKey: true }).defaultPrevented, true); assert.deepEqual(await h.download(), changed);
  }
  press({ key: 'z', ctrlKey: true }); assert.deepEqual(await h.download(), initial);
  press({ key: 'y', ctrlKey: true }); assert.deepEqual(await h.download(), changed);
});
test(`${mode} app: external-link refusal stays accessible without changing inspector state`, async t => {
  let result = { status: 'error', message: 'Synthetic browser unavailable' };
  const calls = [];
  const h = await setup(t);
  const fixture = richLifecycleFixture();
  fixture.state.elements.find(item => item.id === fixture.a.elementId).properties.push(
    { key: 'fileLink', value: 'file:///example.txt' },
    { key: 'httpsLink', value: 'https://example.test/path' }
  );
  const bytes = Buffer.from(serializeProjectFile(fixture.state));
  await h.load(bytes);
  h.window.schemkaDesktop = {
    openExternalLink: async (url, token) => { calls.push({ url, token }); return result; }
  };
  h.$('preferences-button').click();
  h.$('preferences-display-statusBar').checked = true;
  submit(h, 'preferences');
  assert.equal(h.document.body.dataset.preferenceStatus, 'true');

  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  selectDrawing(h, fixture.a.occurrenceId);
  command(h, 'inspector-button');

  const openLink = async key => {
    const row = [...h.$('inspector-content').querySelectorAll('.property-table tbody tr')]
      .find(item => item.querySelector('th[scope="row"]')?.textContent === key);
    assert.ok(row, `Inspector renders ${key}`);
    const button = [...row.querySelectorAll('button')].find(item => item.textContent === 'Открыть ссылку…');
    assert.ok(button, `Inspector exposes the link action for ${key}`);
    button.click();
    await new Promise(resolve => setImmediate(resolve));
  };
  const feedback = h.$('external-feedback');
  assert.equal(feedback.getAttribute('role'), 'alert');
  assert.equal(feedback.getAttribute('aria-live'), 'assertive');

  await openLink('httpsLink');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://example.test/path');
  assert.match(h.$('status').textContent, /Synthetic browser unavailable/);
  assert.equal(feedback.hidden, true, 'Visible status bar carries the refusal');

  h.$('inspector-close').click();
  h.$('preferences-button').click();
  h.$('preferences-display-statusBar').checked = false;
  submit(h, 'preferences');
  assert.equal(h.document.body.dataset.preferenceStatus, 'false');
  h.$('inspector-button').click();

  const history = h.$('history-state').textContent;
  const dirty = h.$('file-state').dataset.dirty;
  const view = h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`);
  const drawing = h.$('canvas').querySelector(`[data-id="${fixture.a.occurrenceId}"]`);
  const assertEditorState = () => {
    assert.equal(h.$('inspector-panel').open, true);
    assert.equal(h.$('inspector-content').querySelector('.object-name').dataset.renameId, fixture.a.elementId);
    assert.equal(view.getAttribute('aria-pressed'), 'true');
    assert.equal(drawing.getAttribute('aria-pressed'), 'true');
    assert.equal(h.$('history-state').textContent, history);
    assert.equal(h.$('file-state').dataset.dirty, dirty);
  };
  assertEditorState();

  await openLink('fileLink');
  assert.equal(calls.length, 1, 'Unsupported file URLs never cross the desktop boundary');
  assert.equal(feedback.hidden, false, 'A refused link remains visible when the status bar is hidden');
  assert.equal(feedback.dataset.kind, 'error');
  assert.match(feedback.textContent, /HTTP\/HTTPS|Файловые/i);

  await openLink('httpsLink');
  assert.equal(calls.length, 2);
  assert.equal(feedback.hidden, false);
  assert.equal(feedback.dataset.kind, 'error');
  assert.match(feedback.textContent, /Synthetic browser unavailable/);

  result = { status: 'cancelled' };
  await openLink('httpsLink');
  assert.equal(feedback.hidden, true);
  assert.match(h.$('status').textContent, /Открытие ссылки отменено/);

  result = { status: 'opened' };
  await openLink('httpsLink');
  assert.equal(feedback.hidden, true);
  assert.match(h.$('status').textContent, /Ссылка передана системному браузеру/);

  assertEditorState();
  assert.deepEqual(await h.download(), bytes);
});

test(`${mode} app: late direct-inspector error cannot replace a loaded model status`, async t => {
  let resolveLate;
  let calls = 0;
  const h = await setup(t);
  const fixture = richLifecycleFixture();
  fixture.state.elements.find(item => item.id === fixture.a.elementId).properties.push(
    { key: 'httpsLink', value: 'https://example.test/path' }
  );
  await h.load(Buffer.from(serializeProjectFile(fixture.state)));
  h.$('preferences-button').click();
  h.$('preferences-display-statusBar').checked = false;
  submit(h, 'preferences');
  h.window.schemkaDesktop = {
    openExternalLink: () => {
      calls++;
      return new Promise(resolve => { resolveLate = resolve; });
    }
  };

  h.document.querySelector(`[data-view-scope="tree"][data-view-id="${fixture.viewId}"]`).click();
  selectDrawing(h, fixture.a.occurrenceId);
  command(h, 'inspector-button');
  const row = [...h.$('inspector-content').querySelectorAll('.property-table tbody tr')]
    .find(item => item.querySelector('th[scope="row"]')?.textContent === 'httpsLink');
  const link = [...row.querySelectorAll('button')].find(item => item.textContent === 'Открыть ссылку…');
  assert.ok(link, 'The direct inspector action exposes the synthetic HTTPS link');
  assert.equal(h.$('documentation-dialog').open, false, 'The direct action has no documentation-editor request');
  link.click();
  assert.equal(calls, 1);
  assert.equal(typeof resolveLate, 'function');

  h.$('inspector-close').click();
  const replacement = structuredClone(fixture.state);
  replacement.project.name = 'Replacement model after pending link';
  replacement.views.find(item => item.view.id === fixture.viewId).view.name = 'Replacement view';
  const replacementBytes = Buffer.from(serializeProjectFile(replacement));
  await h.load(replacementBytes);

  const status = h.$('status').textContent;
  const history = h.$('history-state').textContent;
  const dirty = h.$('file-state').dataset.dirty;
  const feedback = h.$('external-feedback');
  const alert = { hidden: feedback.hidden, text: feedback.textContent, kind: feedback.dataset.kind };
  assert.equal(h.$('project-name').textContent, replacement.project.name);
  assert.match(status, /Модель открыта\. Все виды и ID сохранены/);
  assert.equal(dirty, 'false');
  assert.equal(alert.hidden, true);

  resolveLate({ status: 'error', message: 'Late error from the previous model' });
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(h.$('project-name').textContent, replacement.project.name);
  assert.equal(h.$('status').textContent, status);
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('file-state').dataset.dirty, dirty);
  assert.deepEqual(
    { hidden: feedback.hidden, text: feedback.textContent, kind: feedback.dataset.kind },
    alert,
    'A stale direct-inspector reply cannot replace or expose the new model feedback'
  );
  assert.deepEqual(await h.download(), replacementBytes);
});


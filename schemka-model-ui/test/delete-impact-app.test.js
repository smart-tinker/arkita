import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { setup } from './app-test-fixture.js';

const run = (store, command) => store.execute(command, store.revision).created;
const openTree = h => { for (const section of h.document.querySelectorAll('[data-catalog-section]')) section.open = true; };
const context = (h, element) => {
  element.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 90, clientY: 220 }));
  return h.$('context-menu');
};

test('model deletion preview lists duplicate-named dependencies separately and cancel preserves the model', async t => {
  const h = await setup(t), store = createStore(createProject('Synthetic deletion preview'));
  const firstView = run(store, { type: 'createView', name: 'Repeated view' }).viewId;
  const secondView = run(store, { type: 'createView', name: 'Repeated view' }).viewId;
  const target = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Repeated name', bounds: { x: 0, y: 0, width: 100, height: 60 } });
  const other = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Repeated name', bounds: { x: 150, y: 0, width: 100, height: 60 } });
  const support = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Support', bounds: { x: 300, y: 0, width: 100, height: 60 } });
  const targetInSecond = run(store, { type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: target.elementId }, bounds: { x: 0, y: 100, width: 100, height: 60 } }).occurrenceId;
  const supportInSecond = run(store, { type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: support.elementId }, bounds: { x: 150, y: 100, width: 100, height: 60 } }).occurrenceId;
  const firstRelation = run(store, { type: 'createRelationshipAndConnection', viewId: firstView, relationshipType: 'Association', source: { kind: 'occurrence', id: target.occurrenceId }, target: { kind: 'occurrence', id: support.occurrenceId }, label: 'Repeated relation' });
  run(store, { type: 'createRelationshipAndConnection', viewId: firstView, relationshipType: 'Association', source: { kind: 'occurrence', id: support.occurrenceId }, target: { kind: 'occurrence', id: target.occurrenceId }, label: 'Repeated relation' });
  run(store, { type: 'addConnection', viewId: secondView, relationshipId: firstRelation.relationshipId, source: { kind: 'occurrence', id: targetInSecond }, target: { kind: 'occurrence', id: supportInSecond } });
  const bytes = serializeProjectFile(store.snapshot);
  await h.load(bytes); openTree(h);

  const element = h.document.querySelector(`.catalog button[data-element-id="${target.elementId}"]`);
  const menu = context(h, element); menu.querySelector('[data-context-action="delete-element"]').click();
  assert.equal(h.$('delete-dialog').open, true);
  const rows = [...h.$('delete-impact').querySelectorAll('li')].map(item => item.textContent);
  assert.equal(rows.filter(text => text.startsWith('Зависимое отношение: «Repeated relation»')).length, 2);
  assert.equal(rows.filter(text => text.startsWith('Затронутое представление: «Repeated view»')).length, 2);
  assert.equal(rows.filter(text => text.startsWith('Изображение: «Repeated name» · «Repeated view»')).length, 2);
  assert.equal(rows.filter(text => text.startsWith('Соединение: «Repeated relation» · «Repeated view»')).length, 3);

  h.$('delete-dialog').querySelector('[data-close]').click();
  assert.equal(Buffer.compare(await h.download(), Buffer.from(bytes)), 0);
  assert.equal(h.$('undo').disabled, true);

  context(h, element).querySelector('[data-context-action="delete-element"]').click();
  h.$('delete-confirm').click();
  const deleted = deserializeProjectFile(await h.download());
  assert.equal(deleted.elements.some(item => item.id === target.elementId), false);
  assert.equal(deleted.elements.some(item => item.id === other.elementId), true);
  h.$('undo').click();
  assert.equal(Buffer.compare(await h.download(), Buffer.from(bytes)), 0);
});

test('delete a saved view from the catalogue previews external references and restores exact bytes with one Undo', async t => {
  const h = await setup(t), store = createStore(createProject('Synthetic view deletion'));
  const source = run(store, { type: 'createView', name: 'Source' }).viewId;
  const observer = run(store, { type: 'createView', name: 'Observer' }).viewId;
  const bounds = { x: 0, y: 0, width: 120, height: 60 };
  const endpoints = [0, 180].map(x => run(store, { type: 'createElementAndOccurrence', viewId: source,
    elementType: 'Role', name: 'Role ' + x, bounds: { ...bounds, x } }).occurrenceId);
  run(store, { type: 'createRelationshipAndConnection', viewId: source, relationshipType: 'Association', label: 'Shared relation',
    source: { kind: 'occurrence', id: endpoints[0] }, target: { kind: 'occurrence', id: endpoints[1] } });
  const copy = run(store, { type: 'duplicateView', viewId: source, name: 'Saved copy' }).viewId;
  const link = run(store, { type: 'createVisualNode', viewId: observer, kind: 'viewReference', targetViewId: copy,
    name: 'Link to copy', bounds }).visualNodeId;
  const note = run(store, { type: 'createVisualNode', viewId: observer, kind: 'note', name: 'Retained note',
    text: 'Keep', bounds: { ...bounds, x: 180 } }).visualNodeId;
  const line = run(store, { type: 'createVisualConnector', viewId: observer, name: 'Dependent line',
    source: { kind: 'visualNode', id: link }, target: { kind: 'visualNode', id: note } }).visualConnectorId;
  const folder = run(store, { type: 'createFolder', name: 'Saved views', members: [{ kind: 'view', id: copy }] }).folderId;
  const bytes = Buffer.from(serializeProjectFile(store.snapshot)), before = deserializeProjectFile(bytes);
  await h.load(bytes);

  const tree = id => h.document.querySelector('.catalog [data-view-scope="tree"][data-view-id="' + id + '"]');
  const tab = id => h.$('view-tabs').querySelector('[data-view-id="' + id + '"]');
  openTree(h);
  tree(source).click();
  const showCopyFolder = () => {
    const details = h.document.querySelector('[data-folder-section="views"][data-folder-id="' + folder + '"]');
    assert.ok(details, 'the saved views folder is available in the catalogue');
    if (!details.open) details.querySelector('summary button').click();
    assert.ok(tree(copy), 'the view is available in the expanded folder');
  };
  showCopyFolder();
  tree(copy).click();
  tab(copy).querySelector('[data-close-tab]').click();
  assert.equal(tab(copy), null);
  assert.ok(tree(copy), 'closing the tab keeps the view in the model');
  assert.equal(h.$('undo').disabled, true);
  tree(source).click();
  const preview = () => {
    openTree(h);
    showCopyFolder();
    context(h, tree(copy)).querySelector('[data-context-action="delete-view"]').click();
    assert.equal(h.$('delete-dialog').open, true);
    assert.equal(h.$('view-title').textContent, 'Source');
    assert.match(h.$('delete-impact').textContent, /Удаляемое представление: «Saved copy»/);
    assert.match(h.$('delete-impact').textContent, /Ссылка «Link to copy» в представлении «Observer»/);
    assert.match(h.$('delete-impact').textContent, /Будет убрано из папки «Saved views»/);
  };

  preview();
  h.$('delete-dialog').querySelector('[data-close]').click();
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await h.download(), bytes);
  preview();
  h.$('delete-confirm').click();
  assert.equal(h.$('delete-dialog').open, false);
  assert.equal(h.$('view-title').textContent, 'Source');
  assert.equal(tree(copy), null);
  assert.match(h.$('history-state').textContent, /1 действий/);
  const after = deserializeProjectFile(await h.download());
  const expected = structuredClone(before);
  expected.views = expected.views.filter(entry => entry.view.id !== copy);
  const affected = expected.views.find(entry => entry.view.id === observer);
  affected.visualNodes = affected.visualNodes.filter(item => item.id !== link);
  affected.visualConnectors = affected.visualConnectors.filter(item => item.id !== line);
  expected.folders.find(item => item.id === folder).members = [];
  assert.deepEqual(after, expected);
  h.$('undo').click();
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await h.download(), bytes);
});

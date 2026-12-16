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


test('relationship-endpoint deletion previews its transitive cascade across views; drawing removal retains semantic records', async t => {
  const h = await setup(t), store = createStore(createProject('Synthetic relationship endpoint deletion'));
  const firstView = run(store, { type: 'createView', name: 'Origin view' }).viewId;
  const secondView = run(store, { type: 'createView', name: 'Mirror view' }).viewId;
  const bounds = (x, y) => ({ x, y, width: 100, height: 60 });
  const target = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Cascade target', bounds: bounds(0, 0) });
  const peer = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Peer', bounds: bounds(180, 0) });
  const dependentEnd = run(store, { type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Dependent end', bounds: bounds(360, 0) });
  const root = run(store, { type: 'createRelationshipAndConnection', viewId: firstView, relationshipType: 'Association',
    source: { kind: 'occurrence', id: target.occurrenceId }, target: { kind: 'occurrence', id: peer.occurrenceId }, label: 'Base relation' });
  const anchorId = run(store, { type: 'insertConnectionAnchor', viewId: firstView, connectionId: root.connectionId, index: 0, point: { x: 120, y: 30 } }).anchorId;
  const dependent = run(store, { type: 'createRelationshipAndConnection', viewId: firstView, relationshipType: 'Association',
    source: { kind: 'occurrence', id: dependentEnd.occurrenceId },
    target: { kind: 'connection', id: root.connectionId, anchorId }, label: 'Dependent relation' });
  assert.deepEqual(store.snapshot.relationships.map(item => item.id), [root.relationshipId, dependent.relationshipId]);
  assert.deepEqual(store.snapshot.relationships.find(item => item.id === dependent.relationshipId).target, { kind: 'relationship', id: root.relationshipId });
  assert.deepEqual(store.snapshot.views.find(item => item.view.id === firstView).connections.find(item => item.id === dependent.connectionId).target,
    { kind: 'connection', id: root.connectionId, anchorId });
  const targetInSecond = run(store, { type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: target.elementId }, bounds: bounds(0, 120) });
  const peerInSecond = run(store, { type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: peer.elementId }, bounds: bounds(180, 120) });
  const mirror = run(store, { type: 'addConnection', viewId: secondView, relationshipId: root.relationshipId,
    source: { kind: 'occurrence', id: targetInSecond.occurrenceId }, target: { kind: 'occurrence', id: peerInSecond.occurrenceId } });
  const bytes = Buffer.from(serializeProjectFile(store.snapshot)), before = deserializeProjectFile(bytes);
  await h.load(bytes); openTree(h);
  const firstViewRow = h.document.querySelector('.catalog [data-view-scope="tree"][data-view-id="' + firstView + '"]');
  assert.ok(firstViewRow); firstViewRow.click();
  const elementRow = () => h.document.querySelector('.catalog button[data-element-id="' + target.elementId + '"]');
  const openModelDelete = () => {
    const row = elementRow(); assert.ok(row);
    context(h, row).querySelector('[data-context-action="delete-element"]').click();
    assert.equal(h.$('delete-dialog').open, true);
  };
  openModelDelete();
  const rows = () => [...h.$('delete-impact').querySelectorAll('li')].map(item => item.textContent);
  const preview = rows();
  assert.ok(preview.includes('Элементов: 1'));
  assert.ok(preview.includes('Отношений: 2'));
  assert.ok(preview.includes('Зависимое отношение: «Base relation»'));
  assert.ok(preview.includes('Зависимое отношение: «Dependent relation»'));
  assert.ok(preview.includes('Затронутое представление: «Origin view»'));
  assert.ok(preview.includes('Затронутое представление: «Mirror view»'));
  assert.ok(preview.includes('Изображение: «Cascade target» · «Origin view»'));
  assert.ok(preview.includes('Изображение: «Cascade target» · «Mirror view»'));
  assert.ok(preview.includes('Соединение: «Base relation» · «Origin view»'));
  assert.ok(preview.includes('Соединение: «Dependent relation» · «Origin view»'));
  assert.ok(preview.includes('Соединение: «Base relation» · «Mirror view»'));
  h.$('delete-dialog').querySelector('[data-close]').click();
  assert.equal(Buffer.compare(await h.download(), bytes), 0);
  assert.equal(h.$('undo').disabled, true);

  openModelDelete(); h.$('delete-confirm').click();
  assert.match(h.$('history-state').textContent, /1 действий/);
  const deleted = deserializeProjectFile(await h.download());
  assert.deepEqual(deleted.relationships, []);
  assert.deepEqual(deleted.elements, before.elements.filter(item => item.id !== target.elementId));
  assert.deepEqual(deleted.views.map(entry => entry.view.id), before.views.map(entry => entry.view.id));
  for (const entry of before.views) {
    const current = deleted.views.find(item => item.view.id === entry.view.id);
    assert.deepEqual(current.occurrences, entry.occurrences.filter(item => !(item.concept.kind === 'element' && item.concept.id === target.elementId)));
    assert.deepEqual(current.connections, []);
  }
  h.$('undo').click();
  assert.equal(Buffer.compare(await h.download(), bytes), 0);

  const targetDrawing = h.document.querySelector('#canvas [data-kind="occurrence"][data-id="' + target.occurrenceId + '"]');
  assert.ok(targetDrawing);
  context(h, targetDrawing).querySelector('[data-context-action="remove-occurrence"]').click();
  assert.equal(h.$('delete-dialog').open, true);
  assert.ok([...h.$('delete-impact').querySelectorAll('li')].some(item => item.textContent === 'Экземпляров: 1'));
  assert.ok([...h.$('delete-impact').querySelectorAll('li')].some(item => item.textContent === 'Соединений: 2'));
  h.$('delete-confirm').click();
  assert.match(h.$('history-state').textContent, /1 действий/);
  const drawingRemoved = deserializeProjectFile(await h.download());
  assert.deepEqual(drawingRemoved.relationships, before.relationships);
  assert.deepEqual(drawingRemoved.elements, before.elements);
  assert.deepEqual(drawingRemoved.views.find(item => item.view.id === firstView).occurrences,
    before.views.find(item => item.view.id === firstView).occurrences.filter(item => item.id !== target.occurrenceId));
  assert.deepEqual(drawingRemoved.views.find(item => item.view.id === firstView).connections, []);
  assert.deepEqual(drawingRemoved.views.find(item => item.view.id === secondView), before.views.find(item => item.view.id === secondView));
  assert.ok(drawingRemoved.views.find(item => item.view.id === secondView).connections.some(item => item.id === mirror.connectionId));
  h.$('undo').click();
  assert.equal(Buffer.compare(await h.download(), bytes), 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';
import { setup } from './app-test-fixture.js';

test('F2 renames only the chosen same-name concept in every view, with cancel and exact Undo', async t => {
  const h = await setup(t), store = createStore(createProject('Synthetic same names'));
  const run = command => store.execute(command, store.revision).created;
  const firstView = run({ type: 'createView', name: 'First' }).viewId;
  const secondView = run({ type: 'createView', name: 'Second' }).viewId;
  const bounds = { x: 20, y: 30, width: 240, height: 110 };
  const first = run({ type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Роль', bounds });
  const namesake = run({ type: 'createElementAndOccurrence', viewId: firstView, elementType: 'Role', name: 'Роль', bounds: { ...bounds, x: 340 } });
  const firstAgain = run({ type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: first.elementId }, bounds });
  const namesakeAgain = run({ type: 'addOccurrence', viewId: secondView, concept: { kind: 'element', id: namesake.elementId }, bounds: { ...bounds, x: 340 } });
  const relation = run({ type: 'createRelationshipAndConnection', viewId: firstView, relationshipType: 'Association', label: 'Связь',
    source: { kind: 'occurrence', id: first.occurrenceId }, target: { kind: 'occurrence', id: namesake.occurrenceId } });
  run({ type: 'addConnection', viewId: secondView, relationshipId: relation.relationshipId,
    source: { kind: 'occurrence', id: firstAgain.occurrenceId }, target: { kind: 'occurrence', id: namesakeAgain.occurrenceId } });

  assert.notEqual(first.elementId, namesake.elementId);
  await h.load(serializeProjectFile(store.snapshot));
  const bytes = await h.download(), initial = deserializeProjectFile(bytes);
  const key = (target, value) => {
    const event = new h.window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true });
    target.dispatchEvent(event); return event;
  };
  const open = viewId => {
    const row = h.document.querySelector('[data-view-scope="tree"][data-view-id="' + viewId + '"]');
    assert.ok(row); row.click();
    assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, viewId);
  };
  const figure = occurrenceId => h.$('canvas').querySelector('[data-kind="occurrence"][data-id="' + occurrenceId + '"]');
  const history = () => [h.$('history-state').textContent, h.$('undo').disabled, h.$('redo').disabled];
  const label = (occurrenceId, conceptId, name) => {
    const node = figure(occurrenceId); assert.ok(node);
    assert.equal(node.dataset.renameId, conceptId);
    assert.ok(node.querySelector('title').textContent.startsWith(name + ' ·'));
    assert.ok(node.getAttribute('aria-label').includes(name));
    assert.equal([...node.querySelectorAll('.node-title')].map(item => item.textContent).join(' ').trim(), name);
  };
  const edit = () => {
    open(firstView);
    const node = figure(first.occurrenceId); assert.ok(node);
    node.focus(); key(node, 'Enter');
    assert.equal(key(figure(first.occurrenceId), 'F2').defaultPrevented, true);
    const input = h.document.querySelector('.inline-editor input'); assert.ok(input);
    assert.equal(input.value, 'Роль'); return input;
  };
  const labels = name => {
    for (const [viewId, a, b] of [[firstView, first.occurrenceId, namesake.occurrenceId],
      [secondView, firstAgain.occurrenceId, namesakeAgain.occurrenceId]]) {
      open(viewId); label(a, first.elementId, name); label(b, namesake.elementId, 'Роль');
      const connections = [...h.$('canvas').querySelectorAll('[data-kind="connection"]')];
      assert.equal(connections.length, 1); assert.equal(connections[0].dataset.renameId, relation.relationshipId);
    }
  };

  const beforeHistory = history(), draft = edit();
  draft.value = 'Отменённая роль'; key(draft, 'Escape');
  assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.deepEqual(history(), beforeHistory);
  assert.deepEqual(await h.download(), bytes, 'Cancel does not change saved bytes');

  const input = edit(); input.value = 'Новая роль α'; key(input, 'Enter');
  assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.match(h.$('history-state').textContent, /1 действий/);
  labels('Новая роль α');
  const expected = structuredClone(initial);
  expected.elements.find(item => item.id === first.elementId).name = 'Новая роль α';
  assert.deepEqual(deserializeProjectFile(await h.download()), expected, 'all IDs, references and other records stay unchanged');
  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes, 'one Undo restores the exact original file');
  labels('Роль');

  const empty = edit(); empty.value = ''; key(empty, 'Enter');
  assert.equal(h.document.querySelector('.inline-editor'), null);
  const blank = structuredClone(initial); blank.elements.find(item => item.id === first.elementId).name = '';
  assert.deepEqual(deserializeProjectFile(await h.download()), blank, 'empty name is stored only on the chosen ID');
  assert.ok(figure(first.occurrenceId).querySelector('title').textContent.startsWith('(без названия) ·'));
  h.$('undo').click(); assert.deepEqual(await h.download(), bytes);
});

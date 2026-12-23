import test from 'node:test';
import assert from 'node:assert/strict';
import { production, setup, richLifecycleFixture } from './app-test-fixture.js';
import { createStore, importFiles, metadataRecord } from '../../schemka-model-core/src/index.js';
import { metadataFixture, metadataV3Fixture } from '../../schemka-model-core/fixtures/metadata-compatibility.js';
import { profileId } from '../../schemka-model-core/fixtures/customization-project.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/index.js';

const event = (h, id, type) => h.$(id).dispatchEvent(new h.window.Event(type, { bubbles: true, cancelable: true }));
function openOwner(h, owner, field) {
  if (owner.kind === 'relationship') {
    h.document.querySelector(`[data-relationship-id="${owner.id}"]`).click();
    (field === 'documentation' ? h.document.querySelector('[data-inspector-action="documentation"]') : h.$('object-properties-edit')).click();
  } else {
    h.$(owner.kind === 'project' ? 'project-metadata' : 'view-metadata').click();
    assert.equal(h.$('metadata-dialog').open, true); h.$(`metadata-${field}`).click();
    assert.equal(h.$('metadata-dialog').open, false);
  }
}

function contextAction(h, target, action) {
  const element = typeof target === 'string' ? h.document.querySelector(target) : target;
  assert.ok(element);
  element.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 100, clientY: 300 }));
  const command = h.$('context-menu').querySelector(`[data-context-action="${action}"]`);
  assert.ok(command, `Expected context action: ${action}`); command.click(); return command;
}
function key(h, target, value) {
  const event = new h.window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true });
  target.dispatchEvent(event); return event;
}

async function menuCommand(h, command) {
  const item = h.document.querySelector(`.app-menu [data-command="${command}"]`);
  assert.ok(item, `Visible menu command: ${command}`);
  const menu = item.closest('.app-menu');
  if (!menu.open) menu.querySelector('summary').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(menu.open, true, `Visible menu opened: ${command}`);
  assert.equal(item.disabled, false, `Visible menu command enabled: ${command}`);
  item.click();
}

test(`${production ? 'production' : 'source'} metadata app: project, view and shared relationship documents/properties edit their exact owners and undo once`, async t => {
  const h = await setup(t), state = importFiles(metadataV3Fixture().files), initial = serializeProjectFile(state);
  await h.load(initial);
  const selectedViewId = h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId;
  for (const owner of [{ kind: 'project', id: state.project.id }, { kind: 'view', id: selectedViewId }, { kind: 'relationship', id: state.relationships[0].id }]) {
    await h.load(initial); const expected = structuredClone(state);
    openOwner(h, owner, 'documentation'); assert.equal(h.$('documentation-dialog').open, true);
    const documentation = ` ${owner.kind}\n<script>inert()</script> 日本語 🧭 `;
    h.$('documentation-value').value = documentation; event(h, 'documentation-value', 'input'); event(h, 'documentation-form', 'submit'); event(h, 'documentation-form', 'submit');
    metadataRecord(expected, owner).documentation = documentation;
    assert.equal(h.$('documentation-dialog').open, false); assert.equal(h.$('file-state').dataset.dirty, 'true');
    const documented = await h.download(); assert.deepEqual(deserializeProjectFile(documented), expected);
    assert.match(h.$('history-state').textContent, /1 действий/);
    h.$('undo').click(); assert.deepEqual(await h.download(), Buffer.from(initial));
    h.$('redo').click(); assert.deepEqual(await h.download(), documented);
    openOwner(h, owner, 'properties'); assert.equal(h.$('object-properties-dialog').open, true);
    h.$('object-property-add').click();
    const rows = h.document.querySelectorAll('#object-properties-fields .property-row'), row = rows[rows.length - 1];
    row.querySelector('[name=name]').value = 'Owner 🧭'; row.querySelector('[name=value]').value = '<img src=x> exact';
    event(h, 'object-properties-form', 'submit'); event(h, 'object-properties-form', 'submit');
    metadataRecord(expected, owner).properties.push({ key: 'Owner 🧭', value: '<img src=x> exact' });
    const changed = await h.download(); assert.deepEqual(deserializeProjectFile(changed), expected);
    assert.equal(h.document.querySelector('#metadata-content img,#metadata-content script,#object-properties-dialog img'), null);
    h.$('undo').click(); assert.deepEqual(await h.download(), documented); h.$('redo').click(); assert.deepEqual(await h.download(), changed);
    await h.load(changed); assert.equal(h.$('undo').disabled, true); assert.deepEqual(await h.download(), changed);
  }
});

test(`${production ? 'production' : 'source'} metadata app: both legacy formats require a separate current copy without changing source bytes`, async t => {
  for (const original of [metadataFixture(), metadataV3Fixture()]) {
    const h = await setup(t); await h.load(original.bytes);
    assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.match(h.$('file-state').textContent, /Формат модели обновлён/);
    h.$('file-button').click(); assert.match(h.$('file-dialog-state').textContent, /Исходная модель сохранена без изменений/); h.$('file-dialog').close();
    const owner = { kind: 'project', id: importFiles(original.files).project.id };
    openOwner(h, owner, 'documentation'); h.$('documentation-value').value = 'temporary'; event(h, 'documentation-value', 'input'); event(h, 'documentation-form', 'submit');
    h.$('undo').click(); assert.equal(h.$('file-state').dataset.dirty, 'true');
    const converted = Buffer.from(serializeProjectFile(importFiles(original.files)));
    assert.deepEqual(await h.download(), converted); assert.equal(h.$('file-state').dataset.dirty, 'false');
    await h.load(converted); assert.equal(h.$('file-state').dataset.dirty, 'false');
    const sourceVersion = JSON.parse(original.files.find(file => file.path === 'schemka.json').content).formatVersion;
    assert.deepEqual(original, sourceVersion === 2 ? metadataFixture() : metadataV3Fixture());
  }
});

test(`${production ? 'production' : 'source'} metadata app: model search selects model metadata and opens context properties without selecting a drawing`, async t => {
  const h = await setup(t), state = importFiles(metadataV3Fixture().files); state.project.documentation = 'Unique model needle';
  await h.load(serializeProjectFile(state));
  h.$('model-search').value = 'unique model needle'; event(h, 'model-search', 'input');
  const results = h.document.querySelectorAll('#model-search-results button'); assert.equal(results.length, 1);
  assert.equal(results[0].dataset.searchKind, 'project'); results[0].click();
  assert.equal(h.document.querySelector('dialog[open]'), null); assert.equal(h.$('canvas').querySelectorAll('.selected[data-kind]').length, 0);
  const current = h.$('model-search-results').querySelector(`[data-search-kind="project"][data-search-id="${state.project.id}"]`); current.focus();
  current.dispatchEvent(new h.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 100, clientY: 300 }));
  const properties = h.$('context-menu').querySelector('[data-context-action="properties"]'); assert.ok(properties); assert.equal(properties.getAttribute('role'), 'menuitem'); properties.click();
  assert.equal(h.$('metadata-dialog').open, true); assert.ok(h.$('metadata-content').textContent.includes(state.project.documentation));
  h.$('metadata-close').click(); assert.equal(h.$('file-state').dataset.dirty, 'false'); assert.equal(h.$('undo').disabled, true);
});

test(`${production ? 'production' : 'source'} metadata app: closing a menu panel returns focus to its visible menu and opening an editor retains editor focus`, async t => {
  const h = await setup(t);
  const menu = h.document.querySelector('[data-command="project-metadata"]').closest('details').querySelector('summary');
  h.$('project-metadata').click(); h.$('metadata-close').click(); assert.equal(h.document.activeElement, menu);
  h.$('project-metadata').click(); h.$('metadata-documentation').click();
  h.$('metadata-dialog').dispatchEvent(new h.window.Event('close'));
  assert.equal(h.document.activeElement, h.$('documentation-value')); assert.equal(h.$('documentation-dialog').open, true);
});

test('metadata app: a file-link refusal stays in the open properties dialog without changing the model', async t => {
  const h = await setup(t), fixture = richLifecycleFixture(), owner = { kind: 'project', id: fixture.state.project.id };
  metadataRecord(fixture.state, owner).properties.push(
    { key: 'fileLink', value: 'file:///example.txt' },
    { key: 'httpsLink', value: 'https://example.test/path' }
  );
  const before = Buffer.from(serializeProjectFile(fixture.state)), calls = [];
  await h.load(before);
  h.window.schemkaDesktop = { openExternalLink: async url => { calls.push(url); return { status: 'cancelled' }; } };
  h.document.querySelector('[data-view-scope="tree"][data-view-id="' + fixture.viewId + '"]').click();
  const drawing = h.$('canvas').querySelector('[data-id="' + fixture.a.occurrenceId + '"]');
  drawing.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  assert.equal(drawing.getAttribute('aria-pressed'), 'true');
  const viewId = h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId;
  const history = h.$('history-state').textContent, dirty = h.$('file-state').dataset.dirty;
  h.$('project-metadata').click();
  const dialog = h.$('metadata-dialog');
  assert.equal(dialog.open, true);
  const row = key => [...h.$('metadata-content').querySelectorAll('.property-table tbody tr')]
    .find(item => item.querySelector('th[scope="row"]')?.textContent === key);
  const fileRow = row('fileLink');
  assert.ok(fileRow);
  assert.ok(fileRow.querySelector('td').textContent.includes('file:///example.txt'));
  const fileAction = fileRow.querySelector('button');
  assert.ok(fileAction);
  fileAction.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 0, 'A file link is rejected before the desktop boundary');
  const feedback = fileRow.querySelector('.inline-note');
  assert.ok(feedback, 'The open properties dialog explains the refusal locally');
  assert.equal(feedback.hidden, false);
  assert.equal(feedback.getAttribute('role'), 'alert');
  assert.match(feedback.textContent, /HTTP\/HTTPS|Файловые/i);
  assert.equal(dialog.contains(feedback), true);

  row('httpsLink').querySelector('button').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['https://example.test/path'], 'Only the explicit HTTP(S) action reaches the existing host confirmation path');
  assert.equal(dialog.open, true);
  assert.equal(feedback.hidden, false);
  assert.equal(h.document.querySelector('#view-tabs [aria-selected="true"]').dataset.viewId, viewId);
  assert.equal(h.$('canvas').querySelector('[data-id="' + fixture.a.occurrenceId + '"]').getAttribute('aria-pressed'), 'true');
  assert.equal(h.$('history-state').textContent, history);
  assert.equal(h.$('file-state').dataset.dirty, dirty);
  h.$('metadata-close').click();
  assert.deepEqual(await h.download(), before);
  assert.deepEqual(calls, ['https://example.test/path']);
});


test(`${production ? 'production' : 'source'} relationship metadata follows shared IDs and exposes an undrawn owner through the catalogue`, async t => {
  const fixture = richLifecycleFixture(), state = structuredClone(fixture.state);
  const shared = state.relationships.find(item => item.label === 'Shared flow');
  const undrawn = state.relationships.find(item => item.label === 'Unshown relationship');
  state.customizationProfiles = [{
    id: profileId, name: 'Synthetic relationship specialization', purpose: 'specialization',
    targets: [{ kind: 'relationship', type: 'Flow' }, { kind: 'relationship', type: 'Association' }], attributes: {},
  }];
  shared.profileApplications = [{ profileId, values: {} }];
  const before = Buffer.from(serializeProjectFile(state)), h = await setup(t); await h.load(before);
  const activate = id => {
    h.document.querySelector(`.catalog [data-view-scope="tree"][data-view-id="${id}"]`).click();
    assert.equal(h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId, id);
  };
  const sharedDrawings = state.views.filter(entry => entry.connections.some(item => item.relationshipId === shared.id));
  assert.deepEqual(sharedDrawings.map(entry => entry.view.id).sort(), [fixture.viewId, fixture.otherViewId].sort());
  assert.equal(state.views.some(entry => entry.connections.some(item => item.relationshipId === undrawn.id)), false);

  activate(fixture.viewId);
  let drawing = h.$('canvas').querySelector(`[data-kind="connection"][data-rename-id="${shared.id}"]`);
  assert.ok(drawing); drawing.focus(); key(h, drawing, 'F2');
  const rename = h.document.querySelector('.inline-editor input'); assert.ok(rename); rename.value = 'Renamed shared flow';
  rename.dispatchEvent(new h.window.Event('input', { bubbles: true })); key(h, rename, 'Enter');
  for (const entry of sharedDrawings) {
    activate(entry.view.id);
    drawing = h.$('canvas').querySelector(`[data-kind="connection"][data-rename-id="${shared.id}"]`);
    assert.ok(drawing); assert.match(drawing.querySelector('.relationship-label').textContent, /Renamed shared flow/);
  }
  const renamed = deserializeProjectFile(await h.download());
  assert.equal(renamed.relationships.find(item => item.id === shared.id).label, 'Renamed shared flow');
  assert.deepEqual(renamed.views.flatMap(entry => entry.connections.filter(item => item.relationshipId === shared.id).map(item => item.relationshipId)),
    [shared.id, shared.id]);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);

  activate(fixture.viewId);
  drawing = h.$('canvas').querySelector(`[data-kind="connection"][data-rename-id="${shared.id}"]`); h.pointer(drawing, 'pointerdown', 400, 200); h.pointer(h.$('canvas'), 'pointerup', 400, 200);
  await menuCommand(h, 'inspector-button');
  const sharedDocumentation = h.$('inspector-content').querySelector('[data-inspector-action="documentation"]');
  assert.ok(sharedDocumentation); sharedDocumentation.click();
  assert.ok(h.$('documentation-reference').textContent.includes(shared.id));
  const sharedText = 'Shared relationship purpose\nretained on both drawings';
  h.$('documentation-value').value = sharedText;
  h.$('documentation-value').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('documentation-apply').click();
  if (h.$('inspector-panel').open) h.$('inspector-close').click();
  activate(fixture.otherViewId);
  drawing = h.$('canvas').querySelector(`[data-kind="connection"][data-rename-id="${shared.id}"]`);
  assert.ok(drawing); h.pointer(drawing, 'pointerdown', 400, 200); h.pointer(h.$('canvas'), 'pointerup', 400, 200); await menuCommand(h, 'inspector-button');
  const sharedInOtherView = h.$('inspector-content').querySelector('[data-inspector-action="documentation"]');
  assert.ok(sharedInOtherView); sharedInOtherView.click();
  assert.ok(h.$('documentation-reference').textContent.includes(shared.id));
  assert.equal(h.$('documentation-value').value, sharedText);
  h.$('documentation-dialog').querySelector('[data-close]').click();
  if (h.$('inspector-panel').open) h.$('inspector-close').click();
  const documented = deserializeProjectFile(await h.download());
  assert.equal(documented.relationships.find(item => item.id === shared.id).documentation, sharedText);
  assert.deepEqual(documented.views.filter(entry => entry.connections.some(item => item.relationshipId === shared.id)).map(entry => entry.view.id).sort(),
    [fixture.viewId, fixture.otherViewId].sort());
  assert.match(h.$('history-state').textContent, /1 действий/);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);

  const undrawnRow = `.catalog button[data-relationship-id="${undrawn.id}"]`;
  contextAction(h, undrawnRow, 'properties');
  assert.equal(h.$('inspector-panel').open, true); assert.ok(h.$('inspector-content').textContent.includes(undrawn.id));
  const undrawnDocumentation = h.$('inspector-content').querySelector('[data-inspector-action="documentation"]');
  assert.ok(undrawnDocumentation); undrawnDocumentation.click();
  assert.ok(h.$('documentation-reference').textContent.includes(undrawn.id));
  const undrawnText = 'Documentation on a relationship without any drawing';
  h.$('documentation-value').value = undrawnText;
  h.$('documentation-value').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('documentation-apply').click();
  if (h.$('inspector-panel').open) h.$('inspector-close').click();
  const hiddenSaved = deserializeProjectFile(await h.download());
  assert.equal(hiddenSaved.relationships.find(item => item.id === undrawn.id).documentation, undrawnText);
  assert.equal(hiddenSaved.views.some(entry => entry.connections.some(item => item.relationshipId === undrawn.id)), false);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);

  contextAction(h, `.catalog button[data-relationship-id="${shared.id}"]`, 'change-concept-type');
  const type = h.$('catalog-new-type'); type.value = 'Access';
  type.dispatchEvent(new h.window.Event('change'));
  assert.equal(h.$('catalog-folder-apply').disabled, true);
  assert.match(h.$('catalog-type-impact').textContent, /Нельзя применить эти типы/);
  h.$('catalog-folder-dialog').querySelector('button[type="button"]').click();
  assert.equal(h.$('catalog-folder-dialog').open, false);
  assert.deepEqual(await h.download(), before);
  assert.equal(h.$('undo').disabled, true); assert.equal(h.$('file-state').dataset.dirty, 'false');

  contextAction(h, `.catalog button[data-relationship-id="${shared.id}"]`, 'change-concept-type');
  const compatible = h.$('catalog-new-type'); compatible.value = 'Association';
  compatible.dispatchEvent(new h.window.Event('change'));
  assert.equal(h.$('catalog-folder-apply').disabled, false);
  h.$('catalog-folder-apply').click(); assert.equal(h.$('catalog-folder-dialog').open, false);
  const changed = deserializeProjectFile(await h.download()), changedRelationship = changed.relationships.find(item => item.id === shared.id);
  assert.equal(changedRelationship.type, 'Association'); assert.equal(changedRelationship.id, shared.id);
  assert.equal(changedRelationship.label, shared.label); assert.equal(changedRelationship.documentation, shared.documentation);
  assert.deepEqual(changedRelationship.profileApplications, [{ profileId, values: {} }]);
  assert.deepEqual(changed.views.flatMap(entry => entry.connections.filter(item => item.relationshipId === shared.id).map(item => item.relationshipId)),
    [shared.id, shared.id]);
  assert.match(h.$('history-state').textContent, /1 действий/);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);
});

test(`${production ? 'production' : 'source'} view metadata binds tree and tab entry points to one ID and keeps drafts on that owner`, async t => {
  const fixture = richLifecycleFixture(), store = createStore(fixture.state);
  const viewReferenceId = store.execute({
    type: 'createVisualNode', viewId: fixture.otherViewId, kind: 'viewReference', name: 'Target view link',
    targetViewId: fixture.viewId, bounds: { x: 680, y: 80, width: 190, height: 90 },
  }, store.revision).created.visualNodeId;
  const state = store.snapshot, before = Buffer.from(serializeProjectFile(state)), h = await setup(t); await h.load(before);
  const tree = id => h.document.querySelector(`.catalog [data-view-scope="tree"][data-view-id="${id}"]`);
  const tab = id => h.document.querySelector(`#view-tabs [data-view-id="${id}"]`);
  const active = () => h.$('view-tabs').querySelector('[aria-selected="true"]').dataset.viewId;
  const openViewProperties = () => {
    assert.equal(h.$('metadata-dialog').open, true);
    assert.equal(h.$('metadata-content').querySelector('.object-id').textContent, fixture.viewId);
  };

  contextAction(h, tree(fixture.viewId), 'properties'); openViewProperties(); h.$('metadata-close').click();
  tree(fixture.viewId).click(); assert.equal(active(), fixture.viewId);
  tree(fixture.otherViewId).click(); assert.notEqual(active(), fixture.viewId);
  const targetTab = tab(fixture.viewId); assert.ok(targetTab); targetTab.click(); assert.equal(active(), fixture.viewId);
  await menuCommand(h, 'view-metadata'); openViewProperties(); h.$('metadata-close').click();

  tab(fixture.viewId).focus(); key(h, tab(fixture.viewId), 'F2');
  const rename = h.document.querySelector('.inline-editor input'); assert.ok(rename);
  rename.value = 'Renamed target view'; rename.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  key(h, rename, 'Enter');
  assert.match(tab(fixture.viewId).textContent, /Renamed target view/);
  assert.match(tree(fixture.viewId).textContent, /Renamed target view/);

  tree(fixture.otherViewId).click(); assert.equal(active(), fixture.otherViewId);
  const reference = h.$('canvas').querySelector(`[data-kind="visualNode"][data-id="${viewReferenceId}"]`);
  assert.ok(reference); assert.match(reference.textContent, /Target view link/); assert.doesNotMatch(reference.textContent, /Renamed target view/);
  key(h, reference, 'Enter'); assert.equal(active(), fixture.viewId);

  const afterRename = Buffer.from(await h.download()), history = h.$('history-state').textContent;
  const occurrence = h.$('canvas').querySelector(`[data-kind="occurrence"][data-id="${fixture.a.occurrenceId}"]`);
  assert.ok(occurrence);
  h.pointer(occurrence, 'pointerdown', 400, 200); h.pointer(h.$('canvas'), 'pointerup', 400, 200);
  assert.equal(occurrence.getAttribute('aria-pressed'), 'true');
  await menuCommand(h, 'view-metadata'); openViewProperties(); h.$('metadata-documentation').click();
  const draft = 'View-only draft must not move to the selected element';
  h.$('documentation-value').value = draft;
  h.$('documentation-value').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('documentation-dialog').querySelector('[data-close]').click();
  assert.deepEqual(await h.download(), afterRename);
  assert.equal(h.$('history-state').textContent, history); assert.equal(h.$('file-state').dataset.dirty, 'false');

  await menuCommand(h, 'inspector-button');
  const elementDocumentation = h.$('inspector-content').querySelector('[data-inspector-action="documentation"]');
  assert.ok(elementDocumentation); elementDocumentation.click();
  assert.ok(h.$('documentation-reference').textContent.includes(fixture.a.elementId));
  const originalElementDocumentation = state.elements.find(item => item.id === fixture.a.elementId).documentation;
  assert.equal(h.$('documentation-value').value, originalElementDocumentation);
  h.$('documentation-dialog').querySelector('[data-close]').click();
  if (h.$('inspector-panel').open) h.$('inspector-close').click();
  assert.deepEqual(await h.download(), afterRename);

  contextAction(h, tree(fixture.viewId), 'properties'); openViewProperties(); h.$('metadata-documentation').click();
  const savedText = 'Saved only on the view, not its selected element';
  h.$('documentation-value').value = savedText;
  h.$('documentation-value').dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const apply = h.$('documentation-apply'); assert.equal(apply.textContent.trim(), 'Применить'); apply.click();
  const savedBytes = Buffer.from(await h.download()), saved = deserializeProjectFile(savedBytes);
  assert.equal(saved.views.find(entry => entry.view.id === fixture.viewId).view.documentation, savedText);
  assert.equal(saved.views.find(entry => entry.view.id === fixture.viewId).view.name, 'Renamed target view');
  assert.equal(saved.elements.find(item => item.id === fixture.a.elementId).documentation, originalElementDocumentation);
  assert.equal(saved.views.find(entry => entry.view.id === fixture.viewId).view.id, fixture.viewId);
  assert.match(h.$('history-state').textContent, /2 действий/);
  h.$('undo').click(); assert.deepEqual(await h.download(), afterRename);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);
});

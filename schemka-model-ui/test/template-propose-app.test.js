import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, richLifecycleFixture, production } from './app-test-fixture.js';
import { createStore } from '../../schemka-model-core/src/index.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/project-file.js';
import { createTemplate, createTemplateLibrary } from '../../schemka-model-io/src/templates.js';

const nextTask = window => new Promise(resolve => window.setTimeout(resolve, 0));

function loadStyle(h) {
  const style = h.document.createElement('style'); style.textContent = readFileSync(new URL('../style.css', import.meta.url), 'utf8'); h.document.head.append(style);
}

function allIds(state) {
  return [state.project.id, ...state.elements.map(item => item.id), ...state.junctions.map(item => item.id), ...state.relationships.map(item => item.id)]
    .concat(state.assets.map(item => item.id), state.views.flatMap(entry => [entry.view, ...entry.occurrences, ...entry.connections, ...entry.visualNodes, ...entry.visualConnectors].map(item => item.id)))
    .concat(state.views.flatMap(entry => entry.connections.flatMap(line => line.routePoints.filter(point => point.kind === 'anchor').map(point => point.id))))
    .filter(id => typeof id === 'string');
}

test(`${production ? 'production' : 'source'} foreign template preview uses its own relationships`, async t => {
  const h = await setup(t);
  loadStyle(h);
  const baselineBytes = await h.download();
  const baselineState = deserializeProjectFile(baselineBytes);
  const history = { summary: h.$('history-state').textContent, undo: h.$('undo').disabled, redo: h.$('redo').disabled };
  const dirty = h.$('file-state').dataset.dirty;
  const fixture = richLifecycleFixture();
  const relationship = fixture.state.relationships.find(item => item.id === fixture.relation.relationshipId);
  const view = fixture.state.views.find(entry => entry.connections.some(item => item.relationshipId === relationship.id));
  assert.ok(relationship && view);
  relationship.label = 'Foreign template link';
  assert.equal(baselineState.relationships.some(item => item.id === relationship.id), false, 'The preview relationship belongs only to the foreign template');
  const name = 'QA foreign relationship template';
  const template = createTemplate(fixture.state, { name, kind: 'model', keyViewId: view.view.id });
  createTemplateLibrary(h.window.localStorage).put(template);

  h.$('templates-button').click();
  const option = [...h.$('template-choice').options].find(item => item.textContent.includes(name));
  assert.ok(option, 'the foreign model template is available for preview');
  h.change('template-choice', option.value);
  const image = h.$('template-preview');
  assert.equal(image.hidden, false);
  const feedback = h.$('templates-feedback').textContent;
  assert.equal(feedback, '', 'foreign template preview must not report a rendering error');
  const source = image.getAttribute('src');
  assert.ok(source?.startsWith('data:image/svg+xml;charset=utf-8,'), `preview src=${source}; feedback=${feedback}`);
  const preview = new h.window.DOMParser().parseFromString(decodeURIComponent(source.slice(source.indexOf(',') + 1)), 'image/svg+xml');
  assert.equal(preview.querySelector('parsererror'), null);
  const previewText = preview.documentElement.textContent;
  assert.ok(previewText.includes(relationship.label), `exported preview contains foreign relationship label: ${previewText}`);

  h.$('templates-close').click();
  assert.equal(h.$('file-state').dataset.dirty, dirty);
  assert.deepEqual({ summary: h.$('history-state').textContent, undo: h.$('undo').disabled, redo: h.$('redo').disabled }, history);
  assert.deepEqual(await h.download(), baselineBytes);
  assert.equal(h.$('file-state').dataset.dirty, dirty);
  assert.deepEqual({ summary: h.$('history-state').textContent, undo: h.$('undo').disabled, redo: h.$('redo').disabled }, history);
});



test(`${production ? 'production' : 'source'} full-model template proposals survive deferred gallery teardown`, async t => {
  const h = await setup(t);
  const close = h.window.HTMLDialogElement.prototype.close;
  h.window.HTMLDialogElement.prototype.close = function () {
    if (this.id !== 'model-gallery-dialog') return close.call(this);
    this.removeAttribute('open');
    h.window.setTimeout(() => this.dispatchEvent(new h.window.Event('close')), 0);
  };

  const store = createStore(richLifecycleFixture().state);
  const { assetId } = store.execute({ type: 'createAsset', name: 'QA image', mediaType: 'image/svg+xml',
    data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>').toString('base64') }, store.revision).created;
  const viewId = store.snapshot.views[0].view.id;
  store.execute({ type: 'createVisualNode', viewId, kind: 'image', name: 'QA resource', assetId,
    bounds: { x: 430, y: 220, width: 48, height: 48 } }, store.revision);
  await h.load(serializeProjectFile(store.snapshot), 'QA template source.arkita');
  const source = deserializeProjectFile(await h.download());
  assert.ok(source.relationships.length > 0);
  assert.ok(source.views.length > 1);

  h.$('model-gallery-button').click();
  h.$('model-gallery-dialog').querySelector('button:last-of-type').click();
  h.$('templates-button').click();
  h.$('template-name').value = 'QA reusable full model';
  h.$('template-save-current').click();

  const instances = [];
  let firstInstanceStore, firstInstanceBytes;
  for (let index = 0; index < 2; index++) {
    if (index > 0) h.$('templates-button').click();
    const entry = [...h.$('template-choice').options].find(option => option.textContent.includes('QA reusable full model'));
    assert.ok(entry, 'the full model template remains in the local library');
    h.$('template-choice').value = entry.value;
    h.$('template-choice').dispatchEvent(new h.window.Event('change', { bubbles: true }));
    h.$('template-new').click();
    await nextTask(h.window);
    assert.equal(h.$('file-dialog').open, true);
    assert.equal(h.$('replace-project').hidden, false);
    h.$('load-project').click();
    for (let attempt = 0; attempt < 40 && h.$('file-dialog').open && !h.$('file-feedback').textContent.includes('Файл не открыт'); attempt++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(h.$('file-dialog').open, false, h.$('file-feedback').textContent);
    assert.equal(h.$('file-state').dataset.dirty, 'true');

    const instance = deserializeProjectFile(await h.download());
    assert.notEqual(instance.project.id, source.project.id);
    assert.equal(instance.elements.length, source.elements.length);
    assert.equal(instance.relationships.length, source.relationships.length);
    assert.equal(instance.views.length, source.views.length);
    assert.equal(instance.assets.length, source.assets.length);
    const image = instance.views.flatMap(view => view.visualNodes).find(item => item.kind === 'image');
    assert.ok(image && instance.assets.some(item => item.id === image.assetId));
    const relationshipIds = new Set(instance.relationships.map(item => item.id));
    assert.ok(instance.views.flatMap(view => view.connections).every(item => relationshipIds.has(item.relationshipId)));
    assert.deepEqual(instance.assets.map(({ id, ...item }) => item), source.assets.map(({ id, ...item }) => item));
    if (index === 0) {
      firstInstanceStore = createStore(instance);
      firstInstanceBytes = Buffer.from(serializeProjectFile(firstInstanceStore.snapshot));
    }
    instances.push(instance);
    if (index === 1) assert.deepEqual(Buffer.from(serializeProjectFile(firstInstanceStore.snapshot)), firstInstanceBytes);
  }

  const sourceIds = new Set(allIds(source));
  const firstIds = new Set(allIds(instances[0]));
  const repeated = allIds(instances[0]).filter(id => sourceIds.has(id));
  assert.deepEqual(repeated, [], `the first template instance remaps model, drawing and resource IDs: ${repeated.join(', ')}`);
  const shared = allIds(instances[1]).filter(id => sourceIds.has(id) || firstIds.has(id));
  assert.deepEqual(shared, [], `the second template instance has IDs disjoint from source and first instance: ${shared.join(', ')}`);

  const libraryBefore = h.window.localStorage.getItem('arkita.templates.v1');
  const templateBefore = createTemplateLibrary(h.window.localStorage).list().templates.find(item => item.metadata.name === 'QA reusable full model');
  assert.ok(templateBefore);
  const templateBytes = Buffer.from(serializeProjectFile(templateBefore.snapshot));
  const secondBeforeBytes = Buffer.from(await h.download());
  const secondBefore = deserializeProjectFile(secondBeforeBytes);
  const editedName = 'Edited second template instance';
  h.$('project-name').click();
  const input = h.document.querySelector('.inline-editor input'); assert.ok(input);
  input.value = editedName; input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  const apply = h.document.querySelector('.inline-editor button[aria-label="Применить имя"]'); assert.ok(apply); apply.click();
  const secondAfterBytes = Buffer.from(await h.download());
  const expectedSecond = structuredClone(secondBefore); expectedSecond.project.name = editedName;
  assert.deepEqual(deserializeProjectFile(secondAfterBytes), expectedSecond);
  assert.notDeepEqual(secondAfterBytes, secondBeforeBytes);
  assert.deepEqual(Buffer.from(serializeProjectFile(firstInstanceStore.snapshot)), firstInstanceBytes);
  assert.equal(h.window.localStorage.getItem('arkita.templates.v1'), libraryBefore);
  const templateAfter = createTemplateLibrary(h.window.localStorage).list().templates.find(item => item.metadata.name === 'QA reusable full model');
  assert.ok(templateAfter);
  assert.deepEqual(Buffer.from(serializeProjectFile(templateAfter.snapshot)), templateBytes);
});

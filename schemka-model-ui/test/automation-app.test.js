import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './app-test-fixture.js';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { queryModel } from '../../schemka-model-core/src/automation.js';
import { EXAMPLE_AUTOMATION, serializeAutomation } from '../../schemka-model-io/src/automation.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/project-file.js';

test('actual app automation dialog permits readonly query and applies an enabled package preview with one Undo', async t => {
  const h = await setup(t), before = await h.download(), state = deserializeProjectFile(before);
  h.$('automation-button').click(); assert.ok(h.$('automation-dialog').open);
  h.$('automation-query-run').click(); assert.match(h.$('automation-feedback').textContent, /Найдено/);
  h.$('automation-editor').value = JSON.stringify({ ...EXAMPLE_AUTOMATION, id: 'arkita.test-rename', capabilities: ['model.read', 'model.write'], steps: [{ action: 'rename', query: { kind: 'project' }, prefix: 'Changed ' }] });
  h.$('automation-inspect').click(); h.$('automation-install-consent').checked = true; h.$('automation-install-consent').dispatchEvent(new h.window.Event('change', { bubbles: true })); h.$('automation-install').click();
  h.$('automation-enabled').checked = true; h.$('automation-enabled').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.equal(h.$('automation-run').disabled, false); h.$('automation-run').click();
  for (let i = 0; i < 100 && h.$('automation-cancel-run').disabled === false; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.match(h.$('automation-feedback').textContent, /Проверьте изменения/);
  h.$('automation-apply-consent').checked = true; h.$('automation-apply-consent').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.equal(h.$('automation-apply').disabled, false); h.$('automation-apply').click(); h.$('automation-close').click();
  assert.equal(deserializeProjectFile(await h.download()).project.name, `Changed ${state.project.name}`);
  h.$('undo').click(); assert.deepEqual(await h.download(), before);
});

test('actual app automation matches catalog and property search and runs only on request', async t => {
  const store = createStore(createProject('Synthetic automation query'));
  const run = command => store.execute(command, store.revision).created;
  const { viewId: emptyView } = run({ type: 'createView', name: 'Empty view' });
  const { viewId: drawnView } = run({ type: 'createView', name: 'Drawn view' });
  function element(name, key, value, x) {
    return run({
      type: 'createElementAndOccurrence', viewId: drawnView, elementType: 'Node', name,
      properties: [{ key, value }], bounds: { x, y: 40, width: 120, height: 60 }
    });
  }
  const a = element('Drawn alpha', 'owner', 'ALPHA', 40);
  const b = element('Drawn prefix decoy', 'owner', 'ALPHA2', 200);
  const c = element('Unused alpha', 'owner', 'ALPHA', 360);
  const d = element('Unused key decoy', 'other', 'ALPHA', 520);
  for (const { occurrenceId } of [c, d]) run({ type: 'removeOccurrence', viewId: drawnView, occurrenceId });
  const { relationshipId } = run({
    type: 'createRelationshipAndConnection', viewId: drawnView, relationshipType: 'Association', label: 'Synthetic association',
    source: { kind: 'occurrence', id: a.occurrenceId },
    target: { kind: 'occurrence', id: b.occurrenceId }
  });
  const original = Buffer.from(serializeProjectFile(store.snapshot));
  const manifest = {
    ...EXAMPLE_AUTOMATION, id: 'arkita.test-explicit-run',
    capabilities: ['model.read', 'model.write'],
    steps: [{ action: 'rename', query: { kind: 'project' }, prefix: 'Manual only: ' }]
  };
  let savedBytes;
  const h = await setup(t, {
    async readExternalFiles(kind) {
      assert.equal(kind, 'automation');
      return { status: 'opened', files: [{ bytes: new TextEncoder().encode(JSON.stringify(manifest)) }] };
    },
    async openProject() {
      return { status: 'opened', name: 'synthetic.arkita', bytes: Uint8Array.from(original) };
    },
    async saveProject(bytes) {
      savedBytes = Buffer.from(bytes);
      return { status: 'saved', name: 'synthetic.arkita' };
    }
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const { $, document } = h;
  const snapshot = () => ({
    dirty: $('file-state').dataset.dirty, history: $('history-state').textContent,
    undoDisabled: $('undo').disabled, redoDisabled: $('redo').disabled
  });
  async function saveBytes() {
    savedBytes = undefined;
    $('file-button').click();
    $('save-project').click();
    await tick();
    assert.ok(savedBytes, $('file-feedback').textContent);
    $('file-dialog').close();
    return savedBytes;
  }
  function check(id, value) {
    $(id).checked = value;
    $(id).dispatchEvent(new h.window.Event('change', { bubbles: true }));
  }
  const openAutomation = () => {
    const opener = $('automation-button');
    opener.closest('.app-menu').open = true;
    opener.click();
    assert.equal($('automation-dialog').open, true);
  };
  const report = $('automation-report');
  const beforeImport = await saveBytes();
  const beforeImportState = snapshot();
  openAutomation();
  $('automation-editor').closest('details').open = true;
  $('automation-import').click();
  await tick();
  assert.ok($('automation-install-report').textContent.includes(manifest.id));
  assert.equal($('automation-choice').options.length, 0);
  assert.equal(report.textContent, '');
  check('automation-install-consent', true);
  $('automation-install').click();
  check('automation-enabled', true);
  assert.equal($('automation-run').disabled, false);
  assert.equal(report.textContent, '');
  $('automation-close').click();
  assert.deepEqual(snapshot(), beforeImportState);
  assert.deepEqual(await saveBytes(), beforeImport);

  $('file-button').click();
  $('desktop-open-project').click();
  await tick();
  $('load-project').click();
  await tick();
  assert.equal($('file-dialog').open, false, $('file-feedback').textContent);
  assert.equal(report.textContent, '');
  assert.equal($('undo').disabled, true);
  assert.equal($('redo').disabled, true);
  const openedBytes = await saveBytes();
  assert.deepEqual(openedBytes, original);
  const openedSnapshot = deserializeProjectFile(openedBytes);
  $('new-view').click();
  $('new-view-name').value = 'Redo witness';
  $('view-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  $('undo').click();
  assert.equal($('redo').disabled, false);
  const beforeQueries = snapshot();

  document.querySelector('[data-view-scope="tree"][data-view-id="' + emptyView + '"]').click();
  const catalogRows = [...document.querySelectorAll('.catalog button[data-element-id]')];
  assert.deepEqual(catalogRows.map(row => row.dataset.elementId).sort(), [a, b, c, d].map(item => item.elementId).sort());
  const unusedInCatalog = catalogRows.filter(row => row.querySelector('.unused-marker')?.textContent === '∅')
    .map(row => row.dataset.elementId).sort();
  const expectedUnused = [c.elementId, d.elementId].sort();

  const command = document.querySelector('[data-command="model-search-advanced"]');
  command.closest('.app-menu').open = true;
  command.click();
  assert.equal($('advanced-search-dialog').open, true);
  $('advanced-properties').closest('details').open = true;
  check('advanced-name', false);
  check('advanced-documentation', false);
  check('advanced-case', true);
  check('advanced-whole', true);
  h.change('advanced-kinds', 'element');
  h.change('advanced-keys', 'owner');
  $('advanced-query').value = 'ALPHA';
  $('advanced-search-run').click();
  await tick();
  assert.equal($('advanced-search-error').textContent, '');
  const propertiesInSearch = [...$('advanced-search-results').querySelectorAll('.advanced-search-result > p')]
    .map(row => row.textContent.split(' · ').at(-1)).sort();
  const expectedProperties = [a.elementId, c.elementId].sort();
  $('advanced-search-close').click();

  openAutomation();
  $('automation-query').closest('details').open = true;
  function query(options) {
    $('automation-query').value = JSON.stringify(options);
    $('automation-query-run').click();
    assert.match($('automation-feedback').textContent, /Найдено/);
    return JSON.parse(report.textContent);
  }
  const unusedInApi = queryModel(openedSnapshot, { kind: 'element', unused: true }).map(row => row.id).sort();
  const propertiesInApi = queryModel(openedSnapshot, {
    kind: 'element', propertyKey: 'owner', propertyValue: 'ALPHA'
  }).map(row => row.id).sort();
  assert.deepEqual(unusedInCatalog, expectedUnused);
  assert.deepEqual(unusedInApi, expectedUnused);
  assert.deepEqual(propertiesInSearch, expectedProperties);
  assert.deepEqual(propertiesInApi, expectedProperties);
  for (const [kind, id, viewId] of [
    ['element', a.elementId], ['view', drawnView], ['occurrence', a.occurrenceId, drawnView], ['relationship', relationshipId]
  ]) {
    assert.deepEqual(query({ kind, ids: [id] }).map(row => [row.kind, row.id, row.viewId]), [[kind, id, viewId]]);
  }
  const lastQuery = report.textContent;
  $('automation-query').value = '{"propertyValue":"ALPHA"}';
  $('automation-query-run').click();
  assert.match($('automation-feedback').textContent, /AUTOMATION_QUERY/);
  assert.equal(report.textContent, lastQuery);
  assert.equal($('automation-apply').disabled, true);

  assert.equal($('automation-run').disabled, false);
  $('automation-run').click();
  for (let attempt = 0; attempt < 100 && !$('automation-cancel-run').disabled; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.match($('automation-feedback').textContent, /Проверьте изменения/);
  const preview = JSON.parse(report.textContent);
  assert.equal(preview.model, 'Synthetic automation query');
  assert.equal(preview.changes[0].owners[0].after.name, 'Manual only: Synthetic automation query');
  $('automation-close').click();
  assert.deepEqual(snapshot(), beforeQueries);
  assert.deepEqual(await saveBytes(), original);
  $('redo').click();
  assert.match($('views').textContent, /Redo witness/);
});

function openAutomationEditor(h) {
  h.$('automation-button').closest('.app-menu').open = true;
  h.$('automation-button').click();
  assert.equal(h.$('automation-dialog').open, true);
  const editor = h.$('automation-editor');
  editor.closest('details').open = true;
  return editor;
}

function changeAutomationConsent(h, id) {
  h.$(id).checked = true;
  h.$(id).dispatchEvent(new h.window.Event('change', { bubbles: true }));
}

function inspectAutomation(h, manifest) {
  h.$('automation-editor').value = JSON.stringify(manifest, null, 2);
  h.$('automation-inspect').click();
  changeAutomationConsent(h, 'automation-install-consent');
  assert.equal(h.$('automation-install').disabled, false, h.$('automation-feedback').textContent);
}

function createElementStep(viewId, name, x) {
  return { action: 'command', command: {
    type: 'createElementAndOccurrence', viewId, elementType: 'Node', name,
    bounds: { x, y: 40, width: 120, height: 60 }
  } };
}

async function runAutomation(h) {
  assert.equal(h.$('automation-run').disabled, false);
  h.$('automation-run').click();
  for (let attempt = 0; attempt < 100 && !h.$('automation-cancel-run').disabled; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(h.$('automation-cancel-run').disabled, true, h.$('automation-feedback').textContent);
}

test('actual app applies two automation creations with one Undo', async t => {
  const h = await setup(t), before = await h.download();
  const initial = deserializeProjectFile(before);
  const viewId = initial.views[0].view.id;
  const steps = [createElementStep(viewId, 'Batch node A', 40), createElementStep(viewId, 'Batch node B', 200)];
  openAutomationEditor(h);
  inspectAutomation(h, { ...EXAMPLE_AUTOMATION, capabilities: ['model.read', 'model.write'], steps });
  h.$('automation-install').click();
  changeAutomationConsent(h, 'automation-enabled');
  await runAutomation(h);
  assert.match(h.$('automation-feedback').textContent, /Проверьте изменения/);
  const preview = JSON.parse(h.$('automation-report').textContent);
  assert.equal(preview.model, initial.project.name);
  assert.deepEqual(preview.changes.map(({ step, command, arguments: args }) => [step, command, args]), [
    [1, steps[0].command.type, steps[0].command], [2, steps[1].command.type, steps[1].command]
  ]);
  const history = h.$('history-state').textContent;
  assert.equal(h.$('undo').disabled, true);
  assert.equal(h.$('automation-apply').disabled, true);
  h.$('automation-close').click();
  assert.deepEqual(await h.download(), before);
  assert.equal(h.$('history-state').textContent, history);

  openAutomationEditor(h);
  await runAutomation(h);
  const { changes } = JSON.parse(h.$('automation-report').textContent);
  changeAutomationConsent(h, 'automation-apply-consent');
  assert.equal(h.$('automation-apply').disabled, false);
  h.$('automation-apply').click();
  h.$('automation-close').click();
  assert.match(h.$('history-state').textContent, /1 действий/);
  const saved = deserializeProjectFile(await h.download());
  const view = saved.views.find(entry => entry.view.id === viewId);
  assert.equal(saved.elements.length, initial.elements.length + 2);
  assert.equal(view.occurrences.length, initial.views[0].occurrences.length + 2);
  for (const [index, { created }] of changes.entries()) {
    assert.equal(saved.elements.find(item => item.id === created.elementId)?.name, steps[index].command.name);
    assert.equal(view.occurrences.find(item => item.id === created.occurrenceId)?.concept.id, created.elementId);
  }
  h.$('undo').click();
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await h.download(), before);
});

test('execution diagnostics identify the selected package without touching a different draft', async t => {
  const h = await setup(t), before = await h.download();
  const state = deserializeProjectFile(before), editor = openAutomationEditor(h);
  const snapshot = () => ({
    dirty: h.$('file-state').dataset.dirty, history: h.$('history-state').textContent,
    undo: h.$('undo').disabled, redo: h.$('redo').disabled, choice: h.$('automation-choice').value
  });
  editor.focus(); editor.value = '{\n  "format":\n}'; editor.setSelectionRange(4, 10);
  editor.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('automation-inspect').click();
  assert.match(h.$('automation-feedback').textContent, /JSON_SYNTAX · строка 3:/);
  assert.equal(h.document.activeElement, editor);
  assert.deepEqual([editor.selectionStart, editor.selectionEnd], [4, 10]);

  const missingView = 'view-00000000-0000-4000-8000-000000000000';
  const manifest = { ...EXAMPLE_AUTOMATION, id: 'arkita.test-failing', name: 'Failing package', capabilities: ['model.read', 'model.write'], steps: [
    createElementStep(state.views[0].view.id, 'Staged before failure', 40),
    createElementStep(missingView, 'Rejected', 200)
  ] };
  // Install compact input, then a different package from formatted input.
  editor.value = JSON.stringify(manifest); editor.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  h.$('automation-inspect').click(); changeAutomationConsent(h, 'automation-install-consent');
  h.$('automation-install').click(); changeAutomationConsent(h, 'automation-enabled');
  inspectAutomation(h, { ...EXAMPLE_AUTOMATION, id: 'arkita.test-other', name: 'Other package' });
  h.$('automation-install').click(); changeAutomationConsent(h, 'automation-enabled');
  h.$('automation-choice').value = manifest.id;
  h.$('automation-choice').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  editor.value = 'Unrelated draft: do not expose'; editor.dispatchEvent(new h.window.Event('input', { bubbles: true }));
  editor.focus(); editor.setSelectionRange(4, 10);
  const prior = snapshot(), lines = serializeAutomation(manifest).split('\n');
  const line = lines.findIndex((value, i) => value.includes('"action": "command"') && lines.slice(0, i).some(v => v.includes('"action": "command"'))) + 1;
  assert.ok(line > 0);
  await runAutomation(h);
  const report = h.$('automation-report').textContent;
  assert.ok(report.includes(`${manifest.name} · ${manifest.id} · ${manifest.packageVersion}`));
  assert.ok(report.includes(`${line}: ${lines[line - 1]}`));
  assert.match(report, /Нормализованный JSON/); assert.ok(!report.includes(editor.value));
  assert.equal(h.$('automation-feedback').textContent, 'REFERENCE · шаг 2 · строка ' + line + ': View not found: ' + missingView);
  assert.equal(editor.value, 'Unrelated draft: do not expose');
  assert.equal(h.document.activeElement, editor); assert.deepEqual([editor.selectionStart, editor.selectionEnd], [4, 10]);
  assert.deepEqual(snapshot(), prior); assert.equal(h.$('automation-apply').disabled, true);
  h.$('automation-close').click(); assert.deepEqual(await h.download(), before);
});

test('actual app editor remains usable after an automation installation write is refused', async t => {
  const h = await setup(t), before = await h.download();
  openAutomationEditor(h);
  inspectAutomation(h, EXAMPLE_AUTOMATION);
  h.$('automation-install').click();
  changeAutomationConsent(h, 'automation-enabled');
  const libraryKey = 'arkita.automation.v1';
  const libraryBefore = h.window.localStorage.getItem(libraryKey);
  assert.ok(libraryBefore);
  const candidate = { ...EXAMPLE_AUTOMATION, id: 'arkita.test-refused-install', packageVersion: '2.0.0' };
  inspectAutomation(h, candidate);
  const info = h.$('automation-install-report').textContent;
  assert.ok(info.includes(candidate.id) && info.includes('2.0.0') && info.includes('Engine 1') && info.includes('model.read'));
  const { prototype } = h.window.Storage, originalSetItem = prototype.setItem;
  const refusal = t.mock.method(prototype, 'setItem', function (key, value) {
    if (key === libraryKey) throw new h.window.DOMException('Synthetic quota refusal', 'QuotaExceededError');
    return originalSetItem.call(this, key, value);
  });
  h.$('automation-install').click();
  assert.equal(refusal.mock.callCount(), 1);
  refusal.mock.restore();
  assert.match(h.$('automation-feedback').textContent, /Synthetic quota refusal/);
  assert.equal(h.window.localStorage.getItem(libraryKey), libraryBefore);
  assert.deepEqual([...h.$('automation-choice').options].map(option => option.value), [EXAMPLE_AUTOMATION.id]);
  assert.equal(h.$('automation-enabled').checked, true);
  h.$('automation-close').click();
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await h.download(), before);

  h.$('new-view').click();
  h.$('new-view-name').value = 'Editor after refusal';
  h.$('view-form').dispatchEvent(new h.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(h.$('view-dialog').open, false, h.$('view-error').textContent);
  const saved = deserializeProjectFile(await h.download());
  assert.ok(saved.views.some(entry => entry.view.name === 'Editor after refusal'));
  assert.match(h.$('history-state').textContent, /1 действий/);
  h.$('undo').click();
  assert.deepEqual(await h.download(), before);
});

test('actual app explicitly selects and runs only the chosen installed automation', async t => {
  const source = createStore(createProject('Synthetic automation selection'));
  const addView = name => source.execute({ type: 'createView', name }, source.revision).created.viewId;
  const alphaView = addView('Alpha view'), betaView = addView('Beta view');
  const original = Buffer.from(serializeProjectFile(source.snapshot)), state = deserializeProjectFile(original);
  const manifests = [
    { ...EXAMPLE_AUTOMATION, id: 'arkita.test-selection-alpha', name: 'Alpha view package', description: 'Read Alpha view only.', steps: [{ action: 'query', query: { kind: 'view', ids: [alphaView] } }] },
    { ...EXAMPLE_AUTOMATION, id: 'arkita.test-selection-beta', name: 'Beta view package', description: 'Read Beta view only.', steps: [{ action: 'query', query: { kind: 'view', ids: [betaView] } }] }
  ];
  let nextManifest = 0;
  let savedBytes;
  const h = await setup(t, {
    async openProject() { return { status: 'opened', name: 'automation-selection.arkita', bytes: Uint8Array.from(original) }; },
    async readExternalFiles(kind) {
      assert.equal(kind, 'automation');
      const manifest = manifests[nextManifest++];
      assert.ok(manifest, 'Only the two synthetic package imports are expected');
      return { status: 'opened', files: [{ bytes: new TextEncoder().encode(JSON.stringify(manifest)) }] };
    },
    async saveProject(bytes) {
      savedBytes = Buffer.from(bytes);
      return { status: 'saved', name: 'automation-selection.arkita' };
    }
  });
  const { $ } = h, tick = () => new Promise(resolve => setImmediate(resolve));
  async function saveBytes() {
    savedBytes = undefined;
    $('file-button').click();
    $('save-project').click();
    await tick();
    assert.ok(savedBytes, $('file-feedback').textContent);
    $('file-dialog').close();
    return savedBytes;
  }
  $('file-button').click(); $('desktop-open-project').click(); await tick(); $('load-project').click(); await tick();
  assert.equal($('file-dialog').open, false, $('file-feedback').textContent);
  const before = await saveBytes();
  assert.deepEqual(before, original);
  const snapshot = () => ({
    dirty: $('file-state').dataset.dirty, history: $('history-state').textContent,
    undoDisabled: $('undo').disabled, redoDisabled: $('redo').disabled
  });
  const beforeState = snapshot();

  openAutomationEditor(h);
  for (const manifest of manifests) {
    $('automation-import').click(); await tick();
    assert.ok($('automation-install-report').textContent.includes(manifest.id));
    changeAutomationConsent(h, 'automation-install-consent');
    $('automation-install').click();
    assert.equal($('automation-choice').value, manifest.id);
    changeAutomationConsent(h, 'automation-enabled');
    assert.equal($('automation-run').disabled, false);
    assert.equal($('automation-report').textContent, '');
  }
  assert.deepEqual([...$('automation-choice').options].map(option => option.value).sort(), manifests.map(item => item.id).sort());
  assert.equal($('automation-choice').value, manifests[1].id, 'The last installed package is selected automatically');

  $('automation-choice').value = manifests[0].id;
  $('automation-choice').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.ok($('automation-choice').selectedOptions[0].textContent.includes(manifests[0].name));
  assert.ok($('automation-description').textContent.includes(manifests[0].description));
  assert.ok($('automation-description').textContent.includes(`ID: ${manifests[0].id}`));
  assert.equal($('automation-enabled').checked, true);
  assert.equal($('automation-report').textContent, '', 'Selecting a package does not run it');
  $('automation-close').click();
  assert.equal($('automation-report').textContent, '');
  assert.deepEqual(snapshot(), beforeState);
  assert.deepEqual(await saveBytes(), before);

  openAutomationEditor(h);
  assert.equal($('automation-choice').value, manifests[0].id);
  $('automation-run').click();
  assert.equal($('automation-report').textContent, `Модель: ${state.project.name} (${state.project.id})\nПодготовка ${manifests[0].name}…`);
  for (let attempt = 0; attempt < 100 && !$('automation-cancel-run').disabled; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal($('automation-cancel-run').disabled, true, $('automation-feedback').textContent);
  assert.match($('automation-feedback').textContent, /Запрос завершён/);
  const result = JSON.parse($('automation-report').textContent);
  assert.equal(result.model, state.project.name);
  const revisionAfterLoad = 1; // createStore starts at 0; this fixture loads the project once.
  assert.equal(result.revision, revisionAfterLoad);
  assert.deepEqual(result.changes, []);
  assert.equal(result.queries.length, 1);
  assert.deepEqual(result.queries[0].rows.map(row => [row.kind, row.id, row.name]), [['view', alphaView, 'Alpha view']]);
  assert.equal(result.log.length, 1);

  $('automation-close').click();
  assert.deepEqual(snapshot(), beforeState);
  assert.deepEqual(await saveBytes(), before);
});


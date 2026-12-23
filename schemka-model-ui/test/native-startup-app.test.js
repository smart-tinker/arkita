import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { installWindowGuards } from '../../electron/window-guards.mjs';
import { setup, production } from './app-test-fixture.js';
import { createProject } from '../../schemka-model-core/src/index.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/project-file.js';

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
test(`${production ? 'production' : 'source'} native initial document opens after all synchronous UI modules and keeps clean history`, async t => {
 const state = createProject('Модель первого запуска'), bytes = serializeProjectFile(state), calls = [];
 const h = await setup(t, { documentReady: async token => { calls.push(token); return { status: 'opened', name: 'Initial.arkita', bytes }; }, documentChanged: async (...args) => { calls.push(args); return { status: 'detached' }; } });
 for (let index = 0; index < 40 && h.$('project-name').textContent !== state.project.name; index++) await new Promise(resolve => setImmediate(resolve));
 assert.equal(h.$('project-name').textContent, state.project.name, h.$('file-feedback').textContent); assert.equal(h.$('file-dialog').open, false); assert.equal(h.$('file-state').dataset.dirty, 'false'); assert.equal(h.$('undo').disabled, true); assert.equal(calls.length, 2);
});

test('model properties expose the main-owned file path read-only and update it after Save As without history', async t => {
 let location; const state = createProject('Путь модели'), bytes = serializeProjectFile(state), first = 'C:\\Модели\\Первая.arkita', second = 'C:\\Модели\\Копия.arkita';
 const binding = (token, displayPath, generation) => ({ generation, binding: null, issues: [], file: { id: 'file', name: displayPath.split('\\').at(-1), displayPath, documentToken: token, blocked: false, requiresSaveAs: false } });
 const h = await setup(t, {
   documentReady: async () => ({ status: 'opened', name: 'Первая.arkita', bytes }),
   documentChanged: async (_previous, current) => { location = first; return { status: 'bound', directory: binding(current, first, 1) }; },
   documentLocation: async () => ({ status: 'ok', path: location }),
   saveProject: async (_bytes, token) => { location = second; return { status: 'saved', name: 'Копия.arkita', directory: binding(token, second, 2) }; },
 });
 for (let index = 0; index < 40 && h.$('project-name').textContent !== state.project.name; index++) await new Promise(resolve => setImmediate(resolve));
 h.$('project-metadata').click(); await new Promise(resolve => setImmediate(resolve)); assert.equal(h.$('metadata-location').value, first); assert.equal(h.$('metadata-location').readOnly, true); h.$('metadata-close').click();
 h.$('file-button').click(); h.$('save-project').click();
 for (let index = 0; index < 40 && !h.$('file-feedback').textContent.includes('записана на диск'); index++) await new Promise(resolve => setImmediate(resolve));
 h.$('file-dialog').close(); h.$('project-metadata').click(); await new Promise(resolve => setImmediate(resolve)); assert.equal(h.$('metadata-location').value, second, h.$('file-feedback').textContent); assert.equal(h.$('undo').disabled, true); assert.equal(h.$('file-state').dataset.dirty, 'false');
});

test('model properties expose an unsaved path read-only and cancelled Save As preserves model purpose, name, bytes and history', async t => {
 let location = null, outcome = 'cancelled';
 const saves = [], second = 'C:\\Модели\\Копия.arkita';
 const binding = (token, displayPath, generation) => ({ generation, binding: null, issues: [], file: { id: 'file', name: displayPath.split('\\').at(-1), displayPath, documentToken: token, blocked: false, requiresSaveAs: false } });
 const h = await setup(t, {
   documentReady: async () => ({ status: 'new' }),
   documentChanged: async () => ({ status: 'detached' }),
   documentLocation: async () => location ? { status: 'ok', path: location } : { status: 'none' },
   saveProject: async (bytes, token) => {
     saves.push(Buffer.from(bytes));
     if (outcome === 'cancelled') return { status: 'cancelled' };
     location = second;
     return { status: 'saved', name: 'Копия.arkita', directory: binding(token, second, 1) };
   },
 });
 for (let index = 0; index < 40 && h.$('file-dialog').open; index++) await new Promise(resolve => setImmediate(resolve));
 assert.equal(h.$('file-dialog').open, false, h.$('file-feedback').textContent);
 await menuCommand(h, 'project-metadata'); await new Promise(resolve => setImmediate(resolve));
 const initialPath = h.$('metadata-location');
 assert.equal(initialPath.value, 'Файл ещё не выбран'); assert.equal(initialPath.readOnly, true); assert.equal(initialPath.type, 'text');
 initialPath.select(); assert.equal(initialPath.selectionStart, 0); assert.equal(initialPath.selectionEnd, initialPath.value.length);
 const projectId = h.$('metadata-content').querySelector('.object-id').textContent;
 h.$('metadata-documentation').click();
 const purpose = 'Назначение модели: точная трассировка объектов.\nВторая строка остаётся неизменной.';
 h.$('documentation-value').value = purpose;
 h.$('documentation-value').dispatchEvent(new h.window.Event('input', { bubbles: true }));
 h.$('documentation-apply').click();
 const title = h.$('project-name'); title.focus();
 title.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
 const name = h.document.querySelector('.inline-editor input'); assert.ok(name);
 name.value = 'Модель маршрутов';
 name.dispatchEvent(new h.window.Event('input', { bubbles: true }));
 name.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
 const history = h.$('history-state').textContent;
 assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.match(history, /2 действий/);
 await menuCommand(h, 'save-as');
 for (let index = 0; index < 40 && !h.$('file-feedback').textContent.includes('Сохранение отменено.'); index++) await new Promise(resolve => setImmediate(resolve));
 assert.equal(saves.length, 1); assert.match(h.$('file-feedback').textContent, /Сохранение отменено/);
 const beforeCancel = Buffer.from(saves[0]);
 const cancelled = deserializeProjectFile(saves[0]);
 assert.equal(cancelled.project.name, 'Модель маршрутов'); assert.equal(cancelled.project.documentation, purpose); assert.equal(cancelled.project.id, projectId);
 assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.equal(h.$('history-state').textContent, history);
 h.$('save-project').click();
 for (let index = 0; index < 40 && saves.length < 2; index++) await new Promise(resolve => setImmediate(resolve));
 assert.equal(saves.length, 2); assert.deepEqual(saves[1], beforeCancel);
 assert.equal(h.$('file-state').dataset.dirty, 'true'); assert.equal(h.$('history-state').textContent, history);
 h.$('file-dialog').querySelector('[data-close]').click();
 await new Promise(resolve => setImmediate(resolve));
 assert.equal(h.$('file-dialog').open, false);
 await menuCommand(h, 'project-metadata'); await new Promise(resolve => setImmediate(resolve));
 assert.equal(h.$('metadata-location').value, 'Файл ещё не выбран'); assert.equal(h.$('metadata-location').readOnly, true);
 h.$('metadata-close').click();

 outcome = 'saved'; await menuCommand(h, 'save-as');
 for (let index = 0; index < 40 && !h.$('file-feedback').textContent.includes('записана на диск'); index++) await new Promise(resolve => setImmediate(resolve));
 assert.equal(saves.length, 3); assert.deepEqual(saves[2], beforeCancel);
 assert.equal(h.$('history-state').textContent, history); assert.equal(h.$('file-state').dataset.dirty, 'false');
 h.$('file-dialog').querySelector('[data-close]').click();
 await new Promise(resolve => setImmediate(resolve));
 assert.equal(h.$('file-dialog').open, false);
 await menuCommand(h, 'project-metadata'); await new Promise(resolve => setImmediate(resolve));
 const savedPath = h.$('metadata-location');
 assert.equal(savedPath.value, second); assert.equal(savedPath.readOnly, true);
 savedPath.select(); assert.equal(savedPath.selectionStart, 0); assert.equal(savedPath.selectionEnd, second.length);
 h.$('metadata-close').click();
});

test('Save and Close from the File dialog requests one native confirmation', async t => {
 const nativeWindow = new EventEmitter();
 nativeWindow.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} });
 let h, onSaveAndClose, closeWork, closed = false, choice = 0, prompts = 0, saveToken;
 let result = { status: 'cancelled' };
 const saves = [];
 nativeWindow.close = () => {
   const event = new h.window.Event('beforeunload', { cancelable: true });
   if (!h.window.dispatchEvent(event)) {
     let discard = false;
     nativeWindow.webContents.emit('will-prevent-unload', { preventDefault() { discard = true; } });
     if (!discard) return;
   }
   closed = true;
 };
 installWindowGuards(nativeWindow, { showMessageBoxSync() { prompts++; return choice; } }, {
   busy: false, requestSaveClose() { closeWork = onSaveAndClose('close-request'); },
 });
 h = await setup(t, {
   closeDocument: () => nativeWindow.close(),
   onSaveAndClose(callback) { onSaveAndClose = callback; },
   saveProject: async (bytes, token) => { saves.push(bytes); saveToken = token; return result; },
   async finishSaveClose(request, token) {
     assert.equal(request, 'close-request'); assert.equal(token, saveToken);
     choice = 0; nativeWindow.close();
     return { status: 'ok' };
   },
 });
 h.$('project-name').click();
 const input = h.document.querySelector('.inline-editor input');
 assert.ok(input);
 input.value = 'Edited before close';
 input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
 input.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
 h.$('file-button').click();
 const close = () => h.$('desktop-close-document').click();

 close();
 assert.equal(saves.length, 0);
 assert.equal(closed, false);
 assert.equal(h.$('file-dialog').open, true);

 choice = 1;
 for (result of [{ status: 'cancelled' }, { status: 'error', message: 'write failed' }]) {
   close(); await closeWork;
   assert.equal(closed, false);
   assert.equal(h.$('file-dialog').open, true);
   assert.equal(h.$('file-state').dataset.dirty, 'true');
 }
 assert.equal(saves.length, 2);
 assert.equal(prompts, 3);

 result = { status: 'saved', name: 'Edited.arkita' };
 close(); await closeWork;
 assert.equal(saves.length, 3);
 assert.equal(deserializeProjectFile(saves.at(-1)).project.name, 'Edited before close');
 assert.equal(closed, true, 'the successful save must allow the retried native close');
 assert.equal(prompts, 4);
});

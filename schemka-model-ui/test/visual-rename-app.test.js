import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile, deserializeProjectFile } from '../../schemka-model-io/src/project-file.js';
import { setup } from './app-test-fixture.js';

test('actual canvas note double click and connector F2 edit literal text inline, cancel and exact Undo preserve all other records', async t => {
  const h = await setup(t), store = createStore(createProject('Visual captions')), run = command => store.execute(command, store.revision).created;
  const viewId = run({ type: 'createView', name: 'Main' }).viewId;
  const noteId = run({ type: 'createVisualNode', viewId, kind: 'note', name: 'Private name', text: 'Exact\r\ntext', properties: [{ key: 'owner', value: 'Unchanged' }], bounds: { x: 20, y: 30, width: 200, height: 100 } }).visualNodeId;
  const groupId = run({ type: 'createVisualNode', viewId, kind: 'group', bounds: { x: 400, y: 30, width: 150, height: 100 } }).visualNodeId;
  const lineId = run({ type: 'createVisualConnector', viewId, name: 'Visual caption', source: { kind: 'visualNode', id: noteId }, target: { kind: 'visualNode', id: groupId } }).visualConnectorId;
  await h.load(serializeProjectFile(store.snapshot)); const bytes = await h.download(), figure = id => h.$('canvas').querySelector(`[data-id="${id}"]`), key = (target, value) => target.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: value,ctrlKey:target.tagName==='TEXTAREA'&&value==='Enter', bubbles: true, cancelable: true }));
  figure(noteId).dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true, cancelable: true })); let input = h.document.querySelector('.inline-editor input,.inline-editor textarea'); assert.ok(input);assert.equal(input.tagName,'TEXTAREA');const newline=new h.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});input.dispatchEvent(newline);assert.equal(newline.defaultPrevented,false);assert.ok(h.document.querySelector('.inline-editor textarea'));assert.equal(h.$('visual-dialog').open, false); key(input, 'Enter'); assert.deepEqual(await h.download(), bytes, 'untouched browser-normalized line breaks must stay exact');
  for (const [id, trigger, value] of [[noteId, 'double', 'Заметка 🙂 <img src=x>\nВторая строка'], [lineId, 'F2', 'Линия 🙂 <script>']]) {
    if (trigger === 'double') figure(id).dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true, cancelable: true })); else key(figure(id), trigger);
    input = h.document.querySelector('.inline-editor input,.inline-editor textarea'); assert.ok(input); input.value = 'Cancelled'; key(input, 'Escape'); assert.deepEqual(await h.download(), bytes);
    key(figure(id), 'F2'); input = h.document.querySelector('.inline-editor input,.inline-editor textarea'); assert.ok(input); input.value = value; key(input, 'Enter'); assert.equal(h.document.querySelector('.inline-editor'), null); assert.equal(h.$('canvas').querySelector('script,img'), null); assert.match(h.$('history-state').textContent, /1 действий/);
    const after = deserializeProjectFile(await h.download()), expected = deserializeProjectFile(bytes), entry = expected.views.find(item => item.view.id === viewId);
    if (id === noteId) entry.visualNodes.find(item => item.id === id).text = value; else entry.visualConnectors.find(item => item.id === id).name = value;
    assert.deepEqual(after, expected); h.$('undo').click(); assert.deepEqual(await h.download(), bytes);
  }
});


test('loaded sketch note properties and inline editing describe text rather than its name', async t => {
  const h = await setup(t), store = createStore(createProject('Inline note copy')), run = command => store.execute(command, store.revision).created;
  const viewId = run({ type: 'createView', name: 'Sketch notes' }).viewId;
  run({ type: 'setViewPresentation', viewId, kind: 'sketch' });
  const noteName = 'Отдельное имя заметки', originalText = 'Первая строка\nВторая строка';
  const noteId = run({ type: 'createVisualNode', viewId, kind: 'note', name: noteName, text: originalText, bounds: { x: 20, y: 30, width: 220, height: 110 } }).visualNodeId;
  await h.load(serializeProjectFile(store.snapshot));
  const bytes = await h.download(), before = deserializeProjectFile(bytes), view = before.views.find(entry => entry.view.id === viewId);
  assert.equal(view.view.kind, 'sketch');
  assert.equal(view.visualNodes.find(item => item.id === noteId).name, noteName);

  const figure = () => h.$('canvas').querySelector('[data-id="' + noteId + '"]');
  figure().dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const properties = h.document.querySelector('[data-command="inspector-button"]');
  assert.ok(properties); assert.equal(properties.textContent, 'Свойства объекта…');
  properties.closest('.app-menu').open = true; properties.click();
  const edit = [...h.$('inspector-content').querySelectorAll('button')].find(button => button.textContent === 'Изменить…');
  assert.equal(h.$('inspector-panel').open, true); assert.ok(edit);
  edit.click();
  assert.equal(h.$('visual-dialog').open, true);
  assert.equal(h.$('visual-name').value, noteName);
  assert.equal(h.$('visual-text').value, originalText);
  h.$('visual-text').value = 'Черновик отменён';
  h.$('visual-cancel').click();
  assert.equal(h.$('visual-dialog').open, false);
  h.$('inspector-close').click();

  const startInline = () => {
    figure().dispatchEvent(new h.window.MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    const input = h.document.querySelector('.inline-editor textarea');
    assert.ok(input); return input;
  };
  const key = (target, value, options = {}) => target.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...options }));
  const unchanged = startInline();
  assert.equal(unchanged.getAttribute('aria-label'), 'Текст заметки в этом представлении');
  assert.equal(h.document.querySelector('.inline-editor button[aria-label="Применить текст заметки"]') !== null, true);
  assert.equal(h.document.querySelector('.inline-editor button[aria-label="Отменить редактирование текста заметки"]') !== null, true);
  assert.match(h.$('rename-hint').textContent, /Enter — новая строка.*Ctrl\/⌘ \+ Enter — применить.*Esc \/ уход — отменить/);
  assert.match(h.$('status').textContent, /Текст заметки в этом представлении: Enter — новая строка; Ctrl\/⌘ \+ Enter — применить/);
  key(unchanged, 'Enter', { ctrlKey: true });
  assert.equal(h.$('status').textContent, 'Текст заметки не изменился');

  const cancelled = startInline();
  cancelled.value = 'Отменить этот текст';
  key(cancelled, 'Escape');
  assert.equal(h.$('status').textContent, 'Редактирование текста заметки отменено');
  const blurred = startInline();
  blurred.value = 'Уход отменяет черновик';
  h.$('file-button').focus(); await Promise.resolve();
  assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.equal(h.$('status').textContent, 'Редактирование текста заметки отменено');
  assert.deepEqual(await h.download(), bytes, 'Properties Cancel, Escape, focus loss and no-op leave exact project bytes');
  assert.match(h.$('history-state').textContent, /0 действий/);

  const composing = startInline(), editedText = 'Обновлённая первая строка\nОбновлённая вторая строка';
  composing.dispatchEvent(new h.window.Event('compositionstart', { bubbles: true }));
  composing.value = editedText;
  key(composing, 'Enter', { ctrlKey: true });
  assert.ok(h.document.querySelector('.inline-editor textarea'), 'IME composition cannot commit the note early');
  assert.match(h.$('history-state').textContent, /0 действий/);
  composing.dispatchEvent(new h.window.Event('compositionend', { bubbles: true }));
  key(composing, 'Enter', { metaKey: true });
  assert.equal(h.document.querySelector('.inline-editor'), null);
  assert.equal(h.$('status').textContent, 'Текст заметки изменён · общая история обновлена');
  assert.match(h.$('history-state').textContent, /1 действий/);
  const after = deserializeProjectFile(await h.download()), expected = structuredClone(before);
  expected.views.find(entry => entry.view.id === viewId).visualNodes.find(item => item.id === noteId).text = editedText;
  assert.deepEqual(after, expected, 'only note text changes; its distinct name and all other records remain');
  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes, 'one Undo restores exact loaded bytes');

  h.$('project-name').click();
  const projectName = h.document.querySelector('.inline-editor input');
  assert.equal(projectName.getAttribute('aria-label'), 'Название модели');
  assert.equal(h.document.querySelector('.inline-editor button[aria-label="Применить имя"]') !== null, true);
  assert.equal(h.document.querySelector('.inline-editor button[aria-label="Отменить переименование"]') !== null, true);
  assert.match(h.$('rename-hint').textContent, /Enter — применить · Esc \/ уход — отменить/);
  projectName.value = 'Обычное имя модели'; key(projectName, 'Enter');
  assert.equal(h.$('status').textContent, 'Имя изменено · общая история обновлена');
  const renamed = deserializeProjectFile(await h.download()), expectedProject = structuredClone(before);
  expectedProject.project.name = 'Обычное имя модели';
  assert.deepEqual(renamed, expectedProject, 'ordinary rename feedback and data remain unchanged');
  h.$('undo').click();
  assert.deepEqual(await h.download(), bytes);
});

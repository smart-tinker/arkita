import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { deserializeProjectFile, serializeProjectFile } from '../../schemka-model-io/src/index.js';
import { setup } from './app-test-fixture.js';

test('desktop file drops route Canvas and image picker without bypassing project and image guards', async t => {
  const store = createStore(createProject('Synthetic image drop'));
  const { viewId } = store.execute({ type: 'createView', name: 'Main' }, store.revision).created;
  const fixture = serializeProjectFile(store.snapshot);
  const opens = [], saves = [];
  let finishStartup;
  const ready = new Promise(resolve => { finishStartup = resolve; });
  const h = await setup(t, {
    documentReady: () => ready,
    openDroppedFile: async file => { opens.push(file); return { status: 'opened-window' }; },
    saveProject: async bytes => { saves.push(Buffer.from(bytes)); return { status: 'saved', name: 'Synthetic.arkita' }; },
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const file = (name, contents, type) => Object.defineProperty(new Blob([contents], { type }), 'name', { value: name });
  const canvas = h.$('canvas');
  const drop = async (target, ...files) => {
    const event = new h.window.MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 120, clientY: 100 });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files } });
    target.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    await tick();
  };
  const save = async () => {
    const count = saves.length;
    h.$('file-button').click(); h.$('save-project').click();
    await tick();
    assert.equal(saves.length, count + 1, h.$('file-feedback').textContent);
    h.$('file-dialog').close();
    return saves.at(-1);
  };
  const project = file('Other.ARKITA', fixture, 'image/svg+xml');
  await drop(canvas, project);
  assert.match(h.$('file-feedback').textContent, /Завершите текущую операцию/);
  assert.deepEqual(opens, []);
  finishStartup({ status: 'opened', name: 'Synthetic.arkita', bytes: fixture });
  await tick();
  assert.equal(h.$('project-name').textContent, 'Synthetic image drop');
  const before = await save();

  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#123456"/></svg>';
  const image = file('Synthetic.svg', svg, 'image/svg+xml');
  canvas.setAttribute('viewBox', '80 30 450 320');
  canvas.getScreenCTM = () => ({ a: 2, b: 0, c: 0, d: 2, e: -160, f: -60,
    inverse: () => ({ a: 0.5, b: 0, c: 0, d: 0.5, e: 80, f: 30 }) });
  h.document.elementFromPoint = () => canvas;
  await drop(canvas, image);
  assert.equal(h.$('visual-dialog').open, true, h.$('file-feedback').textContent);
  assert.equal(h.$('visual-asset').value, '$upload');
  assert.deepEqual([h.$('visual-x').value, h.$('visual-y').value], ['140', '80']);
  assert.equal(h.$('undo').disabled, true);
  h.$('visual-apply').click();
  const applied = deserializeProjectFile(await save());
  const drawings = applied.views.find(entry => entry.view.id === viewId).visualNodes;
  assert.equal(applied.assets.length, 1);
  assert.equal(drawings.length, 1);
  assert.equal(drawings[0].assetId, applied.assets[0].id);
  assert.deepEqual([drawings[0].bounds.x, drawings[0].bounds.y], [140, 80]);
  h.$('undo').click();
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await save(), before);

  h.$('visual-tools').open = true;
  h.$('visual-assets-button').click();
  await drop(canvas, image);
  assert.match(h.$('status').textContent, /Завершите текущую операцию/);
  await drop(h.$('visual-upload'), file('Invalid.png', 'not an image', 'image/png'));
  assert.match(h.$('visual-error').textContent, /Изображение не добавлено/);
  h.$('visual-cancel').click();
  assert.deepEqual(await save(), before);

  h.$('visual-assets-button').click();
  await drop(h.$('visual-upload'), image);
  h.$('visual-cancel').click();
  assert.equal(deserializeProjectFile(await save()).assets.length, 1);
  h.$('undo').click();
  assert.deepEqual(await save(), before);

  for (const files of [[project, project], [image, project], [file('Unsupported.txt', 'plain', 'text/plain')]]) {
    await drop(canvas, ...files);
    assert.equal(h.$('visual-dialog').open, false);
    assert.match(h.$('file-feedback').textContent, /Перетащите один файл \.arkita/);
  }
  assert.deepEqual(opens, []);
  await drop(canvas, project);
  assert.deepEqual(opens, [project]);
  assert.deepEqual(await save(), before);
});

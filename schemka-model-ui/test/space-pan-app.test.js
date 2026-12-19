import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production } from './app-test-fixture.js';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile } from '../../schemka-model-io/src/index.js';

const mode = production ? 'production' : 'source';

for (const release of ['keyup', 'blur']) test(`${mode} repeated Space pans preserve model/history until ${release} releases the mode`, async t => {
  const h = await setup(t), store = createStore(createProject('Pan regression'));
  const { viewId } = store.execute({ type: 'createView', name: 'View' }, store.revision).created;
  const { occurrenceId } = store.execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent',
    name: 'Keep position', bounds: { x: 100, y: 100, width: 210, height: 90 } }, store.revision).created;
  const bytes = Buffer.from(serializeProjectFile(store.snapshot));
  await h.load(bytes);
  const canvas = h.$('canvas'), drawing = () => canvas.querySelector(`[data-id="${occurrenceId}"]`);
  const camera = () => canvas.getAttribute('viewBox');
  canvas.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
  for (let i = 0; i < 2; i++) {
    const before = camera();
    h.pointer(drawing(), 'pointerdown', 120, 120);
    assert.equal(canvas.classList.contains('panning'), true);
    h.pointer(canvas, 'pointermove', 160, 140);
    h.pointer(canvas, 'pointerup', 160, 140);
    assert.notEqual(camera(), before);
    assert.equal(canvas.classList.contains('pan-ready'), true, 'The same held key starts the next pan without key repeat');
  }
  assert.equal(h.$('undo').disabled, true);
  if (release === 'keyup') canvas.dispatchEvent(new h.window.KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
  else h.window.dispatchEvent(new h.window.Event('blur'));
  assert.equal(canvas.classList.contains('pan-ready'), false);
  assert.deepEqual(await h.download(), bytes);

  const before = camera();
  h.pointer(drawing(), 'pointerdown', 120, 120);
  assert.equal(canvas.classList.contains('panning'), false);
  h.pointer(canvas, 'pointermove', 150, 150);
  h.pointer(canvas, 'pointerup', 150, 150);
  assert.equal(camera(), before);
  assert.equal(h.$('undo').disabled, false, 'Normal object dragging resumes after Space release or blur');
});


test(`${mode} pan gestures cover empty canvas, middle button and focused text input`, async t => {
  const h = await setup(t), store = createStore(createProject('Pan isolation')), { viewId } = store.execute({ type: 'createView', name: 'View' }, store.revision).created;
  const { occurrenceId } = store.execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent',
    name: 'Keep position', bounds: { x: 100, y: 100, width: 210, height: 90 } }, store.revision).created;
  const bytes = Buffer.from(serializeProjectFile(store.snapshot)); await h.load(bytes);
  const canvas = h.$('canvas'), drawing = () => canvas.querySelector(`[data-id="${occurrenceId}"]`), camera = () => canvas.getAttribute('viewBox');
  let pointerId = 0;
  const pointer = (target, type, x, y, button, id) => {
    const event = new h.window.Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { button, isPrimary: true, pointerId: id, clientX: x, clientY: y });
    target.dispatchEvent(event);
  };
  const drag = (target, button, finish) => {
    const before = camera(), id = ++pointerId, start = button === 0 ? 120 : 130, end = start + 40;
    pointer(target, 'pointerdown', start, start, button, id);
    assert.equal(canvas.classList.contains('panning'), true);
    pointer(canvas, 'pointermove', end, end + 20, button, id);
    assert.notEqual(camera(), before);
    if (finish === 'blur') h.window.dispatchEvent(new h.window.Event('blur'));
    else pointer(canvas, 'pointerup', end, end + 20, button, id);
    assert.equal(canvas.classList.contains('panning'), false);
    if (finish === 'blur') assert.equal(camera(), before);
  };
  canvas.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
  drag(canvas, 0, 'blur');
  assert.equal(canvas.classList.contains('pan-ready'), false);
  drag(drawing(), 1, 'up');
  drag(canvas, 1, 'blur');
  assert.equal(canvas.classList.contains('panning'), false);
  assert.equal(canvas.classList.contains('pan-ready'), false);

  const beforeNoMode = camera(), id = ++pointerId;
  pointer(canvas, 'pointerdown', 500, 500, 0, id); pointer(canvas, 'pointermove', 540, 540, 0, id); pointer(canvas, 'pointerup', 540, 540, 0, id);
  assert.equal(camera(), beforeNoMode, 'Release and blur must not leave Space pan armed');
  const editor = h.$('model-search'); editor.focus(); assert.equal(h.document.activeElement, editor);
  let receivedSpace = false; editor.addEventListener('keydown', event => { if (event.code === 'Space') receivedSpace = true; });
  const key = new h.window.KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }); editor.dispatchEvent(key);
  assert.equal(receivedSpace, true); assert.equal(key.defaultPrevented, false);
  assert.equal(camera(), beforeNoMode); assert.equal(canvas.classList.contains('pan-ready'), false);
  assert.equal(h.$('undo').disabled, true);
  assert.deepEqual(await h.download(), bytes);
});

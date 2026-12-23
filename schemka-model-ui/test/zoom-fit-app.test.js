import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, production } from './app-test-fixture.js';
import { createProject, createStore } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile } from '../../schemka-model-io/src/index.js';

const mode = production ? 'production' : 'source';
const box = h => { const [x, y, width, height] = h.$('canvas').getAttribute('viewBox').split(/\s+/).map(Number); return { x, y, width, height }; };

test(`${mode} plus/minus and Ctrl/Meta wheel remain monotonic after fitting a wide view without changing model/history`, async t => {
  const h = await setup(t), store = createStore(createProject('Wide Fit regression'));
  const { viewId } = store.execute({ type: 'createView', name: 'Wide view' }, store.revision).created;
  for (const [name, x] of [['Left', 0], ['Right', 15000]]) {
    store.execute({ type: 'createElementAndOccurrence', viewId, elementType: 'ApplicationComponent', name,
      bounds: { x, y: 100, width: 210, height: 90 } }, store.revision);
  }
  await h.load(serializeProjectFile(store.snapshot)); const bytes = await h.download();
  const controls = [
    direction => h.$(direction === 'in' ? 'zoom-in' : 'zoom-out').click(),
    ...['ctrlKey', 'metaKey'].map(modifier => direction => h.$('canvas').dispatchEvent(new h.window.WheelEvent('wheel', {
      bubbles: true, cancelable: true, [modifier]: true, deltaY: direction === 'in' ? -120 : 120, clientX: 220, clientY: 140,
    }))),
  ];
  for (const zoom of controls) {
    h.$('fit-button').click(); const fitted = box(h), percent = h.$('zoom-percent').value;
    assert.ok(fitted.width > 9000);
    zoom('out'); assert.deepEqual(box(h), fitted, 'An outward step at the limit keeps the fitted region instead of clipping it');
    assert.equal(h.$('zoom-percent').value, percent);
    zoom('in'); const closer = box(h);
    assert.ok(closer.width < fitted.width && closer.width > 9000, 'An inward step follows its factor instead of jumping to the manual maximum');
    assert.ok(Math.abs(closer.height / closer.width - fitted.height / fitted.width) < 1e-12);
    assert.equal(h.$('undo').disabled, true); assert.equal(h.$('redo').disabled, true);
  }
  assert.deepEqual(await h.download(), bytes);
});

test('editable percentage applies the current camera range and leaves model state unchanged', async t => {
  const h = await setup(t), bytes = await h.download(), input = h.$('zoom-percent');
  const history = h.$('history-state').textContent, start = box(h), center = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
  const change = () => input.dispatchEvent(new h.window.Event('change', { bubbles: true }));
  assert.equal(input.getAttribute('aria-label'), 'Масштаб полотна, процентов');
  assert.equal(input.value, '100');
  input.value = '200'; change();
  const doubled = box(h);
  assert.equal(doubled.width, 450); assert.equal(input.value, '200');
  assert.ok(Math.abs(doubled.x + doubled.width / 2 - center.x) < 1e-9);
  assert.ok(Math.abs(doubled.y + doubled.height / 2 - center.y) < 1e-9);
  input.value = '0'; change(); assert.deepEqual(box(h), doubled); assert.equal(input.value, '200');
  assert.match(h.$('status').textContent, /масштаб больше 0/);
  input.value = '300';
  const cancel = new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  input.dispatchEvent(cancel); assert.equal(cancel.defaultPrevented, true); assert.deepEqual(box(h), doubled); assert.equal(input.value, '200');
  input.value = '100000'; change(); assert.equal(box(h).width, 180); assert.equal(input.value, '500');
  input.value = '1'; change(); assert.equal(box(h).width, 9000); assert.equal(input.value, '10');
  h.$('fit-button').click(); assert.equal(input.value, String(Number((90000 / box(h).width).toPrecision(5))));
  h.$('zoom-value').click(); assert.equal(box(h).width, 900); assert.equal(input.value, '100');
  assert.equal(h.$('undo').disabled, true); assert.equal(h.$('redo').disabled, true);
  assert.equal(h.$('history-state').textContent, history); assert.equal(h.$('file-state').dataset.dirty, 'false');
  assert.deepEqual(await h.download(), bytes);
});

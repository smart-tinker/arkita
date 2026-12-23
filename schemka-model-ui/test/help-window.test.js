import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

test('separate Help window renders inert text and preserves the requested topic', async t => {
  const dom = new JSDOM(readFileSync(new URL('../help.html', import.meta.url), 'utf8'), { url: 'https://arkita.invalid/', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  let update, displayed;
  dom.window.arkitaHelp = {
    onState(callback) { update = callback; return () => {}; }, ready() { return Promise.resolve({ status: 'ok' }); },
    displayed(nonce, topic) { displayed = { nonce, topic }; return Promise.resolve({ status: 'ok' }); },
    select() { return Promise.resolve({ status: 'ok' }); }, action() { return Promise.resolve({ status: 'ok' }); }, close() { return Promise.resolve({ status: 'ok' }); },
  };
  vm.runInNewContext(readFileSync(new URL('../src/help-window.js', import.meta.url), 'utf8'), { window: dom.window, document: dom.window.document });
  update({ nonce: 'test-nonce', theme: 'dark', topic: 'extension:guide/intro', topics: [
    { id: 'overview', title: 'Начало', text: 'Справка' }, { id: 'tutorial', title: 'Учебный сценарий', text: 'Шаги' },
    { id: 'extension:guide/intro', title: 'Начать <img>', text: '<script>только текст</script>' },
  ], tutorial: [{ title: 'Добавьте элемент', text: 'Найдите тип.', target: 'palette-search' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(displayed, { nonce: 'test-nonce', topic: 'extension:guide/intro' });
  assert.equal(dom.window.document.documentElement.dataset.theme, 'dark');
  assert.equal(dom.window.document.getElementById('help-window-nav').getAttribute('aria-label'), 'Разделы справки');
  assert.equal(dom.window.document.querySelector('#help-window-nav [aria-current="true"]').dataset.helpTopic, 'extension:guide/intro');
  assert.equal(dom.window.document.getElementById('help-window-status').getAttribute('role'), 'status');
  assert.equal(dom.window.document.getElementById('help-window-heading').textContent, 'Начать <img>');
  assert.equal(dom.window.document.getElementById('help-window-content').textContent, '<script>только текст</script>');
  assert.equal(dom.window.document.querySelector('#help-window-content script'), null);
});

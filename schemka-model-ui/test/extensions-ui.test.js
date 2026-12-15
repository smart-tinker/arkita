import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { installExtensionsUI } from '../src/extensions-ui.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const manifest = { id: 'guide', name: 'Guide', packageVersion: '1.0.0', description: 'Local',
  editor: { min: '0.8.0-alpha.1', maxExclusive: '0.9.0' }, capabilities: ['help.cards'],
  contribution: { cards: [{ id: 'intro', title: 'Start', text: '<script>literal</script>' }] } };
function host() {
  let revision = 0, entries = [], cancelled = false;
  const listeners = new Set(), snapshot = () => ({ status: 'ok', revision: String(revision), entries: structuredClone(entries) });
  const changed = () => { revision++; for (const fn of listeners) fn(); };
  return {
    cancel(value) { cancelled = value; }, get listeners() { return listeners.size; },
    api: { extensionsList: async () => snapshot(),
      extensionsPreview: async () => cancelled ? { status: 'ok', cancelled: true } :
        { status: 'ok', manifest, compatibility: { compatible: true }, token: 'preview', revision: String(revision) },
      extensionsInstall: async token => {
        assert.equal(token, 'preview'); entries = [{ manifest, compatibility: { compatible: true } }]; changed(); return snapshot();
      },
      extensionsRemove: async (id, expected) => {
        assert.equal(id, 'guide'); assert.equal(expected, String(revision)); entries = []; changed(); return snapshot();
      },
      onExtensionsChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    },
  };
}
function windowUI(t, api) {
  const dom = new JSDOM(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), { url: 'https://arkita.invalid/', pretendToBeVisual: true });
  const { window } = dom, { document } = window, $ = id => document.getElementById(id), catalogs = [];
  window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
  installExtensionsUI({ document, window, desktop: api, openDialog: id => $(id).showModal(),
    onCatalog: entries => catalogs.push(structuredClone(entries)), blocked: () => false, status() {} });
  t.after(() => { window.dispatchEvent(new window.Event('pagehide')); dom.window.close(); });
  const click = label => {
    const el = [...$('extensions-dialog').querySelectorAll('button')].find(button => button.textContent === label && !button.disabled);
    assert.ok(el, label); el.click();
  };
  return { $, document, catalogs, click };
}
test('manager confirms or cancels, updates another window, and unsubscribes on close', async t => {
  const h = host(), a = windowUI(t, h.api), b = windowUI(t, h.api);
  await tick(); a.$('extensions-button').click(); assert.equal(a.$('extensions-dialog').open, true);
  h.cancel(true); a.click('Выбрать файл…'); await tick();
  assert.match(a.$('extensions-message').textContent, /отменён/);
  h.cancel(false); a.click('Выбрать файл…'); await tick(); a.click('Отмена'); await tick();
  assert.equal(b.catalogs.at(-1).length, 0);
  a.click('Выбрать файл…'); await tick(); a.click('Установить'); await tick();
  assert.equal(b.catalogs.at(-1)[0].manifest.id, 'guide');
  a.click('Удалить…'); a.click('Отмена'); await tick();
  assert.equal(b.catalogs.at(-1).length, 1);
  a.click('Удалить…'); a.click('Удалить'); await tick();
  assert.equal(b.catalogs.at(-1).length, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { EXTENSION_FILE_LIMIT, readExtension, extensionCompatibility } from '../src/extension.js';

const example = () => ({
  format: 'arkita-extension',
  version: 1,
  id: 'example.view-help',
  packageVersion: '1.0.0',
  name: 'Справка',
  description: 'Локальные карточки.',
  editor: { min: '0.8.0-alpha.2', maxExclusive: '0.9.0-alpha.1' },
  capabilities: ['help.cards'],
  contribution: { type: 'help.cards', cards: [{ id: 'views.overview', title: 'Виды', text: '日本語 😀\n<script>alert(1)</script>' }] },
});
const read = value => readExtension(JSON.stringify(value));
const rejects = (mutate, code) => {
  const value = example();
  mutate(value);
  assert.throws(() => read(value), { code });
};

test('reads a bounded Unicode help pack as inert data', () => {
  const value = read(example());
  assert.equal(value.contribution.cards[0].text, '日本語 😀\n<script>alert(1)</script>');
  assert.deepEqual(extensionCompatibility(value, '0.8.0-alpha.2'), { compatible: true, reason: null });
});

test('rejects malformed, duplicate and unsafe JSON keys and excessive UTF-8 bytes', () => {
  assert.throws(() => readExtension('{'), { code: 'JSON_SYNTAX' });
  assert.throws(() => readExtension('{"id":"a","id":"b"}'), { code: 'DUPLICATE_KEY' });
  assert.throws(() => readExtension('{"__proto__":{}}'), { code: 'UNSAFE_KEY' });
  assert.throws(() => readExtension(null), { code: 'EXTENSION_SCHEMA' });
  assert.throws(() => readExtension('я'.repeat(EXTENSION_FILE_LIMIT / 2 + 1)), { code: 'EXTENSION_SIZE' });
});

test('rejects unknown fields, capabilities and invalid or repeated card IDs', () => {
  rejects(v => { v.extra = true; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.editor.range = '*'; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].url = 'https://example.test'; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.capabilities = ['help.cards', 'model.read']; }, 'EXTENSION_CAPABILITY');
  rejects(v => { v.capabilities = ['help.cards', 'help.cards']; }, 'EXTENSION_CAPABILITY');
  rejects(v => { v.contribution.type = 'automation'; }, 'EXTENSION_CAPABILITY');
  rejects(v => { v.id = 'Example'; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].id = 'a\n'; }, 'EXTENSION_CARD_ID');
  rejects(v => { v.contribution.cards.push({ ...v.contribution.cards[0] }); }, 'EXTENSION_CARD_ID');
});

test('enforces text and card limits without accepting control or broken Unicode', () => {
  rejects(v => { v.contribution.cards = []; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards = Array.from({ length: 101 }, (_, i) => ({ id: 'card' + i, title: 'T', text: 'T' })); }, 'EXTENSION_SCHEMA');
  rejects(v => { v.name = 'x'.repeat(201); }, 'EXTENSION_SCHEMA');
  rejects(v => { v.description = ' '; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].title = 'x'.repeat(161); }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].text = 'x'.repeat(4097); }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].text = '\ud800'; }, 'EXTENSION_SCHEMA');
  rejects(v => { v.contribution.cards[0].text = 'a\u202eb'; }, 'EXTENSION_SCHEMA');
});

test('enforces the byte limit on both text and manifest inputs', () => {
  const raw = JSON.stringify(example());
  const padded = raw + ' '.repeat(EXTENSION_FILE_LIMIT - new TextEncoder().encode(raw).length);
  assert.equal(readExtension(padded).id, 'example.view-help');
  assert.throws(() => readExtension(padded + ' '), { code: 'EXTENSION_SIZE' });
  const value = example();
  value.contribution.cards = Array.from({ length: 20 }, (_, i) => ({ id: 'card' + i, title: 'T', text: 'я'.repeat(2000) }));
  assert.throws(() => extensionCompatibility(value, '0.8.0'), { code: 'EXTENSION_SIZE' });
});

test('compares project versions numerically including prereleases and exclusive upper bound', () => {
  const value = read(example());
  for (const version of ['0.8.0-alpha.2', '0.8.0-alpha.10', '0.8.0-beta.1', '0.8.0-rc.1', '0.8.0', '0.8.1-rc.1']) {
    assert.deepEqual(extensionCompatibility(value, version), { compatible: true, reason: null });
  }
  assert.deepEqual(extensionCompatibility(value, '0.8.0-alpha.1'), { compatible: false, reason: 'EDITOR_TOO_OLD' });
  assert.deepEqual(extensionCompatibility(value, '0.9.0-alpha.1'), { compatible: false, reason: 'EDITOR_TOO_NEW' });
  assert.deepEqual(extensionCompatibility(value, '0.9.0'), { compatible: false, reason: 'EDITOR_TOO_NEW' });
  value.editor.min = '0.8.0-rc.2';
  assert.equal(extensionCompatibility(value, '0.8.0-rc.10').compatible, true);
  assert.equal(extensionCompatibility(value, '0.8.0-rc.1').compatible, false);
});

test('rejects invalid versions, unsafe numbers and reversed or empty intervals', () => {
  rejects(v => { v.version = 2; }, 'EXTENSION_VERSION');
  rejects(v => { v.packageVersion = '1.0.0-rc.0'; }, 'EXTENSION_VERSION');
  rejects(v => { v.editor.min = '0.08.0'; }, 'EXTENSION_VERSION');
  rejects(v => { v.editor.min = '9999999999.0.0'; }, 'EXTENSION_VERSION');
  rejects(v => { v.editor.min = v.editor.maxExclusive; }, 'EXTENSION_VERSION');
  rejects(v => { v.editor.min = '1.0.0'; }, 'EXTENSION_VERSION');
  assert.throws(() => extensionCompatibility(read(example()), 'unknown'), { code: 'EXTENSION_VERSION' });
});

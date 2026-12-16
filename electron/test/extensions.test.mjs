import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createExtensionRegistry, extensionStorage } from '../extensions.mjs';

const manifest = (id = 'guide') => ({
  format: 'arkita-extension', version: 1, id, packageVersion: '1.0.0',
  name: 'Guide', description: 'Local help',
  editor: { min: '0.8.0-alpha.1', maxExclusive: '0.9.0' },
  capabilities: ['help.cards'],
  contribution: { type: 'help.cards', cards: [{ id: 'intro', title: 'Start', text: '<b>Plain</b>' }] }
});
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'arkita-extension-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'guide.json'), storage = extensionStorage(path.join(dir, 'registry'));
  const write = (value = manifest()) => fs.writeFile(file, JSON.stringify(value));
  await write();
  const changes = [];
  let selected = file;
  const registry = createExtensionRegistry({ storage, editorVersion: '0.8.0-alpha.2',
    chooseFile: async () => selected, notify: revision => changes.push(revision) });
  return { registry, storage, file, write, changes, select: value => { selected = value; } };
}
test('preview belongs to one sender and exact bytes; revision prevents stale commits', async t => {
  const f = await fixture(t), a = {}, b = {};
  const first = await f.registry.preview(a), second = await f.registry.preview(b);
  await assert.rejects(f.registry.install(b, first.token), { code: 'EXTENSION_TOKEN' });
  await f.write(manifest('changed'));
  const installed = await f.registry.install(a, first.token);
  assert.deepEqual(installed.entries.map(e => e.manifest.id), ['guide']);
  await assert.rejects(f.registry.install(a, first.token), { code: 'EXTENSION_TOKEN' });
  await assert.rejects(f.registry.install(b, second.token), { code: 'STALE' });
  await assert.rejects(f.registry.remove(a, 'guide', second.revision), { code: 'STALE' });
  assert.equal(f.changes.length, 1);
  const removed = await f.registry.remove(a, 'guide', installed.revision);
  assert.equal(removed.entries.length, 0);
  assert.deepEqual(await f.storage.load(), []);
});
test('cancel, invalid UTF-8, size and incompatible packages do not write', async t => {
  const f = await fixture(t), sender = {};
  f.select(null);
  assert.deepEqual(await f.registry.preview(sender), { cancelled: true });
  f.select(f.file);
  await fs.writeFile(f.file, Buffer.from([0xc3, 0x28]));
  await assert.rejects(f.registry.preview(sender));
  await fs.writeFile(f.file, Buffer.alloc(65537, 32));
  await assert.rejects(f.registry.preview(sender), { code: 'EXTENSION_SIZE' });
  const wrong = manifest(); wrong.editor.min = '0.9.0'; wrong.editor.maxExclusive = '1.0.0';
  await f.write(wrong);
  const preview = await f.registry.preview(sender);
  assert.equal(preview.compatibility.compatible, false);
  assert.equal(preview.token, null);
  assert.equal((await f.registry.list()).entries.length, 0);
  assert.equal(f.changes.length, 0);
});
test('failed persistence leaves the previous catalog and revision intact', async t => {
  const f = await fixture(t);
  const broken = createExtensionRegistry({ storage: { load: () => f.storage.load(),
    save: async () => { throw Error('disk full'); } }, editorVersion: '0.8.0-alpha.2',
    chooseFile: async () => f.file });
  const before = await broken.list(), sender = {}, preview = await broken.preview(sender);
  await assert.rejects(broken.install(sender, preview.token), /disk full/);
  assert.deepEqual(await broken.list(), before);
  assert.deepEqual(await f.storage.load(), []);
});
test('installed entries survive host restart and duplicate IDs cannot install', async t => {
  const f = await fixture(t), sender = {}, p = await f.registry.preview(sender);
  await f.registry.install(sender, p.token);
  const again = await f.registry.preview(sender);
  assert.equal(again.duplicate, true); assert.equal(again.token, null);
  const restarted = createExtensionRegistry({ storage: f.storage, editorVersion: '0.8.0-alpha.2',
    chooseFile: async () => null });
  assert.deepEqual((await restarted.list()).entries.map(e => e.manifest.id), ['guide']);
});

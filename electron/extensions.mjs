import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { EXTENSION_FILE_LIMIT, readExtension, extensionCompatibility } from '../schemka-model-io/src/extension.js';

const MAX_PACKS = 32;
const REGISTRY_LIMIT = 16 * 1024 * 1024;
const error = (code, message) => Object.assign(new Error(message), { code });

export async function readStrictUtf8(file, limit = EXTENSION_FILE_LIMIT) {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw error('EXTENSION_SIZE', 'Файл слишком большой или не является обычным файлом.');
    const bytes = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limit) throw error('EXTENSION_SIZE', 'Файл превышает допустимый размер.');
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length)); }
    catch { throw error('EXTENSION_UTF8', 'Файл не содержит корректный UTF-8.'); }
  } finally { await handle.close(); }
}

export function extensionStorage(root) {
  const file = path.join(root, 'catalog.json');
  return {
    async load() {
      let text;
      try { text = await readStrictUtf8(file, REGISTRY_LIMIT); }
      catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      const values = JSON.parse(text);
      if (!Array.isArray(values) || values.length > MAX_PACKS || values.some(x => typeof x !== 'string'))
        throw error('EXTENSION_REGISTRY', 'Каталог расширений повреждён.');
      return values;
    },
    async save(values) {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      const tmp = path.join(root, randomUUID() + '.tmp');
      try {
        await fs.writeFile(tmp, JSON.stringify(values), { flag: 'wx', mode: 0o600 });
        await fs.rename(tmp, file);
      } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
    },
  };
}

export function createExtensionRegistry({ storage, editorVersion, chooseFile, notify = () => {}, isAlive = () => true }) {
  let entries, revision = randomUUID(), queue = Promise.resolve();
  const previews = new WeakMap(), choosing = new WeakSet();
  const run = action => {
    const result = queue.then(async () => {
      if (!entries) {
        const texts = await storage.load(), seen = new Set();
        if (texts.length > MAX_PACKS) throw error('EXTENSION_REGISTRY', 'Слишком много расширений.');
        entries = texts.map(text => {
          const manifest = readExtension(text), compatibility = extensionCompatibility(manifest, editorVersion);
          if (seen.has(manifest.id)) throw error('EXTENSION_REGISTRY', 'Повторный ID расширения в каталоге.');
          seen.add(manifest.id); return { text, manifest, compatibility };
        });
      }
      return action();
    });
    queue = result.catch(() => {}); return result;
  };
  const snapshot = () => ({ revision, entries: entries.map(({ manifest, compatibility }) => structuredClone({ manifest, compatibility })) });
  const checkRevision = expected => {
    if (expected !== revision) throw error('STALE', 'Каталог изменился. Обновите список и подтвердите действие заново.');
  };
  async function commit(next) {
    await storage.save(next.map(entry => entry.text));
    entries = next; revision = randomUUID();
    try { notify(revision); } catch { /* A closed window cannot undo a committed catalog. */ }
    return snapshot();
  }
  return {
    list: () => run(snapshot),
    async preview(sender) {
      if (choosing.has(sender)) throw error('BUSY', 'Выбор файла уже открыт.');
      previews.delete(sender); choosing.add(sender);
      try {
        const file = await chooseFile(sender);
        if (!file) return { cancelled: true };
        if (!isAlive(sender)) throw error('STALE', 'Окно закрыто.');
        const text = await readStrictUtf8(file), manifest = readExtension(text);
        const compatibility = extensionCompatibility(manifest, editorVersion);
        return await run(() => {
          if (!isAlive(sender)) throw error('STALE', 'Окно закрыто.');
          const duplicate = entries.some(entry => entry.manifest.id === manifest.id);
          const token = compatibility.compatible && !duplicate && entries.length < MAX_PACKS ? randomUUID() : null;
          if (token) previews.set(sender, { token, text, revision });
          return { manifest: structuredClone(manifest), compatibility, duplicate, full: entries.length >= MAX_PACKS, token, revision };
        });
      } finally { choosing.delete(sender); }
    },
    install: (sender, token) => run(async () => {
      if (!isAlive(sender)) throw error('STALE', 'Окно закрыто.');
      const preview = previews.get(sender);
      if (!preview || preview.token !== token) throw error('EXTENSION_TOKEN', 'Предпросмотр недействителен.');
      previews.delete(sender);
      checkRevision(preview.revision);
      const manifest = readExtension(preview.text), compatibility = extensionCompatibility(manifest, editorVersion);
      if (!compatibility.compatible) throw error('EXTENSION_VERSION', 'Версия редактора несовместима.');
      if (entries.some(entry => entry.manifest.id === manifest.id)) throw error('EXTENSION_DUPLICATE', 'ID расширения уже установлен.');
      if (entries.length >= MAX_PACKS) throw error('EXTENSION_SIZE', 'Каталог заполнен.');
      return commit([...entries, { text: preview.text, manifest, compatibility }]);
    }),
    remove: (sender, id, expected) => run(async () => {
      if (!isAlive(sender)) throw error('STALE', 'Окно закрыто.');
      checkRevision(expected);
      if (!entries.some(entry => entry.manifest.id === id)) throw error('STALE', 'Расширение уже удалено.');
      return commit(entries.filter(entry => entry.manifest.id !== id));
    }),
  };
}

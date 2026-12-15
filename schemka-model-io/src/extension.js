import { assertJSON, byteLength, fail, parseJSON, record } from '../../schemka-model-core/src/json.js';

export const EXTENSION_FILE_LIMIT = 64 * 1024;

const versionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-(alpha|beta|rc)\.([1-9]\d{0,8}))?$/;
const idPattern = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const stages = { alpha: 0, beta: 1, rc: 2 };
const unsafeText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

function versionParts(value) {
  const match = typeof value === 'string' && versionPattern.exec(value);
  if (!match || match[0] !== value) fail('EXTENSION_VERSION', 'Некорректная версия Arkita или пакета.');
  // Each numeric component has at most nine digits, so Number comparisons are exact.
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] ? stages[match[4]] : 3, Number(match[5] || 0)];
}

function compareVersions(left, right) {
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

function fields(value, required) {
  try { record(value, required); }
  catch (error) {
    if (error.code !== 'SCHEMA') throw error;
    fail('EXTENSION_SCHEMA', 'Неверные поля пакета: ' + required.join(', ') + '.');
  }
}

function boundedText(value, limit, singleLine = false) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
      unsafeText.test(value) || (singleLine && /[\t\r\n]/u.test(value))) {
    fail('EXTENSION_SCHEMA', 'Некорректный или слишком длинный текст пакета.');
  }
  for (const char of value) {
    const point = char.codePointAt(0);
    if (point >= 0xd800 && point <= 0xdfff) fail('EXTENSION_SCHEMA', 'Некорректный Unicode в тексте пакета.');
  }
}

function validId(value) {
  return typeof value === 'string' && value.length <= 80 && idPattern.exec(value)?.[0] === value;
}

function validate(manifest) {
  assertJSON(manifest);
  fields(manifest, ['format', 'version', 'id', 'packageVersion', 'name', 'description', 'editor', 'capabilities', 'contribution']);
  if (manifest.format !== 'arkita-extension' || manifest.version !== 1) {
    fail('EXTENSION_VERSION', 'Поддерживается только arkita-extension v1.');
  }
  if (!validId(manifest.id)) fail('EXTENSION_SCHEMA', 'Некорректный ID пакета.');
  versionParts(manifest.packageVersion);
  boundedText(manifest.name, 200, true);
  boundedText(manifest.description, 2000);
  fields(manifest.editor, ['min', 'maxExclusive']);
  const min = versionParts(manifest.editor.min), max = versionParts(manifest.editor.maxExclusive);
  if (compareVersions(min, max) >= 0) fail('EXTENSION_VERSION', 'Интервал версий редактора пуст.');
  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length !== 1 ||
      manifest.capabilities[0] !== 'help.cards') {
    fail('EXTENSION_CAPABILITY', 'Разрешена только capability help.cards.');
  }
  fields(manifest.contribution, ['type', 'cards']);
  if (manifest.contribution.type !== 'help.cards') fail('EXTENSION_CAPABILITY', 'Неизвестный тип вклада.');
  const cards = manifest.contribution.cards;
  if (!Array.isArray(cards) || cards.length < 1 || cards.length > 100) {
    fail('EXTENSION_SCHEMA', 'Пакет должен содержать от 1 до 100 карточек.');
  }
  const ids = new Set();
  for (const card of cards) {
    fields(card, ['id', 'title', 'text']);
    if (!validId(card.id) || ids.has(card.id)) fail('EXTENSION_CARD_ID', 'Некорректный или повторный ID карточки.');
    ids.add(card.id);
    boundedText(card.title, 160, true);
    boundedText(card.text, 4096);
  }
  if (byteLength(JSON.stringify(manifest)) > EXTENSION_FILE_LIMIT) fail('EXTENSION_SIZE', 'Пакет расширения превышает 64 KiB.');
  return manifest;
}

export function readExtension(text) {
  if (typeof text !== 'string') fail('EXTENSION_SCHEMA', 'Ожидается текст JSON.');
  if (text.length > EXTENSION_FILE_LIMIT || byteLength(text) > EXTENSION_FILE_LIMIT) {
    fail('EXTENSION_SIZE', 'Пакет расширения превышает 64 KiB.');
  }
  return validate(parseJSON(text));
}

export function extensionCompatibility(manifest, editorVersion) {
  validate(manifest);
  const editor = versionParts(editorVersion);
  if (compareVersions(editor, versionParts(manifest.editor.min)) < 0) {
    return { compatible: false, reason: 'EDITOR_TOO_OLD' };
  }
  if (compareVersions(editor, versionParts(manifest.editor.maxExclusive)) >= 0) {
    return { compatible: false, reason: 'EDITOR_TOO_NEW' };
  }
  return { compatible: true, reason: null };
}

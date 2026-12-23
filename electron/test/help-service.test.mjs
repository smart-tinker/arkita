import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { HELP_URL, createHelpService, helpSnapshot } from '../help-service.mjs';

const snapshot = topic => ({ topic, theme: 'light', topics: [
  { id: 'overview', title: 'Начало', text: 'Одна модель.' }, { id: 'canvas', title: 'Полотно', text: 'Выбор и история.' },
  { id: 'tutorial', title: 'Учебный сценарий', text: 'Шаги.' },
], tutorial: [
  { title: 'Откройте модель', text: 'Создайте новую модель.', target: 'new' }, { title: 'Добавьте элемент', text: 'Найдите тип.', target: 'palette-search' },
  { title: 'Создайте отношение', text: 'Выберите концы.', target: 'smart-link-dialog' }, { title: 'Другой вид', text: 'Создайте вид.', target: 'new-view' },
  { title: 'История', text: 'Отмените действие.', target: 'undo' }, { title: 'Файл', text: 'Сохраните файл.', target: 'file-button' },
] });
const owner = () => {
  const messages = [], webContents = { send: (...args) => messages.push(args) };
  return { messages, window: { isDestroyed: () => false, getBounds: () => ({ x: 0, y: 0, width: 1100, height: 800 }), webContents } };
};
function fixture(timeout = 5000) {
  const windows = [], screen = { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1280, height: 900 } }] };
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.dead = false; this.visible = false; windows.push(this);
      this.webContents = new EventEmitter(); this.webContents.mainFrame = { url: HELP_URL }; this.webContents.sent = [];
      this.webContents.send = (...args) => this.webContents.sent.push(args); this.webContents.setWindowOpenHandler = handler => { this.webContents.openHandler = handler; };
    }
    loadURL(url) { this.url = url; return Promise.resolve(); }
    isDestroyed() { return this.dead; } isVisible() { return this.visible; } show() { this.visible = true; } focus() {}
    close() { this.destroy(); } destroy() { if (!this.dead) { this.dead = true; this.emit('closed'); } }
  }
  return { windows, service: createHelpService({ BrowserWindow: Window, screen, session: {}, root: '/app', timeout }) };
}
const eventFor = child => ({ sender: child.webContents, senderFrame: child.webContents.mainFrame });

test('Help child opens only after the requested article is displayed and routes tutorial commands to its owner', async () => {
  const { windows, service } = fixture(), record = owner(), request = service.open(record, snapshot('canvas'));
  await new Promise(resolve => setImmediate(resolve));
  const child = windows[0]; assert.equal(child.url, HELP_URL); assert.equal(child.visible, false);
  assert.equal(child.options.parent, record.window); assert.equal(child.options.webPreferences.nodeIntegration, false);
  assert.equal(child.options.webPreferences.contextIsolation, true); assert.equal(child.options.webPreferences.sandbox, true);
  assert.deepEqual(child.webContents.openHandler(), { action: 'deny' });
  let navigationCancelled = false; child.webContents.emit('will-navigate', { preventDefault() { navigationCancelled = true; } });
  assert.equal(navigationCancelled, true);
  assert.equal(service.ready(eventFor(child)).status, 'ok');
  const state = child.webContents.sent.find(([channel]) => channel === 'schemka:help-state')[1];
  assert.equal(state.topic, 'canvas');
  assert.equal((await service.displayed(eventFor(child), { nonce: state.nonce, topic: 'overview' })).status, 'stale');
  assert.deepEqual(await service.displayed(eventFor(child), { nonce: state.nonce, topic: 'canvas' }), { status: 'ok' });
  assert.deepEqual(await request, { status: 'ok' }); assert.equal(child.visible, true);
  assert.equal(service.select(eventFor(child), { nonce: state.nonce, topic: 'tutorial' }).status, 'ok');
  assert.deepEqual(record.messages.at(-1), ['schemka:help-topic', 'tutorial']);
  assert.equal(service.action(eventFor(child), { nonce: state.nonce, target: 'palette-search' }).status, 'ok');
  assert.deepEqual(record.messages.slice(-2), [['schemka:help-action', 'palette-search'], ['schemka:help-closed']]); assert.equal(child.isDestroyed(), true);
});

test('Help snapshot rejects model fields and an unacknowledged viewer times out for fallback', async () => {
  const source = snapshot('canvas'); assert.throws(() => helpSnapshot({ ...source, projectName: 'Model' }), { code: 'HELP_STATE' });
  const { windows, service } = fixture(100), record = owner(), request = service.open(record, source);
  await new Promise(resolve => setImmediate(resolve));
  const child = windows[0]; service.ready(eventFor(child));
  const state = child.webContents.sent.find(([channel]) => channel === 'schemka:help-state')[1];
  await assert.rejects(request, { code: 'HELP_TIMEOUT' });
  assert.equal(child.isDestroyed(), true);
  assert.throws(() => service.displayed(eventFor(child), { nonce: state.nonce, topic: state.topic }), { code: 'IPC_SENDER' });
  assert.ok(record.messages.some(([channel]) => channel === 'schemka:help-closed'));
});

test('reopening Help replaces the pending article and rejects its late acknowledgement', async () => {
  const { windows, service } = fixture(), record = owner();
  const first = service.open(record, snapshot('canvas'));
  await new Promise(resolve => setImmediate(resolve));
  const child = windows[0]; service.ready(eventFor(child));
  const firstState = child.webContents.sent.find(([channel]) => channel === 'schemka:help-state')[1];
  const rejected = assert.rejects(first, { code: 'HELP_STALE' });
  const second = service.open(record, snapshot('overview'));
  await rejected;
  const states = child.webContents.sent.filter(([channel]) => channel === 'schemka:help-state').map(([, state]) => state);
  const current = states.at(-1);
  assert.equal(windows.length, 1); assert.notEqual(current.nonce, firstState.nonce);
  assert.equal(service.displayed(eventFor(child), { nonce: firstState.nonce, topic: 'canvas' }).status, 'stale');
  assert.equal(service.displayed(eventFor(child), { nonce: current.nonce, topic: 'canvas' }).status, 'stale');
  assert.deepEqual(await service.displayed(eventFor(child), { nonce: current.nonce, topic: 'overview' }), { status: 'ok' });
  assert.deepEqual(await second, { status: 'ok' });
});

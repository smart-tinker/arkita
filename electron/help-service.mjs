import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { visibleWindowBounds } from './window-bounds.mjs';

export const HELP_URL = 'schemka://app/schemka-model-ui/help.html';
const targets = new Set(['new', 'palette-search', 'smart-link-dialog', 'new-view', 'undo', 'file-button']);
const fail = (code, message) => { throw Object.assign(Error(message), { code }); };
const plain = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function helpSnapshot(input) {
  if (!exact(input, ['topic', 'theme', 'topics', 'tutorial']) || !['light', 'dark'].includes(input.theme) ||
      !Array.isArray(input.topics) || input.topics.length < 1 || input.topics.length > 1024 ||
      !Array.isArray(input.tutorial) || input.tutorial.length !== 6) fail('HELP_STATE', 'Некорректное содержание справки.');
  const ids = new Set();
  const topics = input.topics.map(item => {
    if (!exact(item, ['id', 'title', 'text']) || !plain(item.id, 128) || !/^[a-z][a-z0-9:/._-]*$/.test(item.id) ||
        !plain(item.title, 256) || !plain(item.text, 8192) || ids.has(item.id)) fail('HELP_STATE', 'Некорректная статья справки.');
    ids.add(item.id); return { id: item.id, title: item.title, text: item.text };
  });
  if (!ids.has('overview') || !ids.has(input.topic)) fail('HELP_STATE', 'Запрошенный раздел справки недоступен.');
  const tutorial = input.tutorial.map(item => {
    if (!exact(item, ['title', 'text', 'target']) || !plain(item.title, 256) || !plain(item.text, 2048) || !targets.has(item.target))
      fail('HELP_STATE', 'Некорректный учебный шаг.');
    return { title: item.title, text: item.text, target: item.target };
  });
  const snapshot = { topic: input.topic, theme: input.theme, topics, tutorial };
  if (Buffer.byteLength(JSON.stringify(snapshot)) > 1024 * 1024) fail('HELP_STATE', 'Содержание справки слишком велико.');
  return snapshot;
}

export function createHelpService({ BrowserWindow, screen, session, root, timeout = 5000 }) {
  const owners = new Map();
  function child(event) {
    return [...owners.values()].find(state => !state.window.isDestroyed() && event.sender === state.window.webContents &&
      event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === HELP_URL);
  }
  function settle(state, error = null, value = null) {
    const pending = state.pending; if (!pending) return false;
    state.pending = null; clearTimeout(pending.timer);
    if (error) pending.reject(error); else pending.resolve(value);
    return true;
  }
  function closeState(state, notify = true) {
    state.notify = notify;
    if (owners.get(state.owner) === state) owners.delete(state.owner);
    if (!state.window.isDestroyed()) state.window.destroy();
  }
  function sendState(state) {
    if (state.ready && state.loaded && state.pending && !state.window.isDestroyed()) state.window.webContents.send('schemka:help-state', state.snapshot);
  }
  function create(record) {
    const parent = record.window.getBounds();
    const bounds = visibleWindowBounds({ x: parent.x + 40, y: parent.y + 40, width: 920, height: 700 }, screen.getAllDisplays(),
      { width: 920, height: 700, minWidth: 560, minHeight: 420, maxWidth: 1600, maxHeight: 1200 });
    const window = new BrowserWindow({ ...bounds, minWidth: Math.min(560, bounds.width), minHeight: Math.min(420, bounds.height),
      title: 'Arkita — Справка', parent: record.window, show: false,
      webPreferences: { session, preload: path.join(root, 'electron/preload-help.cjs'), nodeIntegration: false, contextIsolation: true,
        sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false } });
    const state = { owner: record, window, ready: false, loaded: false, snapshot: null, pending: null, notify: true };
    owners.set(record, state);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const name of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) window.webContents.on(name, event => event.preventDefault());
    window.once('closed', () => {
      if (owners.get(record) === state) owners.delete(record);
      settle(state, Object.assign(Error('Окно справки закрыто.'), { code: 'HELP_CLOSED' }));
      if (state.notify && !record.window.isDestroyed()) record.window.webContents.send('schemka:help-closed');
    });
    state.loading = Promise.resolve().then(() => window.loadURL(HELP_URL)).then(() => { state.loaded = true; sendState(state); }).catch(() => {
      settle(state, Object.assign(Error('Не удалось загрузить окно справки.'), { code: 'HELP_LOAD' })); closeState(state, true);
    });
    return state;
  }
  function request(state, input) {
    const snapshot = helpSnapshot(input);
    settle(state, Object.assign(Error('Запрос справки заменён.'), { code: 'HELP_STALE' }));
    snapshot.nonce = randomUUID(); state.snapshot = snapshot;
    return new Promise((resolve, reject) => {
      const pending = { nonce: snapshot.nonce, topic: snapshot.topic, resolve, reject, timer: null };
      pending.timer = setTimeout(() => {
        if (state.pending !== pending) return;
        settle(state, Object.assign(Error('Окно справки не подтвердило показ.'), { code: 'HELP_TIMEOUT' })); closeState(state, true);
      }, timeout);
      state.pending = pending; sendState(state);
    });
  }
  function open(record, snapshot) {
    if (record.window.isDestroyed()) fail('HELP_CLOSED', 'Окно Arkita закрыто.');
    return request(owners.get(record) || create(record), snapshot);
  }
  function publish(record, snapshot) {
    const state = owners.get(record); return state ? request(state, snapshot) : Promise.resolve({ status: 'closed' });
  }
  function ready(event) {
    const state = child(event); if (!state) fail('IPC_SENDER', 'Недопустимое окно справки.');
    state.ready = true; sendState(state); return { status: 'ok' };
  }
  function displayed(event, data) {
    const state = child(event); if (!state) fail('IPC_SENDER', 'Недопустимое окно справки.');
    const pending = state.pending;
    if (!exact(data, ['nonce', 'topic']) || !pending || data.nonce !== pending.nonce || data.topic !== pending.topic) return { status: 'stale' };
    try {
      state.window.show(); state.window.focus();
      if (!state.window.isVisible()) throw Error('Не удалось показать окно справки.');
    } catch {
      const error = Object.assign(Error('Не удалось показать окно справки.'), { code: 'HELP_DISPLAY' });
      settle(state, error); closeState(state, true); throw error;
    }
    settle(state, null, { status: 'ok' }); return { status: 'ok' };
  }
  function select(event, data) {
    const state = child(event); if (!state) fail('IPC_SENDER', 'Недопустимое окно справки.');
    if (!exact(data, ['nonce', 'topic']) || data.nonce !== state.snapshot?.nonce || !state.snapshot.topics.some(topic => topic.id === data.topic)) return { status: 'stale' };
    state.snapshot.topic = data.topic;
    if (!state.owner.window.isDestroyed()) state.owner.window.webContents.send('schemka:help-topic', data.topic);
    return { status: 'ok' };
  }
  function action(event, data) {
    const state = child(event); if (!state) fail('IPC_SENDER', 'Недопустимое окно справки.');
    if (!exact(data, ['nonce', 'target']) || data.nonce !== state.snapshot?.nonce ||
        !state.snapshot.tutorial.some(step => step.target === data.target) || !targets.has(data.target)) fail('HELP_STALE', 'Учебная команда больше не доступна.');
    if (!state.owner.window.isDestroyed()) state.owner.window.webContents.send('schemka:help-action', data.target);
    closeState(state, true); return { status: 'ok' };
  }
  function closeChild(event) {
    const state = child(event); if (!state) fail('IPC_SENDER', 'Недопустимое окно справки.');
    closeState(state, true); return { status: 'ok' };
  }
  function close(record) {
    const state = owners.get(record); if (!state) return { status: 'closed' };
    closeState(state, true); return { status: 'ok' };
  }
  function closed(record) { const state = owners.get(record); if (state) closeState(state, false); }
  return { open, publish, ready, displayed, select, action, closeChild, close, closed };
}

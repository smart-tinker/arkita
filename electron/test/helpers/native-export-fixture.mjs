import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { APP_URL } from '../../boundary.mjs';
import { createFileService } from '../../file-service.mjs';
import { readNativeDirectory } from '../../native-directory.mjs';
import { createDemo } from '../../../schemka-model-ui/src/demo.js';
import { createController } from '../../../schemka-model-ui/src/controller.js';
import { createProjectSession } from '../../../schemka-model-ui/src/project-session.js';
import { installFileActions } from '../../../schemka-model-ui/src/file-actions.js';
import { createStore } from '../../../schemka-model-core/src/index.js';
import { viewpointDefinition, viewpointId } from '../../../schemka-model-core/fixtures/viewpoint-project.js';
import { profileDefinition, profileId } from '../../../schemka-model-core/fixtures/customization-project.js';
import { fixtureId } from '../../../schemka-model-core/fixtures/relationship-project.js';

async function fixture(t, options = {}) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'schemka-native-export-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const nativeWindow = { isDestroyed: () => false, webContents: { mainFrame: { url: APP_URL } } };
  const event = { sender: nativeWindow.webContents, senderFrame: nativeWindow.webContents.mainFrame };
  let directory = parent, destination, picker = async () => ({ canceled: destination === null, filePath: destination });
  const replies = [], errors = [], messages = []; let messageResponse = 0;
  const service = createFileService({ window: nativeWindow, dialog: {
    showOpenDialog: async () => ({ canceled: false, filePaths: [directory] }),
    showSaveDialog: (...args) => picker(...args), showMessageBox: async (...args) => { messages.push(args); return { response: messageResponse }; }, showErrorBox: (...args) => errors.push(args),
  }, ...options });
  const desktop = Object.fromEntries(['saveDirectory', 'saveProject', 'saveCurrentProject', 'openProject', 'documentChanged', 'prepareReportExport', 'completeReportExport', 'cancelReportExport'].map(method => [method, async (...args) => {
    const result = await service[method === 'openProject' ? 'open' : method](event, ...args); replies.push({ method, args, result }); return result;
  }]));
  class Element {
    constructor() { this.listeners = {}; this.dataset = {}; this.value = ''; this.files = []; this.open = false; this.textContent = ''; }
    setAttribute(name, value) { this[name] = value; }
    focus() {}
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    async event(name) { for (const fn of this.listeners[name] || []) await fn({ target: this }); }
    close() { this.open = false; for (const fn of this.listeners.close || []) fn(); }
  }
  const elements = new Map(), statuses = [];
  const document = { addEventListener() {}, getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); } };
  const state = createDemo().snapshot;
  state.viewpoints = [{ id: viewpointId, ...viewpointDefinition() }];
  state.customizationProfiles = [{ id: profileId, ...profileDefinition() }];
  state.junctions.push({ id: fixtureId('jct', 1), type: 'AndJunction', name: 'Synthetic junction', documentation: '', properties: [] });
  const $ = id => document.getElementById(id), model = createController(createStore(state)), session = createProjectSession(model.store);
  const window = { schemkaDesktop: desktop, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {} };
  const actions = installFileActions({ document, window, model, session, inline: { generation: 0, cancel() {} }, cancelGesture() {},
    render() { actions.refresh(); }, status: text => statuses.push(text), openDialog: id => { $(id).open = true; }, afterLoad: () => model.afterLoad() });
  actions.refresh(); await $('file-button').event('click'); await $('desktop-save-directory').event('click');
  const saved = replies.find(item => item.method === 'saveDirectory').result;
  assert.equal(saved.status, 'saved'); assert.equal(replies.at(-1).result.status, 'bound');
  const root = path.join(parent, saved.name), opened = await readNativeDirectory(root);
  return { parent, root, service, event, model, session, actions, $, statuses, replies, errors, messages, opened,
    saveAt(value) { destination = value; }, openAt(value) { directory = value; }, picker(value) { picker = value; }, messageResponse(value) { messageResponse = value; } };
}

async function unchanged(f, before, state = f.opened.bytes) {
  for (const file of before) assert.deepEqual(await fs.readFile(path.join(f.root, file.path)), Buffer.from(file.content), file.path);
  const reopened = await readNativeDirectory(f.root);
  assert.deepEqual(reopened.bytes, state, 'real native reopen preserves complete model and IDs');
  assert.deepEqual(reopened.snapshot.files, before, 'no native records added or removed');
  assert.equal(f.service.busy, false); assert.deepEqual(f.errors, []);
}

export { fixture, unchanged };

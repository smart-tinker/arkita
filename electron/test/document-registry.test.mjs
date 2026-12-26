import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createDocumentRegistry, launchFiles } from '../document-registry.mjs';
import { createFileService, prepareFileOpen } from '../file-service.mjs';
import { atomicWrite } from '../project-files.mjs';
import { APP_URL } from '../boundary.mjs';
import { createProject } from '../../schemka-model-core/src/index.js';
import { serializeProjectFile } from '../../schemka-model-io/src/project-file.js';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function window() {
  const result = new EventEmitter(); result.webContents = { mainFrame: { url: APP_URL } }; result.focused = 0;
  result.isDestroyed = () => Boolean(result.closed); result.isMinimized = () => false; result.show = () => {}; result.focus = () => result.focused++;
  return result;
}
async function fixture(t, options = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'arkita-documents-'))); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const picks = [], messages = [];
  let registry, messageChoice = 0, savePath = null, nextCreate = null;
  const dialog = {
    showOpenDialog: async () => picks.shift(),
    showSaveDialog: async () => ({ canceled: !savePath, filePath: savePath }),
    showMessageBox: async (...args) => { messages.push(args); return { response: await (typeof messageChoice === 'function' ? messageChoice(...args) : messageChoice) }; },
    showErrorBox() {},
  };
  async function create(initial) {
    const record = { window: window(), initial, git: { busy: false }, openBusy: false };
    record.files = createFileService({ window: record.window, dialog, assertDestination: file => registry.assertAvailable(file, record),
      ...(options.recoverFile ? { recoverFile: options.recoverFile } : {}) });
    registry.register(record);
    const gate = nextCreate; nextCreate = null;
    if (gate) { gate.entered.resolve(record); await gate.release.promise; }
    return record;
  }
  const readFile = options.parentlessPrepare ? (selected, settings = {}) => prepareFileOpen(selected, { dialog, ...settings }) : undefined;
  registry = createDocumentRegistry({ create, dialog, readFile });
  async function write(name, state = createProject('Same name')) { const file = path.join(root, name); await fs.writeFile(file, serializeProjectFile(state)); return file; }
  return {
    root, registry, picks, create, write, messages,
    chooseMessage(value) { messageChoice = value; },
    saveAt(value) { savePath = value; },
    holdNextCreate() { const gate = { entered: deferred(), release: deferred() }; nextCreate = gate; return gate; },
  };
}
test('OS argv preserves spaces/cyrillic as one path and ignores switches and unrelated files', () => {
  const cwd = path.resolve('selected'), model = path.join(cwd, 'Моя модель.arkita');
  assert.deepEqual(launchFiles(['Arkita.exe', model, '--debug', path.join(cwd, 'readme.txt'), 'relative.arkita'], cwd), [model, path.join(cwd, 'relative.arkita')]);
});
test('equivalent paths/inodes focus the existing document while equal names and IDs in distinct files remain isolated', async t => {
  const f = await fixture(t), model = createProject('Same'), a = await f.write('Моя модель.arkita', model), b = await f.write('Other.arkita', model);
  assert.equal((await f.registry.open(a)).status, 'opened-window'); const first = f.registry.records[0];
  assert.equal((await f.registry.open(path.join(f.root, '.', 'Моя модель.arkita'))).status, 'focused');
  const link = path.join(f.root, 'hardlink.arkita'); await fs.link(a, link);
  assert.equal((await f.registry.open(link)).status, 'focused'); assert.equal(f.registry.records.length, 1);
  await fs.unlink(link); assert.equal((await f.registry.open(b)).status, 'opened-window');
  assert.equal(f.registry.records.length, 2); assert.notEqual(first.files, f.registry.records[1].files);
  const event = { sender: first.window.webContents, senderFrame: first.window.webContents.mainFrame };
  assert.equal(f.registry.resolve(event), first); assert.equal(f.registry.resolve({ ...event, senderFrame: { url: APP_URL } }), undefined);
  await assert.rejects(f.registry.assertAvailable(a, f.registry.records[1]), error => error.code === 'DOCUMENT_OPEN');
  await f.registry.assertAvailable(a, first);
  first.window.closed = true; first.window.emit('closed'); assert.equal(f.registry.records.length, 1);
  assert.equal((await f.registry.open(a)).status, 'opened-window');
});
test('invalid files and cancelled pick do not create windows; queued duplicate opens never create two writers', async t => {
  const f = await fixture(t), current = await f.create({ kind: 'new' }), good = await f.write('good.arkita'), bad = path.join(f.root, 'bad.arkita');
  await fs.writeFile(bad, '{broken'); await assert.rejects(f.registry.open(bad)); assert.equal(f.registry.records.length, 1);
  f.picks.push({ canceled: true }); assert.equal((await f.registry.pick(current)).status, 'cancelled');
  const results = await Promise.all([f.registry.open(good), f.registry.open(good)]);
  assert.deepEqual(results.map(result => result.status), ['opened-window', 'focused']); assert.equal(f.registry.records.length, 2);
});
test('a native picker remains owned by its original window and a busy document blocks overlapping native work', async t => {
  const f = await fixture(t), a = await f.create({ kind: 'new' }), b = await f.create({ kind: 'new' });
  a.git.busy = true; assert.equal((await f.registry.pick(a)).code, 'FILE_BUSY'); assert.equal((await f.registry.pick(b)).code, 'FILE_BUSY'); a.git.busy = false;
  const request = deferred(); f.picks.push(request.promise); const opened = f.registry.pick(a);
  assert.equal(a.openBusy, true); assert.equal((await f.registry.pick(b)).code, 'FILE_BUSY');
  request.resolve({ canceled: true }); assert.equal((await opened).status, 'cancelled'); assert.equal(a.openBusy, false);
});

const writeFailure = () => Object.assign(Error('synthetic interrupted save'), { code: 'EIO' });
async function interrupted(target, bytes, missing = false) {
  let failure, fired = false;
  const io = { ...fs,
    rename: async (from, to) => {
      if (!missing && from === target && !fired) { fired = true; throw writeFailure(); }
      return fs.rename(from, to);
    },
    link: async (from, to) => {
      if (missing && to === target && !fired) { fired = true; throw writeFailure(); }
      return fs.link(from, to);
    },
  };
  await assert.rejects(atomicWrite(target, bytes, io), error => { failure = error; return error.recoveryRequired === true; });
  assert.equal(fired, true);
  assert.ok(failure.recoveryMarkerPath);
  return failure;
}
function eventFor(record) { return { sender: record.window.webContents, senderFrame: record.window.webContents.mainFrame }; }
async function bindInitial(record) {
  const token = randomUUID(), next = randomUUID(), event = eventFor(record);
  const opened = await record.files.openPrepared(event, record.initial.prepared, token, record.initial.kind);
  assert.equal(opened.status, 'opened');
  const ack = record.files.documentChanged(event, token, next, opened.candidate);
  assert.equal(ack.status, 'bound');
  record.token = next;
  return event;
}
async function saveAs(f, record, target) {
  f.saveAt(target);
  const bytes = serializeProjectFile(createProject('Saved as target'));
  const result = await record.files.saveProject(eventFor(record), bytes, record.token);
  assert.equal(result.status, 'saved');
  const ack = record.files.documentChanged(eventFor(record), record.token, record.token, result.candidate);
  assert.equal(ack.status, 'bound');
  return bytes;
}

test('recovery refuses mutation when a hard-link alias is owned by an open model', async t => {
  const f = await fixture(t), before = createProject('Before recovery'), after = structuredClone(before);
  after.project.name = 'After recovery';
  const ownerPath = await f.write('owner-hardlink.arkita', before);
  await f.registry.open(ownerPath); const owner = f.registry.records[0]; await bindInitial(owner);
  const target = path.join(f.root, 'target.arkita'), afterBytes = serializeProjectFile(after);
  const interruptedSave = await interrupted(target, afterBytes, true);
  const marker = await fs.readFile(interruptedSave.recoveryMarkerPath), journal = await fs.readFile(path.join(interruptedSave.transactionPath, 'journal.json'));
  await assert.rejects(fs.lstat(target), { code: 'ENOENT' });
  await fs.link(ownerPath, target);
  const ownerIdentity = await fs.stat(ownerPath, { bigint: true }), targetIdentity = await fs.stat(target, { bigint: true });
  assert.equal(ownerIdentity.dev, targetIdentity.dev); assert.equal(ownerIdentity.ino, targetIdentity.ino);
  assert.equal(targetIdentity.nlink, 2n);
  const ownerBytes = Buffer.from(serializeProjectFile(before));
  assert.deepEqual(await fs.readFile(ownerPath), ownerBytes);
  assert.deepEqual(await fs.readFile(target), ownerBytes);

  const requesterPath = await f.write('requester.arkita'), requesterBytes = await fs.readFile(requesterPath);
  await f.registry.open(requesterPath); const requester = f.registry.records[1];
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] }); f.chooseMessage(2);
  const result = await f.registry.pick(requester);
  assert.equal(result.status, 'focused'); assert.equal(f.registry.records.length, 2);
  assert.ok(owner.window.focused >= 2); assert.equal(f.messages.length, 0);
  assert.deepEqual(await fs.readFile(ownerPath), ownerBytes);
  assert.deepEqual(await fs.readFile(target), ownerBytes);
  assert.deepEqual(await fs.readFile(requesterPath), requesterBytes);
  assert.deepEqual(await fs.readFile(interruptedSave.recoveryMarkerPath), marker);
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'after.bin')), Buffer.from(afterBytes));
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'journal.json')), journal);
});
test('recovery refuses a target contained by an open native model directory', async t => {
  const f = await fixture(t), before = createProject('Directory model'), after = structuredClone(before);
  after.project.name = 'Recovered directory model';
  const target = await f.write('schemka.json', before), interruptedSave = await interrupted(target, serializeProjectFile(after));
  const marker = await fs.readFile(interruptedSave.recoveryMarkerPath);
  const owner = await f.create({ kind: 'directory', location: { path: f.root } }), requester = await f.create({ kind: 'new' });
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] }); f.chooseMessage(2);
  const result = await f.registry.pick(requester);
  assert.equal(result.status, 'focused'); assert.equal(f.registry.records.length, 2);
  assert.ok(owner.window.focused >= 1); assert.equal(f.messages.length, 0);
  assert.deepEqual(await fs.readFile(target), Buffer.from(serializeProjectFile(before)));
  assert.deepEqual(await fs.readFile(interruptedSave.recoveryMarkerPath), marker);
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'after.bin')), Buffer.from(serializeProjectFile(after)));
});

test('recovery resolves the current owner after Save As before changing its target', async t => {
  const f = await fixture(t), before = createProject('Before recovery'), after = structuredClone(before);
  after.project.name = 'After recovery';
  const source = await f.write('owner-source.arkita', before), requesterPath = await f.write('requester.arkita'), requesterBytes = await fs.readFile(requesterPath);
  await f.registry.open(source); const owner = f.registry.records[0]; await bindInitial(owner);
  const target = path.join(f.root, 'saved-target.arkita'), savedBytes = await saveAs(f, owner, target);
  assert.equal(owner.files.location.path, target);
  const interruptedSave = await interrupted(target, serializeProjectFile(after)), marker = await fs.readFile(interruptedSave.recoveryMarkerPath);
  await f.registry.open(requesterPath); const requester = f.registry.records[1];
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] }); f.chooseMessage(2);
  const result = await f.registry.pick(requester);
  assert.equal(result.status, 'focused'); assert.equal(f.registry.records.length, 2);
  assert.ok(owner.window.focused >= 2); assert.equal(f.messages.length, 0);
  assert.deepEqual(await fs.readFile(target), Buffer.from(savedBytes));
  assert.deepEqual(await fs.readFile(requesterPath), requesterBytes);
  assert.deepEqual(await fs.readFile(interruptedSave.recoveryMarkerPath), marker);
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'before.bin')), Buffer.from(savedBytes));
});

test('missing-target recovery holds ownership through delayed registration and a concurrent direct open', async t => {
  const f = await fixture(t), requesterPath = await f.write('requester.arkita'), requesterBytes = await fs.readFile(requesterPath);
  await f.registry.open(requesterPath); const requester = f.registry.records[0];
  const target = path.join(f.root, 'new-model.arkita'), afterBytes = serializeProjectFile(createProject('Recovered new model'));
  const interruptedSave = await interrupted(target, afterBytes, true);
  await assert.rejects(fs.lstat(target), { code: 'ENOENT' });
  const marker = await fs.readFile(interruptedSave.recoveryMarkerPath), journal = await fs.readFile(path.join(interruptedSave.transactionPath, 'journal.json')), gate = f.holdNextCreate();
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] });
  f.chooseMessage((_window, options) => { assert.deepEqual(options.buttons, ['Отмена', 'Завершить сохранение']); return 1; });
  const selecting = f.registry.pick(requester), created = await gate.entered.promise;
  assert.equal(created.initial.location.path, target);
  assert.deepEqual(await fs.readFile(target), Buffer.from(afterBytes));
  const ownerCount = () => f.registry.records.filter(record => record.files.location?.path === target || record.initial?.location?.path === target).length;
  assert.equal(ownerCount(), 1);
  let directSettled = false;
  const direct = f.registry.open(target, 'file', requester).then(result => { directSettled = true; return result; });
  await Promise.resolve(); assert.equal(directSettled, false);
  gate.release.resolve();
  assert.equal((await selecting).status, 'opened-window');
  assert.equal((await direct).status, 'focused');
  assert.equal(f.registry.records.length, 2); assert.equal(ownerCount(), 1);
  assert.deepEqual(await fs.readFile(target), Buffer.from(afterBytes));
  assert.deepEqual(await fs.readFile(requesterPath), requesterBytes);
  await assert.rejects(fs.lstat(interruptedSave.recoveryMarkerPath), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'after.bin')), Buffer.from(afterBytes));
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'journal.json')), journal);
});

for (const outcome of ['cancel', 'stale', 'failure']) test(`recovery reservation is released after ${outcome}`, async t => {
  let failures = 0, wrongTarget = null;
  const f = await fixture(t, outcome === 'failure' ? { recoverFile: async (_marker, _side, _io, options) => {
    failures++; await options.validateTarget(wrongTarget);
  } } : {});
  wrongTarget = path.join(f.root, 'different-target.arkita');
  const before = createProject('Before recovery'), after = structuredClone(before); after.project.name = 'After recovery';
  const target = await f.write('target.arkita', before), interruptedSave = await interrupted(target, serializeProjectFile(after));
  const marker = await fs.readFile(interruptedSave.recoveryMarkerPath);
  const requesterPath = await f.write('requester.arkita'), requesterBytes = await fs.readFile(requesterPath); await f.registry.open(requesterPath); const requester = f.registry.records[0];
  const event = outcome === 'stale' ? await bindInitial(requester) : eventFor(requester);
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] });
  let result;
  if (outcome === 'stale') {
    const shown = deferred(), finish = deferred();
    f.chooseMessage(async () => { shown.resolve(); return finish.promise; });
    const pending = f.registry.pick(requester); await shown.promise;
    assert.equal(requester.files.documentChanged(event, requester.token, randomUUID()).status, 'detached');
    finish.resolve(2); result = await pending;
    assert.equal(result.code, 'DIRECTORY_SESSION');
  } else {
    f.chooseMessage(outcome === 'cancel' ? 0 : 2);
    result = await f.registry.pick(requester);
    if (outcome === 'cancel') assert.equal(result.status, 'cancelled');
    else { assert.equal(result.code, 'FILE_CHANGED'); assert.equal(failures, 1); }
  }
  assert.deepEqual(await fs.readFile(target), Buffer.from(serializeProjectFile(before)));
  assert.deepEqual(await fs.readFile(requesterPath), requesterBytes);
  assert.deepEqual(await fs.readFile(interruptedSave.recoveryMarkerPath), marker);
  await f.registry.assertAvailable(target, requester);
  if (outcome !== 'failure') {
    f.chooseMessage(2);
    assert.equal((await f.registry.open(target, 'file', requester)).status, 'opened-window');
    assert.deepEqual(await fs.readFile(target), Buffer.from(serializeProjectFile(after)));
  }
});


test('parentless launch adapter, requester JSON open and target recovery keep a single owner', async t => {
  const f = await fixture(t, { parentlessPrepare: true });
  const launchPath = await f.write('launcher.arkita', createProject('Launcher model'));
  assert.equal((await f.registry.open(launchPath, 'file', null)).status, 'opened-window');
  const launcher = f.registry.records[0];
  const jsonPath = await f.write('requester.json', createProject('JSON requester'));
  assert.equal((await f.registry.open(jsonPath, 'file', launcher)).status, 'opened-window');
  const requester = f.registry.records[1];
  assert.equal(requester.initial.location.path, jsonPath);

  const before = createProject('Before recovery'), after = structuredClone(before);
  after.project.name = 'After recovery';
  const target = await f.write('target.arkita', before), beforeBytes = Buffer.from(serializeProjectFile(before)), afterBytes = serializeProjectFile(after);
  const interruptedSave = await interrupted(target, afterBytes);
  const marker = await fs.readFile(interruptedSave.recoveryMarkerPath);
  const journalPath = path.join(interruptedSave.transactionPath, 'journal.json'), journal = await fs.readFile(journalPath);
  assert.deepEqual(await fs.readFile(target), beforeBytes, 'the failed save leaves the original .arkita bytes in place');
  const shown = deferred(), choose = deferred();
  let recoveryOptions;
  f.chooseMessage((...args) => {
    assert.equal(args.length, 1, 'startup recovery uses the parentless native dialog overload');
    recoveryOptions = args[0];
    shown.resolve();
    return choose.promise;
  });
  f.picks.push({ canceled: false, filePaths: [interruptedSave.recoveryMarkerPath] });
  const selecting = f.registry.open(target, 'file', null);
  await shown.promise;

  await assert.rejects(f.registry.assertAvailable(target, requester), error => error.code === 'DOCUMENT_OPEN');
  let directSettled = false;
  const direct = f.registry.open(target, 'file', requester).then(result => { directSettled = true; return result; });
  await Promise.resolve();
  assert.equal(directSettled, false, 'a requester repeat waits while parentless recovery owns the target');
  const finishIndex = recoveryOptions.buttons.indexOf('Завершить сохранение');
  assert.ok(finishIndex >= 0);
  choose.resolve(finishIndex);

  assert.equal((await selecting).status, 'opened-window');
  assert.equal((await direct).status, 'focused');
  const owners = f.registry.records.filter(record => record.files.location?.path === target || record.initial?.location?.path === target);
  assert.equal(owners.length, 1);
  assert.equal(f.messages.length, 1, 'one parentless recovery dialog was shown');
  assert.deepEqual(await fs.readFile(target), Buffer.from(afterBytes));
  await assert.rejects(fs.lstat(interruptedSave.recoveryMarkerPath), { code: 'ENOENT' });
  assert.deepEqual(await fs.readFile(path.join(interruptedSave.transactionPath, 'after.bin')), Buffer.from(afterBytes));
  assert.deepEqual(await fs.readFile(journalPath), journal);
});

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const FORBIDDEN = new Set(['tar', 'glob']);

function findForbiddenModulePaths(paths) {
  return paths.filter((value) => {
    const segments = String(value).split(/[\\/]+/).filter(Boolean);
    return segments.some((segment, index) =>
      segment.toLowerCase() === 'node_modules' &&
      FORBIDDEN.has((segments[index + 1] || '').toLowerCase()));
  });
}

function getAsar(projectRoot) {
  const fromProject = createRequire(path.join(path.resolve(projectRoot), 'package.json'));
  return fromProject('@electron/asar');
}

function inspectAsar(archivePath, projectRoot) {
  const archive = path.resolve(archivePath);
  const paths = getAsar(projectRoot).listPackage(archive, { isPack: false });
  if (!Array.isArray(paths)) throw new Error('ASAR path index is not an array.');
  const matches = findForbiddenModulePaths(paths);
  if (matches.length) {
    throw new Error('Forbidden module paths in app.asar: ' + matches.join(', '));
  }
  return { path: archive, entries: paths.length };
}

function inspectUnpacked(unpackedPath) {
  const root = path.resolve(unpackedPath);
  let rootStat;
  try {
    rootStat = fs.lstatSync(root);
  } catch (error) {
    if (error && error.code === 'ENOENT') return { path: root, present: false, entries: 0 };
    throw error;
  }
  if (!rootStat.isDirectory()) {
    throw new Error('app.asar.unpacked exists but is not a directory: ' + root);
  }

  const paths = [];
  function walk(directory, relative) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const child = relative ? relative + '/' + entry.name : entry.name;
      paths.push(child);
      if (entry.isDirectory()) walk(path.join(directory, entry.name), child);
    }
  }
  walk(root, '');

  const matches = findForbiddenModulePaths(paths);
  if (matches.length) {
    throw new Error('Forbidden module paths in app.asar.unpacked: ' + matches.join(', '));
  }
  return { path: root, present: true, entries: paths.length };
}

function verifyInstalled(archivePath, unpackedPath, projectRoot) {
  return {
    result: 'PASS',
    sourceSha: process.env.SOURCE_SHA || null,
    buildSha: process.env.BUILD_SHA || null,
    checkerSha: process.env.CHECKER_SHA || null,
    workflowSha: process.env.WORKFLOW_SHA || null,
    archive: inspectAsar(archivePath, projectRoot),
    unpacked: inspectUnpacked(unpackedPath)
  };
}

function writeFixtureFiles(root, names) {
  for (const name of names) {
    const file = path.join(root, ...name.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'synthetic');
  }
}

async function selfTest(projectRoot) {
  const asar = getAsar(projectRoot);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'arkita-package-content-'));
  try {
    const indexed = path.join(temporary, 'indexed');
    const indexedArchive = path.join(temporary, 'indexed.asar');
    writeFixtureFiles(indexed, [
      'node_modules/tar/package.json',
      'node_modules/parent/node_modules/glob/package.json',
      'node_modules/tarball/package.json',
      'node_modules/glob-parent/package.json',
      'node_modules/@scope/tar/package.json'
    ]);
    await asar.createPackage(indexed, indexedArchive);
    const indexedPaths = asar.listPackage(indexedArchive, { isPack: false });
    const indexedManifests = indexedPaths
      .map((value) => path.posix.normalize(String(value).replace(/\\/g, '/')).replace(/^\/+/, '').toLowerCase())
      .filter((value) => /(?:^|\/)node_modules\/(?:tar|glob)\/package\.json$/.test(value))
      .sort();
    assert.deepEqual(indexedManifests, [
      'node_modules/parent/node_modules/glob/package.json',
      'node_modules/tar/package.json'
    ]);
    assert.throws(
      () => inspectAsar(indexedArchive, projectRoot),
      /Forbidden module paths in app\.asar:/
    );

    const lookalikes = path.join(temporary, 'lookalikes');
    const lookalikesArchive = path.join(temporary, 'lookalikes.asar');
    writeFixtureFiles(lookalikes, [
      'node_modules/tarball/package.json',
      'node_modules/glob-parent/package.json',
      'node_modules/parent/node_modules/globish/package.json',
      'node_modules/@scope/tar/package.json'
    ]);
    await asar.createPackage(lookalikes, lookalikesArchive);
    assert.equal(inspectAsar(lookalikesArchive, projectRoot).entries > 0, true);

    const unpacked = path.join(temporary, 'resources', 'app.asar.unpacked');
    writeFixtureFiles(unpacked, [
      'node_modules/tar/package.json',
      'node_modules/parent/node_modules/glob/package.json',
      'node_modules/tarball/package.json',
      'node_modules/glob-parent/package.json'
    ]);
    let unpackedError;
    try {
      inspectUnpacked(unpacked);
    } catch (error) {
      unpackedError = error;
    }
    assert.match(String(unpackedError), /Forbidden module paths in app\.asar\.unpacked/);
    assert.match(String(unpackedError), /node_modules\/tar/);
    assert.match(String(unpackedError), /node_modules\/parent\/node_modules\/glob/);

    const cleanUnpacked = path.join(temporary, 'clean', 'app.asar.unpacked');
    writeFixtureFiles(cleanUnpacked, [
      'node_modules/tarball/package.json',
      'node_modules/glob-parent/package.json'
    ]);
    assert.equal(inspectUnpacked(cleanUnpacked).present, true);
    assert.equal(inspectUnpacked(path.join(temporary, 'missing', 'app.asar.unpacked')).present, false);

    const unreadableArchive = path.join(temporary, 'unreadable.asar');
    fs.writeFileSync(unreadableArchive, Buffer.alloc(8));
    assert.throws(() => inspectAsar(unreadableArchive, projectRoot));
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === '--self-test') {
    await selfTest(path.resolve(args[0] || process.cwd()));
    console.log('Synthetic Windows package-content controls passed.');
    return;
  }
  if (mode === '--verify-installed') {
    if (args.length !== 3) {
      throw new Error('Usage: --verify-installed <app.asar> <app.asar.unpacked> <project-root>');
    }
    console.log(JSON.stringify(verifyInstalled(args[0], args[1], args[2]), null, 2));
    return;
  }
  throw new Error('Expected --self-test or --verify-installed.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exitCode = 1;
  });
}

module.exports = { findForbiddenModulePaths, inspectUnpacked, inspectAsar, verifyInstalled };

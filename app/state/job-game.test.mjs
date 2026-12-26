import assert from 'node:assert/strict';
import {register} from 'node:module';
import test from 'node:test';

register(new URL('./download-queue-test-loader.mjs', import.meta.url), import.meta.url);
const {gameOf} = await import('./job-game.js');
const {alertsBetween} = await import('../downloads/alerts.js');
const {createDownloadQueue} = await import('./download-queue.js');
const {entriesOf, entryRelease} = await import('./debrid-library.js');
const {addRelease, linkRelease} = await import('./link-download.js');
const {createPremiumize} = await import('./premiumize.js');
const {createRealDebrid} = await import('./realdebrid.js');

// The jobs come from the app's own queue, which never gets to download: `resolved` is the address its
// source leads to, and without one the job stays resolving.
function queueWith({files = new Map(), resolved} = {}) {
  const pending = new Promise(() => {});
  return createDownloadQueue({
    dataDir: '/data', platform: 'desktop',
    fs: {
      exists: path => files.has(path), stat: path => files.has(path) ? {isFile: true, size: files.get(path).length} : {isDirectory: true, device: 1, inode: 1},
      diskUsage: () => ({free: 1024 ** 4}), mkdir() {}, readDir: () => [], remove: path => files.delete(path),
      writeFile: (path, text) => files.set(path, text), readFile: path => files.get(path) ?? '',
      rename: (from, to) => { files.set(to, files.get(from)); files.delete(from); },
    },
    sources: {resolve: async () => resolved ? {url: resolved} : pending},
    downloads: {enqueue: () => ({done: pending, subscribe: () => () => {}, cancel() {}})},
    formats: {artifact: (release, root) => ({directory: `${root}/files`, destination: `${root}/files/${release.filename}`, nextAction: 'installer-required'})},
    notifications: {show() {}}, power: {keepAwake() {}},
  });
}
const added = (release, options) => {
  const queue = queueWith(options);
  addRelease(queue, release, '/data');
  return queue.snapshot()[0];
};
const linked = filename => added(linkRelease({url: 'https://host.example/f/1', filename, title: filename}));
const idOf = job => gameOf(job)?.id ?? null;
const library = names => entryRelease(entriesOf(names.map((name, index) => ({
  name, folder: '', sizeBytes: 100, url: `https://api.torbox.app/v1/api/webdl/requestdl?web_id=2&file_id=${index}`})))[0]);

const GOW = 'UP9000-PPSA08329_00-GOWRAGNAROK00000.pkg';

test('a linked file is the game its title ID names', () => {
  assert.equal(gameOf(linked(GOW)).title, 'God Of War Ragnarok');
});

for (const [name, id, why] of [
  ['ppsa08329.pkg', 'PPSA08329', 'lowercase'],
  ['Ragnarok [PPSA08329] v1.06', 'PPSA08329', 'no extension, but a version'],
  ['PPSA08329.part1.rar', 'PPSA08329', 'one volume'],
  ['PPSA08329-app.exfat', 'PPSA08329', 'a game image'],
  ['CUSA34384.pkg', 'CUSA34384', 'a PS4 ID'],
  ['PPSA08329 + PPSA08330.zip', 'PPSA08329', 'two editions of one game'],
  ['PPSA08329 PPSA04029.zip', null, 'two games'],
  ['PPSA08329 PPSA99999.zip', null, 'a game and an ID nobody knows'],
  ['PPSA99999 PPSA08329.zip', null, 'the same, the other way round'],
  ['PPSA99999.pkg', null, 'an ID nobody knows'],
  ['EP4497-PPSA04027_00-00000000000000N1.pkg', 'PPSA04029', 'another region\'s ID'],
  ['PPSA04027 PPSA03974.zip', 'PPSA04029', 'two regions of one game'],
  ['PPSA04027 PPSA08329.zip', null, 'another region\'s ID and another game'],
  ['PPSA04030.pkg', null, 'an ID next to a known one'],
  ['PPSA083291.pkg', null, 'six digits'],
  ['XPPSA08329.pkg', null, 'glued to a letter'],
  ['PPSA0832.pkg', null, 'four digits'],
  ['God Of War Ragnarok.pkg', null, 'a title alone'],
  ['Final Fantasy.pkg', null, 'a title of many games'],
  ['PPSA08329-guia.pdf', null, 'not a game file'],
  ['notas.txt', null, 'a text file'],
  ['cusa07632_railway.pkg', null, 'an ID the catalog files under another game'],
  ['PPSA08329 CUSA07632.zip', null, 'a game and a misfiled ID'],
])
  test(`${name}: ${id ?? 'no game'} (${why})`, () => assert.equal(idOf(linked(name)), id));

test('a file and a split archive from a debrid library', () => {
  assert.equal(idOf(added(library([GOW]))), 'PPSA08329');
  const volumes = [1, 2, 3].map(number => `PPSA08329.part${number}.rar`);
  assert.equal(idOf(added(library(volumes))), 'PPSA08329');
});

test('the names Real-Debrid and Premiumize give', async () => {
  const answering = body => ({request: async url => ({status: 200, ok: true, url, headers: {}, text: async () => JSON.stringify(body), json: async () => body})});
  const realdebrid = createRealDebrid({key: 'k', http: answering({filename: GOW, filesize: 9, download: 'https://node.real-debrid.com/d/ABC'})});
  const premiumize = createPremiumize({key: 'k', http: answering({status: 'success', content: [{path: `Ragnarok/${GOW}`, size: 9, link: 'https://storage.premiumize.me/ABC'}]})});
  for (const service of [realdebrid, premiumize]) {
    const file = await service.prepare('https://host.example/f/1');
    assert.equal(idOf(added(linkRelease({...file, title: file.filename}))), 'PPSA08329');
  }
});

test('a link without a name is known once its address leads to one, and still is after a restart', async () => {
  const files = new Map();
  const queue = queueWith({files, resolved: `https://cdn.example/a/${GOW}?token=CUSA16579`});
  addRelease(queue, linkRelease({url: 'https://host.example/get/7f3a'}), '/data');
  assert.equal(idOf(queue.snapshot()[0]), null);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(idOf(queue.snapshot()[0]), 'PPSA08329');
  assert.equal(idOf(queueWith({files}).snapshot()[0]), 'PPSA08329');
});

test('a catalog download is its own game, whatever its file is called', () => {
  const add = (id, filename) => {
    const queue = queueWith();
    queue.enqueue({id, title: 'Chosen'}, {id: 'r', filename, format: 'pkg', url: 'https://host.example/f'}, '/data');
    return queue.snapshot()[0];
  };
  assert.equal(idOf(add('PPSA04029', GOW)), 'PPSA04029');
  assert.equal(idOf(add('CUSA07632', 'game.pkg')), 'CUSA07632', 'a misfiled entry keeps its own downloads');
  assert.equal(idOf(add('PPSA99999', GOW)), null, 'a game that left the catalog');
});

test('the finish notice leads to the game of a linked file', () => {
  const finish = job => alertsBetween([job], [{...job, state: 'installer-required'}]).map(alert => alert.gameId);
  assert.deepEqual(finish(linked(GOW)), ['PPSA08329']);
  assert.deepEqual(finish(linked('Final Fantasy.pkg')), [undefined]);
});

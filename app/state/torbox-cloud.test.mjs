import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
register(new URL('./download-queue-test-loader.mjs', import.meta.url), import.meta.url);
const { createTorbox } = await import('./torbox.js');
const { cloudFile, cloudURL } = await import('./torbox-cloud.js');
const { addLink, addRelease } = await import('./link-download.js');
const { entriesOf, entryRelease } = await import('./debrid-library.js');
const { createCatalogDebridResolver } = await import('./catalog-debrid.js');
const { createDownloadQueue } = await import('./download-queue.js');

// Issue #191: what the player's TorBox account already holds, downloaded from there. The answers
// follow TorBox's API description (2026-12-27); no account was used.
const reply = (data, status = 200) => ({ ok: status < 400, status, headers: {}, text: async () => JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: 'DATABASE_ERROR' }) });
const done = { download_present: true, download_finished: true, progress: 1, size: 900 };

function account(routes) {
  const calls = [];
  const http = { async request(url, options = {}) {
    calls.push({ url, options });
    const route = routes.find(([match]) => url.includes(match));
    return route ? route[1](url) : reply([]);
  } };
  return { calls, http, client: createTorbox({ http, key: 'tb-key', wait: async () => {} }) };
}

test('the account lists its three kinds together, newest first, and only what TorBox is fetching has progress', async () => {
  const { client, calls } = account([
    ['/usenet/mylist', () => reply([
      { ...done, id: 5, name: 'Big NZB', created_at: '2026-12-20T10:00:00Z' },
      { id: 6, name: 'Going', download_present: false, download_finished: false, progress: 0.4, size: 5 },
      { id: 7, name: 'Expired', download_present: false, download_finished: false, download_state: 'expired', progress: 1, size: 5 },
      { id: 9, name: 'Dropped', download_present: false, download_finished: true, download_state: 'reported missing', progress: 1, size: 5 },
      { id: 8, name: 'Broken', download_state: 'failed (encrypted)', download_present: false, progress: 1, size: 5 }])],
    ['/torrents/mylist', () => reply([{ ...done, id: 5, name: 'Torrent', created_at: '2026-12-26T10:00:00Z' }])],
  ]);
  const items = await client.cloud();
  assert.deepEqual(items.map(item => [item.key, item.name, item.ready, item.progress]), [['torrent:5', 'Torrent', true, 1], ['usenet:5', 'Big NZB', true, 1],
    ['usenet:6', 'Going', false, 0.4], ['usenet:7', 'Expired', false, null], ['usenet:9', 'Dropped', false, null], ['usenet:8', 'Broken', false, null]]);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.options.headers.Authorization === 'Bearer tb-key' && !call.url.includes('tb-key') && call.url.includes('files=false')));
});

test('a kind that does not answer hides only itself; none answering is an error', async () => {
  const one = account([['/usenet/mylist', () => reply(null, 500)], ['/webdl/mylist', () => reply([{ ...done, id: 1, name: 'Web' }])]]);
  assert.deepEqual((await one.client.cloud()).map(item => item.name), ['Web']);
  await assert.rejects(account([['mylist', () => reply(null, 401)]]).client.cloud(), /rejected the API key/);
});

test('a long account is read page by page, a repeated item once', async () => {
  const row = id => ({ ...done, id, name: 'n' + id });
  const { client, calls } = account([
    ['/torrents/mylist?bypass_cache=true&files=false&offset=0&', () => reply(Array.from({ length: 201 }, (_, n) => row(n + 1)))],
    ['/torrents/mylist?bypass_cache=true&files=false&offset=200&', () => reply([row(201), row(202)])],
  ]);
  assert.equal((await client.cloud()).length, 202);
  assert.equal(calls.length, 4);
});

test('an item names its files with a URL without the key, file 0 included', async () => {
  const { client } = account([['/usenet/mylist?bypass_cache=true&id=5', () => reply({ ...done, id: 5, files: [
    { id: 0, name: 'Game/extras/art/readme.nfo', short_name: 'readme.nfo', size: 1 }, { id: 2, name: 'Game/game.pkg', size: 900 }] })]]);
  const url = id => `https://api.torbox.app/v1/api/usenet/requestdl?usenet_id=5&file_id=${id}`;
  assert.deepEqual(await client.cloudFiles({ kind: 'usenet', id: 5 }), [
    { id: 2, name: 'game.pkg', folder: '', sizeBytes: 900, url: url(2) }, { id: 0, name: 'readme.nfo', folder: 'extras/art', sizeBytes: 1, url: url(0) }]);
});

test('an item with nothing to download has no files, and one that is gone says so', async () => {
  const files = answer => account([['/usenet/mylist?bypass_cache=true&id=5', () => reply(answer)]]).client.cloudFiles({ kind: 'usenet', id: 5 });
  assert.deepEqual(await files({ id: 5, download_present: false, files: null }), []);
  assert.deepEqual(await files({ ...done, id: 5, files: null }), []);
  await assert.rejects(files(null), /no longer has/);
});

test('a network error does not carry the key', async () => {
  const key = 'secret key/1';
  const failing = { request: async url => { throw Object.assign(new Error(`could not reach ${url} (${key})`), { name: 'AbortError' }); } };
  await assert.rejects(createTorbox({ http: failing, key }).link({ kind: 'torrent', id: 7 }, { id: 0 }), error => {
    assert.match(error.message, /could not reach https:\/\/api\.torbox\.app/);
    for (const text of [error.message, error.stack]) assert.ok(!text.includes(key) && !text.includes(encodeURIComponent(key)));
    return error.name === 'AbortError';
  });
});

test('the address in the queue names the file and nothing of the account', () => {
  for (const kind of ['torrent', 'usenet', 'web']) {
    const url = cloudURL({ kind, id: 5 }, { id: 0 });
    assert.deepEqual(cloudFile(url), { kind, id: 5, fileId: 0 });
    assert.ok(!/token/.test(url));
  }
  for (const url of [undefined, 'https://vikingfile.com/f/abc', 'https://api.torbox.app/v1/api/usenet/requestdl?web_id=5&file_id=2']) assert.equal(cloudFile(url), null);
});

// The real queue, resolver and client together; only the transfer is made up.
function world(outcomes) {
  const files = new Map(), transfers = [];
  let links = 0;
  const { http, calls } = account([['/usenet/requestdl', () => reply('https://store.tb-cdn.st/' + ++links + '/game.zip?token=signed')]]);
  const never = { resolve: async () => assert.fail('not the source\'s resolver') };
  const queue = createDownloadQueue({
    fs: { exists: path => files.has(path) || path === '/data', stat: path => path === '/data' ? { isDirectory: true, device: 1, inode: 1, modified: 0 } : files.has(path) ? { isFile: true, size: 900, modified: 0 } : null,
      diskUsage: () => ({ free: 1024 ** 4 }), mkdir() {}, writeFile: (path, data) => files.set(path, data), readFile: path => files.get(path) ?? '',
      rename: (from, to) => { files.set(to, files.get(from)); files.delete(from); }, readDir: () => [], removeAsync: async path => files.delete(path) },
    dataDir: '/data', platform: 'desktop', http,
    sources: createCatalogDebridResolver({ http, getSettings: () => ({ torbox: 'tb-key' }), hosts: {}, automatic: never, direct: never, log() {} }),
    downloads: { enqueue(options) {
      transfers.push(options);
      const failure = outcomes.shift();
      if (!failure) files.set(options.destination, 'file');
      return { done: failure ? Promise.reject(new Error(failure)) : Promise.resolve({ written: 900 }), subscribe: () => () => {}, cancel() {} };
    } },
    formats: { artifact: (entry, root) => ({ directory: root + '/homebrew', destination: root + '/homebrew/' + entry.filename, nextAction: 'shadowmount' }) },
    notifications: { show() {} }, power: { keepAwake() {} }
  });
  const url = cloudURL({ kind: 'usenet', id: 5 }, { id: 2 });
  const add = () => addLink(queue, { url, filename: 'game.exfat', sizeBytes: 900, root: '/data' }, { streamMode: 'here' });
  const settled = async () => {
    for (let n = 0; n < 300; n++) {
      const job = queue.snapshot()[0];
      if (['downloaded', 'failed', 'awaiting-browser'].includes(job?.state)) return job;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('still ' + queue.snapshot()[0]?.state);
  };
  // The volumes of one RAR, picked as the library's entry for them.
  const addSet = () => addRelease(queue, entryRelease(entriesOf([1, 2].map(number => ({ name: `Game.part${number}.rar`, folder: '', sizeBytes: 900,
    url: cloudURL({ kind: 'usenet', id: 5 }, { id: number }) })))[0]), '/data');
  return { queue, add, addSet, settled, transfers, files, calls };
}
const DENIED = 'provider denied the file; link expired or browser verification required (HTTP 403)';

test('a file of the account downloads, and picking it twice is one download', async () => {
  const { add, queue, settled, transfers } = world([]);
  assert.equal(add(), add());
  const job = await settled();
  assert.equal(job.state, 'downloaded');
  assert.equal(queue.snapshot().length, 1);
  assert.match(transfers[0].url, /tb-cdn\.st\/1\//);
  assert.ok(!JSON.stringify(job).includes('tb-key'));
});

test('an expired link is asked for again, without the player', async () => {
  const { add, settled, transfers } = world([DENIED]);
  add();
  assert.equal((await settled()).state, 'downloaded');
  assert.equal(transfers.length, 2);
  assert.match(transfers[1].url, /tb-cdn\.st\/2\//);
});

test('a file TorBox no longer gives fails, and never opens a browser page', async () => {
  const { add, settled } = world([DENIED, DENIED, DENIED, DENIED]);
  add();
  const job = await settled();
  assert.equal(job.state, 'failed');
  assert.match(job.error, /HTTP 403/);
  assert.equal(job.browserUrl, undefined);
});

test('a picked RAR set gets one link per volume, in order', async () => {
  const { addSet, queue, transfers } = world([]);
  addSet();
  for (let n = 0; n < 300 && transfers.length < 2; n++) await new Promise(resolve => setTimeout(resolve, 5));
  const { title, release } = queue.snapshot()[0];
  assert.equal(title, 'Game.rar');
  assert.deepEqual(transfers.map(({ url, destination }) => [url, destination]), [1, 2].map(number =>
    [`https://store.tb-cdn.st/${number}/game.zip?token=signed`, `/data/downloads/sets/${release.id}/part-${number}.bin`]));
});

test('a volume TorBox no longer gives fails the set, and never opens a browser page', async () => {
  const { addSet, settled } = world([DENIED, DENIED, DENIED, DENIED]);
  addSet();
  const job = await settled();
  assert.equal(job.state, 'failed');
  assert.equal(job.browserUrl, undefined);
});

// A stand-in TorBox for the preview: a fixed account with every kind of item, so the debrid screens can
// be tried without a real account, its key or its downloads.
//
//   node tools/mock-torbox.mjs -- npm run preview:mac   runs the command against the mock
//   node tools/mock-torbox.mjs                          prints the variables to export, until Ctrl-C
//
// The app is not changed and does not know: the command gets a proxy that answers TorBox's own host
// names here and passes every other host through, and a data folder of its own holding the mock's key.
// Both are deleted on exit. Options, before the "--":
//   --scenario=NAME   ok, empty, plan (free plan), badkey, down, slow, or expired (the first link to
//                     each file is refused). `curl $MOCK_TORBOX/scenario/NAME` changes it while running.
//   --speed=MB        download speed in MB/s, shared by all connections (default 40)
//   --no-key          starts with no key saved; the phone login approves itself after a few seconds
//   --no-updates      answers the app's own update checks (GitHub and GitLab) with 404 at once. The app
//                     sends one request at a time, so a slow check holds up every other one.

import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const KEY = '00000000-0000-4000-8000-000000000000';
const CDN = 'nexus-001.mock.tb-cdn.io';
const TORBOX = /(?:^|\.)(?:torbox\.app|tb-cdn\.[a-z]+)$/;
const UPDATES = ['api.github.com', 'gitlab.com', 'raw.githubusercontent.com'];
const SCENARIOS = ['ok', 'empty', 'plan', 'badkey', 'down', 'slow', 'expired'];
const KINDS = { torrents: 'torrent_id', webdl: 'web_id', usenet: 'usenet_id' };
const MB = 1e6, GB = 1e9;

const split = process.argv.indexOf('--');
const options = process.argv.slice(2, split < 0 ? undefined : split);
const command = split < 0 ? [] : process.argv.slice(split + 1);
const option = (name, fallback) => options.find(value => value.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const unknown = options.find(value => !['--no-key', '--no-updates'].includes(value) && !/^--(scenario|speed)=/.test(value));
if (unknown) fail(`Unknown option ${unknown}`);
let scenario = option('scenario', 'ok');
if (!SCENARIOS.includes(scenario)) fail(`Unknown scenario ${scenario}: ${SCENARIOS.join(', ')}`);
const speed = Number(option('speed', '40')) * MB;
if (!(speed > 0)) fail('--speed needs a number of MB/s');
const local = hostname => TORBOX.test(hostname) || options.includes('--no-updates') && UPDATES.includes(hostname);

function fail(message) {
  console.error(message);
  process.exit(1);
}

// A real split RAR from the framework's tests, so a set can be downloaded and extracted.
const volume = number => {
  const url = new URL(`../ps5-react/tools/tests/archives/test_rar_multivolume_single_file.part${number}.rar.uu`, import.meta.url);
  return Buffer.concat(readFileSync(fileURLToPath(url), 'latin1').split('\n')
    .filter(line => line && !/^(?:begin |end|`)/.test(line))
    .map(line => {
      const bytes = [];
      for (let at = 1; at < line.length; at += 4) {
        const [a, b, c, d] = [0, 1, 2, 3].map(step => ((line.charCodeAt(at + step) || 32) - 32) & 63);
        bytes.push(a << 2 | b >> 4, (b & 15) << 4 | c >> 2, (c & 3) << 6 | d);
      }
      return Buffer.from(bytes).subarray(0, (line.charCodeAt(0) - 32) & 63);
    }));
};

const day = number => new Date(Date.UTC(2026, 0, 31 - number, 12)).toISOString().replace('.000', '');
const file = (path, size) => (Buffer.isBuffer(size) ? { path, size: size.length, body: size } : { path, size });
const fetching = (state, progress) => ({ download_state: state, progress, download_finished: false, download_present: false });
const ACCOUNT = {
  torrents: [
    ['Mock Quest (Digital Deluxe Edition) [USA RUS ENG v1.006 Лицензия FPKG] with a name too long for its row', [
      file('UP0000-PPSA00000_00-MOCKQUEST0000000-A0106-V0106.pkg', 60 * MB), file('Updates/mock-quest-update-1.07.pkg', 25 * MB),
      file('Loaders/mock-loader.elf', 287040), file('readme.nfo', 1200)]],
    ['Single File Game', [file('single-file-game.exfat', 400 * MB)]],
    ['Split Archive', [1, 2, 3].map(number => file(`split-archive.part${number}.rar`, volume(number)))],
    ['Split Archive, second volume missing', [1, 3].map(number => file(`broken-archive.part${number}.rar`, volume(number)))],
    ['Larger Than Any Drive', [file('larger-than-any-drive.pkg', 900000 * GB)]],
    ['Still Downloading', [], fetching('downloading', 0.43)],
    ['Failed Torrent', [], fetching('error', 0.2)],
    ['Dropped By TorBox', [file('dropped.pkg', 2 * GB)], { download_state: 'reported missing', download_present: false }],
    ...Array.from({ length: 60 }, (_, index) => [`Older Item ${index + 1}`,
      Array.from({ length: index === 0 ? 120 : 2 }, (_, at) => file(`Disc ${at % 3 + 1}/older-${index + 1}-${at + 1}.bin`, (at + 1) * MB))]),
  ],
  // After the first, whose id createwebdownload answers: a file whose title ID is in the catalog, and one
  // whose ID is another region's.
  webdl: [
    ['Web Download', [file('web-download.pkg', 30 * MB)]],
    ['God of War Ragnarok', [file('UP9000-PPSA08329_00-GOWRAGNAROK00000.pkg', 400 * MB)]],
    ['Cyberpunk 2077', [file('EP4497-PPSA04027_00-00000000000000N1.pkg', 400 * MB)]],
  ],
  usenet: [['Usenet Item', [file('usenet-item.bin', 45 * MB)]]],
};
// Each kind has days of its own, so the newest-first order is always the same.
const items = Object.entries(ACCOUNT).flatMap(([kind, rows], offset) => rows.map(([name, files, state], index) => ({
  kind, files, id: index + 1, name, size: files.reduce((sum, { size }) => sum + size, 0) || 3 * GB, created_at: day(index * 3 + offset),
  download_state: 'cached', download_finished: true, download_present: true, progress: 1, ...state,
})));

const summary = ({ kind, files, ...item }) => item;
const detail = item => ({ ...summary(item), files: item.download_finished ? item.files.map(({ path, size }, id) => ({
  id, name: `${item.name}/${path}`, short_name: path.split('/').at(-1), size, mimetype: 'application/octet-stream',
})) : null });

const answer = (status, data, error = null, text = '') => ({ status, body: { success: status < 400 || status === 404, error, detail: text, data } });
// The first link given for each file while `expired` is on, which stays refused.
const expired = new Map();
let logins = 0;

function api(url, request) {
  const [, kind, endpoint] = /^\/v1\/api\/([a-z]+)\/(.+)$/.exec(url.pathname) ?? [];
  if (kind === 'user' && endpoint === 'auth/device/start') {
    logins = 0;
    return answer(200, { device_code: 'mock', code: '123456', interval: 2, expires_in: 600, verification_url: 'https://tor.box/link' });
  }
  if (kind === 'user' && endpoint === 'auth/device/token')
    return ++logins < 3 ? answer(400, null, 'DEVICE_CODE_NOT_USED') : answer(200, { access_token: KEY });
  if (kind === 'webdl' && endpoint === 'hosters') return answer(200, []);
  const key = endpoint === 'requestdl' ? url.searchParams.get('token') : request.headers.authorization?.replace('Bearer ', '');
  if (key !== KEY || scenario === 'badkey') return answer(401, null, 'BAD_TOKEN', 'The token is invalid.');
  if (scenario === 'down') return answer(500, null, 'DATABASE_ERROR', 'TorBox is having trouble right now.');
  if (scenario === 'plan') return answer(403, null, 'PLAN_RESTRICTED_FEATURE', 'API feature not available on your plan.');
  if (kind === 'user' && endpoint === 'me') return answer(200, { email: 'mock@example.com', plan: 2, premium_expires_at: '2030-01-01T00:00:00Z' });
  // A pasted magnet or link finds something the account already has.
  if (endpoint === 'createtorrent') return answer(200, { torrent_id: 2 });
  if (endpoint === 'createwebdownload') return answer(200, { webdownload_id: 1 });
  const own = scenario === 'empty' ? [] : items.filter(item => item.kind === kind);
  const id = Number(url.searchParams.get(endpoint === 'requestdl' ? KINDS[kind] : 'id'));
  const item = own.find(value => value.id === id);
  if (endpoint === 'mylist' && !url.searchParams.has('id'))
    return answer(200, own.map(url.searchParams.get('files') === 'false' ? summary : detail));
  if (!['mylist', 'myitem', 'requestdl'].includes(endpoint)) return answer(404, null, 'ENDPOINT_NOT_FOUND');
  if (!item) return answer(404, null, 'ITEM_NOT_FOUND', 'Not found for this user.');
  if (endpoint !== 'requestdl') return answer(200, detail(item));
  const fileId = Number(url.searchParams.get('file_id') ?? 0);
  if (!item.download_present || !item.files[fileId]) return answer(404, null, 'DOWNLOAD_NOT_CACHED', 'This download has no files to request.');
  return answer(200, `https://${CDN}/dld/${kind}-${id}-${fileId}-${Date.now()}?token=${KEY}`);
}

const BLOCK = Buffer.from(Array.from({ length: 65536 }, (_, index) => index * 31 % 251));
let free = 0;
async function send(response, { size, body }, start, end) {
  for (let at = start; at <= end && !response.destroyed;) {
    const offset = body ? at : at % BLOCK.length;
    const chunk = (body ?? BLOCK).subarray(offset, offset + Math.min(65536, end - at + 1));
    free = Math.max(free, Date.now()) + chunk.length / speed * 1000;
    if (free - Date.now() > 5) await new Promise(resolve => setTimeout(resolve, free - Date.now()));
    if (!response.write(chunk)) await new Promise(resolve => {
      response.once('drain', resolve);
      response.once('close', resolve);
    });
    at += chunk.length;
  }
  response.end();
}

function cdn(url, request, response) {
  const [, kind, id, fileId] = /^\/dld\/([a-z]+)-(\d+)-(\d+)-\d+$/.exec(url.pathname) ?? [];
  const found = items.find(item => item.kind === kind && item.id === Number(id))?.files[fileId];
  const name = `${kind}-${id}-${fileId}`;
  if (scenario === 'expired' && !expired.has(name)) expired.set(name, url.pathname);
  if (!found || expired.get(name) === url.pathname || url.searchParams.get('token') !== KEY)
    return response.writeHead(401, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Unauthorized</title>');
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? [];
  const start = Number(from ?? 0), end = Math.min(to ? Number(to) : found.size - 1, found.size - 1);
  if (start > end) return response.writeHead(416, { 'Content-Range': `bytes */${found.size}` }).end();
  response.writeHead(from === undefined ? 200 : 206, {
    'Content-Type': 'application/octet-stream', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ETag: `"${name}"`,
    ...from === undefined ? {} : { 'Content-Range': `bytes ${start}-${end}/${found.size}` },
  });
  if (request.method === 'HEAD') response.end();
  else void send(response, found, start, end);
}

const folder = mkdtempSync(join(tmpdir(), 'mock-torbox-'));
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
const at = name => join(folder, name);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '7', '-subj', '/CN=Overdrive mock TorBox',
  '-addext', `subjectAltName=${['api.torbox.app', CDN, ...UPDATES].map(name => `DNS:${name}`)}`, '-keyout', at('key.pem'), '-out', at('cert.pem')], { stdio: 'ignore' });
const roots = ['/etc/ssl/cert.pem', '/etc/ssl/certs/ca-certificates.crt'].map(path => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
});
writeFileSync(at('ca.pem'), [readFileSync(at('cert.pem'), 'utf8'), ...roots].join('\n'));
mkdirSync(at('sandbox/download0/overdrive'), { recursive: true });
writeFileSync(at('sandbox/download0/overdrive/settings.json'), JSON.stringify(options.includes('--no-key') ? {} : { torboxKey: KEY }));

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const torboxPort = await listen(https.createServer({ key: readFileSync(at('key.pem')), cert: readFileSync(at('cert.pem')) }, async (request, response) => {
  const url = new URL(request.url, `https://${request.headers.host}`);
  if (url.hostname === CDN) return cdn(url, request, response);
  if (UPDATES.includes(url.hostname)) return response.writeHead(404).end();
  if (scenario === 'slow') await new Promise(resolve => setTimeout(resolve, 4000));
  const { status, body } = api(url, request);
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}));
const proxy = http.createServer((request, response) => {
  const name = /^\/scenario\/([a-z]+)$/.exec(request.url)?.[1];
  if (!SCENARIOS.includes(name)) return response.writeHead(404).end(`Scenarios: ${SCENARIOS.join(', ')}\n`);
  scenario = name;
  response.end(`${name}\n`);
});
proxy.on('connect', (request, client, head) => {
  const { hostname, port } = new URL(`http://${request.url}`);
  const upstream = local(hostname) ? net.connect(torboxPort, '127.0.0.1') : net.connect(Number(port) || 443, hostname);
  upstream.on('connect', () => {
    client.write('HTTP/1.1 200 Connection established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(client).pipe(upstream);
  });
  upstream.on('error', () => client.destroy());
  client.on('error', () => upstream.destroy());
});
const address = `http://127.0.0.1:${await listen(proxy)}`;
const env = { https_proxy: address, MOCK_TORBOX: address, PS5_REACT_CA_BUNDLE: at('ca.pem'), PS5_REACT_SANDBOX: at('sandbox') };

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => command.length || process.exit());
if (command.length) {
  const child = spawn(command[0], command.slice(1), { stdio: 'inherit', env: { ...process.env, ...env } });
  child.on('error', error => fail(error.message));
  child.on('exit', (code, signal) => process.exit(code ?? 128 + constants.signals[signal]));
} else console.log(Object.entries(env).map(([name, value]) => `export ${name}='${value}'`).join('\n'));

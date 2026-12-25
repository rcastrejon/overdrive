// A file host and a qBittorrent WebUI on this machine, so a pasted link, a game's page and the torrent
// card have a PKG to download without touching a real host. verify.py starts and stops it.
//
//   GET /<name>.pkg          8 MB of filler under any name, with ranges
//   /api/v2/...              the qBittorrent calls app/state/qbittorrent.js makes; every magnet is
//                            half done on the first poll, then ready with one PKG named after its hash
//
// Prints its address on the first line, then one line per request.

import http from 'node:http';

const SIZE = 8e6;
const BLOCK = Buffer.from(Array.from({ length: 65536 }, (_, index) => index * 31 % 251));
const polls = new Map();
const torrentFile = hash => `Mock torrent/torrent-${hash.slice(0, 6)}.pkg`;

function send(request, response) {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '') ?? [];
  const start = Number(from ?? 0), end = Math.min(to ? Number(to) : SIZE - 1, SIZE - 1);
  if (start > end) return response.writeHead(416, { 'Content-Range': `bytes */${SIZE}` }).end();
  response.writeHead(from === undefined ? 200 : 206, {
    'Content-Type': 'application/octet-stream', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ETag: '"mock"',
    ...from === undefined ? {} : { 'Content-Range': `bytes ${start}-${end}/${SIZE}` },
  });
  if (request.method === 'HEAD') return response.end();
  const body = Buffer.alloc(end - start + 1);
  for (let at = 0; at < body.length;) at += BLOCK.copy(body, at, (start + at) % BLOCK.length);
  response.end(body);
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://mock');
  console.log(request.method, url.pathname + url.search, request.headers.range ?? '');
  const json = value => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  if (/^\/[\w.-]+\.pkg$/.test(url.pathname)) return send(request, response);
  switch (url.pathname) {
    case '/api/v2/app/webapiVersion': return response.end('2.16.0');
    case '/api/v2/torrents/add': return request.resume().on('end', () => response.end('Ok.'));
    case '/api/v2/torrents/info': {
      const hash = url.searchParams.get('hashes') ?? '';
      const seen = polls.get(hash) ?? 0;
      polls.set(hash, seen + 1);
      return json([{ hash, state: seen ? 'uploading' : 'downloading', progress: seen ? 1 : 0.5 }]);
    }
    case '/api/v2/torrents/files': return json([
      { name: 'Mock torrent/readme.nfo', size: 1200, progress: 1 },
      { name: torrentFile(url.searchParams.get('hash') ?? ''), size: SIZE, progress: 1 }]);
    case '/api/v2/torrents/downloadFile': return send(request, response);
    default: response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`));

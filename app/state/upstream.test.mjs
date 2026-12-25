import assert from 'node:assert/strict';
import test from 'node:test';
import { newerRelease } from './upstream.js';

/** What `version` is told when each host answers with a release tag, or fails with an Error. */
function check({ github, gitlab, version = '1.1.9' }) {
  const answers = { 'api.github.com': github, 'gitlab.com': gitlab };
  const http = {
    request: async url => {
      const answer = answers[new URL(url).hostname];
      if (answer instanceof Error) throw answer;
      return { ok: true, status: 200, json: async () => ({ tag_name: answer }) };
    },
  };
  return newerRelease({ http, version });
}

const offline = new Error('offline');

test('a feed that fails does not hide the other one', async () => {
  assert.equal(await check({ github: offline, gitlab: 'v1.2.0' }), '1.2.0');
  assert.equal(await check({ github: 'v1.2.0', gitlab: offline }), '1.2.0');
});

test('the newest release of the two wins, whichever host carries it', async () => {
  assert.equal(await check({ github: 'v1.2.0', gitlab: 'v1.3.0' }), '1.3.0');
  assert.equal(await check({ github: 'v1.3.0', gitlab: 'v1.2.0' }), '1.3.0');
});

test('the same or an older release is not newer', async () => {
  assert.equal(await check({ github: 'v1.1.9', gitlab: 'v1.1.8' }), null);
});

test('both feeds failing is null', async () => {
  assert.equal(await check({ github: offline, gitlab: offline }), null);
});

test('an HTTP error is a failed feed', async () => {
  const http = { request: async () => ({ ok: false, status: 403, json: async () => ({ tag_name: 'v9.0.0' }) }) };
  assert.equal(await newerRelease({ http, version: '1.1.9' }), null);
});

test('version parts compare as numbers', async () => {
  assert.equal(await check({ github: 'v1.1.10', gitlab: 'v1.1.10', version: '1.1.9' }), '1.1.10');
  assert.equal(await check({ github: 'v1.1.9', gitlab: 'v1.1.9', version: '1.1.10' }), null);
});

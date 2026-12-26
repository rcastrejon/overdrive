import assert from 'node:assert/strict';
import {register} from 'node:module';
import test from 'node:test';

register(new URL('../state/download-queue-test-loader.mjs', import.meta.url), import.meta.url);
const {infoShown, linksOf, mainKey, primary, sameLinks} = await import('./row-buttons.js');

const GAME = {id: 'PPSA08329', title: 'God Of War Ragnarok'};
const job = (state, extra) => ({id: 'a', state, error: '', ...extra});
const STALE = {error: 'partial file has no matching durable checkpoint'};

/** The row's buttons as the player reads them, left to right. */
const buttons = (row, game) => [
  ...infoShown(row, game) ? ['info'] : [],
  ...[primary(row, game)?.label.replace('downloads.action.', '')].filter(Boolean),
  'x',
];

// [state, the buttons with a game to open, the buttons without one]
const ROWS = [
  ...['queued', 'resolving', 'connecting', 'downloading', 'verifying', 'extracting', 'installing']
    .map(state => [job(state), ['info', 'pause', 'x'], ['pause', 'x']]),
  [job('pausing'), ['info', 'pausing', 'x'], ['pausing', 'x']],
  [job('paused'), ['info', 'resume', 'x'], ['resume', 'x']],
  [job('paused', STALE), ['info', 'restart', 'x'], ['restart', 'x']],
  [job('failed', {error: 'HTTP 500'}), ['info', 'retry', 'x'], ['retry', 'x']],
  [job('failed', STALE), ['info', 'restart', 'x'], ['restart', 'x']],
  [job('downloaded'), ['info', 'install', 'x'], ['install', 'x']],
  [job('awaiting-browser'), ['continueOnPage', 'x'], ['x']],
  ...['file-downloaded', 'installer-required', 'installed', 'extraction-required', 'extracted']
    .map(state => [job(state), ['gamePage', 'x'], ['x']]),
];

for (const [row, known, unknown] of ROWS)
  test(`${row.state}${row.error ? ` (${row.error})` : ''}: ${known.join(', ')} with a game, ${unknown.join(', ')} without`, () => {
    assert.deepEqual(buttons(row, GAME), known);
    assert.deepEqual(buttons(row, null), unknown);
  });

test('a link never offers Continue, which its game\'s page cannot answer: information opens the page', () => {
  const link = job('awaiting-browser', {gameId: 'link'});
  assert.deepEqual(buttons(link, GAME), ['info', 'x']);
  assert.deepEqual(buttons(link, null), ['x']);
  assert.equal(mainKey(link, GAME), 'downloads-info:a');
  assert.deepEqual(linksOf(link, GAME), {info: 'downloads-info:a', primary: 'downloads-info:a', delete: 'downloads-cancel:a'});
});

test('each button does what it says', () => {
  const pressed = (row, game) => {
    const done = [];
    primary(row, game, action => done.push(action), () => done.push('page')).onPress();
    return done;
  };
  assert.deepEqual(pressed(job('downloading'), null), ['pause']);
  assert.deepEqual(pressed(job('paused'), null), ['resume']);
  assert.deepEqual(pressed(job('failed', STALE), null), ['restart']);
  assert.deepEqual(pressed(job('downloaded'), null), ['register']);
  assert.deepEqual(pressed(job('awaiting-browser'), GAME), ['page']);
  assert.deepEqual(pressed(job('installed'), GAME), ['page']);
});

test('focus sent to a row lands on its primary button, or on the X when that is all it has', () => {
  assert.equal(mainKey(job('downloading'), null), 'downloads:a');
  assert.equal(mainKey(job('installer-required'), GAME), 'downloads:a');
  assert.equal(mainKey(job('installer-required'), null), 'downloads-cancel:a');
  assert.equal(mainKey(job('awaiting-browser'), null), 'downloads-cancel:a');
});

test('Up and Down keep to the same button, and to the nearest one where a row lacks it', () => {
  assert.deepEqual(linksOf(job('downloading'), GAME), {info: 'downloads-info:a', primary: 'downloads:a', delete: 'downloads-cancel:a'});
  assert.deepEqual(linksOf(job('downloading'), null), {info: 'downloads:a', primary: 'downloads:a', delete: 'downloads-cancel:a'});
  assert.deepEqual(linksOf(job('installed'), null), {info: 'downloads-cancel:a', primary: 'downloads-cancel:a', delete: 'downloads-cancel:a'});
});

test('a neighbouring row redraws when a button it links to goes away', () => {
  assert.equal(sameLinks(linksOf(job('downloading'), null), linksOf(job('paused'), null)), true);
  assert.equal(sameLinks(linksOf(job('downloading'), null), linksOf(job('installer-required'), null)), false);
  assert.equal(sameLinks(undefined, linksOf(job('paused'), null)), false);
});

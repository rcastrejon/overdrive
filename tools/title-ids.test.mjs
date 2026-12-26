// Runs the tool as a user would, on a small repository it invents: the tool finds everything from its
// own folder, so a copy of it reads that repository's catalog. The lists are local, no network.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function repository(t, {games, twins = [], misfiled = [], sony}) {
  const dir = mkdtempSync(join(tmpdir(), 'title-ids-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const folder of ['tools', 'app/state', 'app/data', 'lists']) mkdirSync(join(dir, folder), {recursive: true});
  for (const file of ['tools/title-ids.mjs', 'app/state/download-queue-test-loader.mjs']) cpSync(join(root, file), join(dir, file));
  writeFileSync(join(dir, 'app/data/catalog.js'), `export const games = ${JSON.stringify(games)};\nexport const twins = ${JSON.stringify(twins)};\n`);
  writeFileSync(join(dir, 'app/data/misfiled-ids.js'), `export const misfiledIds = ${JSON.stringify(misfiled)};\n`);
  for (const [console, prefix] of [['PS4', 'CUSA'], ['PS5', 'PPSA']]) {
    const lines = sony.filter(([id]) => id.startsWith(prefix))
      .map(([id, concept, name]) => `${id}_00\t${concept}\t${name}\tUP0001-${id}_00-GAME\tUP\tUP0001`);
    writeFileSync(join(dir, `lists/${console}.tsv`), ['titleId\tconceptId\tname\tcontentId\tregion\tpublisherId', ...lines, ''].join('\n'));
  }
  const file = join(dir, 'app/data/title-ids.js');
  return {
    file,
    run: (...options) => spawnSync(process.execPath, [join(dir, 'tools/title-ids.mjs'), '--lists', join(dir, 'lists'), ...options], {encoding: 'utf8'}),
    // What the app gets from the file: the catalog ID that another title ID leads to.
    async index() {
      const {titleIds} = await import(file);
      return Object.fromEntries(titleIds.split(' ').filter(Boolean).flatMap((row) => row.slice(10).match(/\d{5}/g)
        .map((digits) => [(row[9] === 'C' ? 'CUSA' : 'PPSA') + digits, row.slice(0, 9)])));
    }
  };
}

async function indexOf(t, contents) {
  const repo = repository(t, contents);
  const {status, stderr} = repo.run('--write');
  assert.equal(status, 0, stderr);
  return repo.index();
}

test('an ID leads to the catalog game of its concept, whatever its name', async (t) => {
  assert.deepEqual(await indexOf(t, {
    games: [{id: 'PPSA00001', title: 'Neon City 2'}, {id: 'PPSA00005', title: 'Half Moon'}],
    misfiled: ['PPSA00005'],
    sony: [
      ['PPSA00001', 10, 'Neon City 2'], ['PPSA00002', 10, 'NEON CITY™ II'], ['PPSA00003', 10, 'ネオンシティ2'], ['PPSA00004', 10, 'Neon City 2 Demo'],
      ['PPSA00005', 40, 'Mars Base'], ['PPSA00006', 40, 'Mars Base'], // the catalog ID is misfiled
      ['PPSA00011', 11, 'Neon City 2'], // another concept
      ['PPSA00012', '', 'Neon City 2']
    ]
  }), {PPSA00002: 'PPSA00001', PPSA00003: 'PPSA00001', PPSA00004: 'PPSA00001'});
});

test('the same console comes first, then the likest name, then the listed game', async (t) => {
  assert.deepEqual(await indexOf(t, {
    games: [
      {id: 'PPSA00001', title: 'Iron Tide'}, {id: 'PPSA00002', title: 'Iron Tide Zero'}, {id: 'CUSA00001', title: 'Iron Tide Zero'},
      {id: 'PPSA00003', title: 'Paper Moon'}
    ],
    twins: [{id: 'PPSA00004', title: 'Paper Moon'}],
    sony: [
      ['PPSA00001', 10, 'Iron Tide'], ['PPSA00002', 10, 'Iron Tide Zero'], ['CUSA00001', 10, 'Iron Tide Zero'],
      ['PPSA00003', 20, 'Paper Moon'], ['PPSA00004', 20, 'Paper Moon'],
      ['PPSA00011', 10, 'IRON TIDE™ ZERO'], ['CUSA00011', 10, 'Iron Tide'],
      ['PPSA00012', 20, 'Paper Moon'], ['CUSA00012', 20, 'Paper Moon']
    ]
  }), {PPSA00011: 'PPSA00002', CUSA00011: 'CUSA00001', PPSA00012: 'PPSA00003', CUSA00012: 'PPSA00003'});
});

test('without options it writes nothing, and --check fails once the file is stale', (t) => {
  const repo = repository(t, {
    games: [{id: 'PPSA00001', title: 'Neon City'}],
    sony: [['PPSA00001', 10, 'Neon City'], ['PPSA00002', 10, 'Neon City']]
  });
  assert.equal(repo.run().status, 0);
  assert.equal(repo.run('--check').status, 1);
  assert.equal(repo.run('--write').status, 0);
  assert.equal(repo.run('--check').status, 0);
  writeFileSync(repo.file, readFileSync(repo.file, 'utf8').replace('PPSA00001P00002', 'PPSA00001P00003'));
  assert.equal(repo.run('--check').status, 1);
});

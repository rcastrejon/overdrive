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

function repository(t, {games, twins = [], misfiled = [], reviewed = {}, sony}) {
  const dir = mkdtempSync(join(tmpdir(), 'title-ids-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  for (const folder of ['tools', 'app/state', 'app/data', 'lists']) mkdirSync(join(dir, folder), {recursive: true});
  for (const file of ['tools/title-ids.mjs', 'app/state/download-queue-test-loader.mjs']) cpSync(join(root, file), join(dir, file));
  writeFileSync(join(dir, 'app/data/catalog.js'), `export const games = ${JSON.stringify(games)};\nexport const twins = ${JSON.stringify(twins)};\n`);
  writeFileSync(join(dir, 'app/data/misfiled-ids.js'), `export const misfiledIds = ${JSON.stringify(misfiled)};\n`);
  writeFileSync(join(dir, 'tools/title-ids-reviewed.json'), JSON.stringify(reviewed));
  for (const [console, prefix] of [['PS4', 'CUSA'], ['PS5', 'PPSA']]) {
    const lines = sony.filter(([id]) => id.startsWith(prefix))
      .map(([id, concept, name, region = 'UP']) => `${id}_00\t${concept}\t${name}\t${region}0001-${id}_00-GAME\t${region}\t${region}0001`);
    writeFileSync(join(dir, `lists/${console}.tsv`), ['titleId\tconceptId\tname\tcontentId\tregion\tpublisherId', ...lines, ''].join('\n'));
  }
  const file = join(dir, 'app/data/title-ids.js');
  return {
    file,
    run: (...options) => spawnSync(process.execPath, [join(dir, 'tools/title-ids.mjs'), '--lists', join(dir, 'lists'), ...options], {encoding: 'utf8'}),
    // What the app gets from the file: the catalog ID that another title ID leads to.
    async index() {
      const {titleIds} = await import(file);
      return Object.fromEntries(titleIds.split(' ').filter(Boolean).flatMap((row) => row.slice(9).match(/\d{5}/g)
        .map((digits) => [row.slice(0, 4) + digits, row.slice(0, 9)])));
    }
  };
}

async function indexOf(t, contents) {
  const repo = repository(t, contents);
  const {status, stderr} = repo.run('--write');
  assert.equal(status, 0, stderr);
  return repo.index();
}

test('another region of a catalog game leads to it', async (t) => {
  assert.deepEqual(await indexOf(t, {
    games: [{id: 'PPSA00001', title: 'Neon City 2'}, {id: 'CUSA00001', title: 'Neon City 2'}],
    sony: [
      ['PPSA00001', 10, 'Neon City 2'], ['PPSA00002', 10, 'NEON CITY™ II', 'EP'], ['PPSA00003', 10, 'Néon City 2: Deluxe Edition', 'JP'],
      ['CUSA00001', 10, 'Neon City 2'], ['CUSA00002', 10, '"Neon City ""2"""']
    ]
  }), {PPSA00002: 'PPSA00001', PPSA00003: 'PPSA00001', CUSA00002: 'CUSA00001'});
});

test('what is not surely the same game stays out', async (t) => {
  assert.deepEqual(await indexOf(t, {
    games: [
      {id: 'PPSA00001', title: 'Far Shore 6'}, {id: 'PPSA00002', title: 'Drum Party Demo'},
      {id: 'PPSA00003', title: 'Twin Souls', work: 1}, {id: 'PPSA00004', title: 'Twin Souls', work: 2},
      {id: 'PPSA00005', title: 'Half Moon'}
    ],
    misfiled: ['PPSA00005'],
    sony: [
      ['PPSA00001', 10, 'Far Shore 6'], ['PPSA00002', 20, 'Drum Party Demo'], ['PPSA00003', 30, 'Twin Souls'],
      ['PPSA00004', 30, 'Twin Souls'], ['PPSA00005', 40, 'Mars Base'],
      ['PPSA00011', 11, 'Far Shore 6'], // another concept
      ['CUSA00012', 10, 'Far Shore 6'], // another console
      ['PPSA00013', 10, 'Far Shore 6 Demo'],
      ['PPSA00014', 10, 'Far Shore 6 デジタルアートブック'],
      ['PPSA00015', 10, 'TetVMC'],
      ['PPSA00016', 20, 'Drum Party Demo'], // the catalog lists the demo, and it is still one
      ['PPSA00017', 30, 'Twin Souls'], // two works
      ['PPSA00018', 40, 'Half Moon'], // the catalog ID is misfiled
      ['PPSA00019', '', 'Far Shore 6'],
      ['PPSA00020', 10, 'Far Shore 6', 'EP']
    ]
  }), {PPSA00020: 'PPSA00001'});
});

test('an exact name wins over an edition, then the same region, then the listed game', async (t) => {
  assert.deepEqual(await indexOf(t, {
    games: [
      {id: 'PPSA00001', title: 'Iron Tide Complete Edition', work: 1}, {id: 'PPSA00002', title: 'Iron Tide', work: 2},
      {id: 'PPSA00003', title: 'Paper Moon', work: 3}
    ],
    twins: [{id: 'PPSA00004', title: 'Paper Moon', work: 3}],
    sony: [
      ['PPSA00001', 10, 'Iron Tide Complete Edition', 'EP'], ['PPSA00002', 10, 'Iron Tide'],
      ['PPSA00003', 20, 'Paper Moon', 'UP'], ['PPSA00004', 20, 'Paper Moon', 'EP'],
      ['PPSA00011', 10, 'Iron Tide', 'EP'],
      ['PPSA00012', 20, 'Paper Moon', 'EP'], ['PPSA00013', 20, 'Paper Moon', 'JP']
    ]
  }), {PPSA00011: 'PPSA00002', PPSA00012: 'PPSA00004', PPSA00013: 'PPSA00003'});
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
  writeFileSync(repo.file, readFileSync(repo.file, 'utf8').replace('PPSA0000100002', 'PPSA0000100003'));
  assert.equal(repo.run('--check').status, 1);
});

test('--check fails on a title that disagrees with Sony until somebody reviews it', async (t) => {
  for (const [title, name] of [['Unicorn King', 'Mars Base'], ['Type Final 3', 'TYPE FINAL II'], ['Mars Base', '火星基地']]) {
    const contents = {games: [{id: 'PPSA00001', title}], sony: [['PPSA00001', 10, name], ['PPSA00002', 10, title]]};
    const repo = repository(t, contents);
    repo.run('--write');
    assert.deepEqual(await repo.index(), {}, 'nothing leads to a title in doubt');
    const {status, stderr} = repo.run('--check');
    assert.equal(status, 1);
    assert.match(stderr, /PPSA00001/);

    for (const settled of [{reviewed: {PPSA00001: 'the same game'}}, {misfiled: ['PPSA00001']}]) {
      const after = repository(t, {...contents, ...settled});
      after.run('--write');
      assert.equal(after.run('--check').status, 0);
    }
  }
});

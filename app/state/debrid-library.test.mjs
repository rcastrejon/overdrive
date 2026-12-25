import assert from 'node:assert/strict';
import {register} from 'node:module';
import test from 'node:test';

register(new URL('./download-queue-test-loader.mjs', import.meta.url), import.meta.url);
const {entriesOf, entryRelease} = await import('./debrid-library.js');

const file = (id, name, sizeBytes, folder = '') => ({name, folder, sizeBytes,
  url: `https://api.torbox.app/v1/api/torrents/requestdl?torrent_id=7&file_id=${id}`});
const shape = entries => entries.map(({name, folder, sizeBytes, files}) => ({name, folder, sizeBytes, files: files.map(({name}) => name)}));

test('each file is its own entry, largest first', () => {
  assert.deepEqual(shape(entriesOf([file(1, 'readme.nfo', 10), file(2, 'game.pkg', 900, 'base')])), [
    {name: 'game.pkg', folder: 'base', sizeBytes: 900, files: ['game.pkg']},
    {name: 'readme.nfo', folder: '', sizeBytes: 10, files: ['readme.nfo']},
  ]);
});

test('the volumes of a RAR are one entry, in volume order', () => {
  // Ten volumes, so a sort by name would put part10 before part2; listed backwards as well.
  const volumes = Array.from({length: 10}, (_, index) => file(index, `Game.part${index + 1}.rar`, 100)).reverse();
  const entries = entriesOf([...volumes, file(20, 'patch.pkg', 50)]);
  assert.deepEqual(entries.map(({name, sizeBytes, files}) => [name, sizeBytes, files.length]), [['Game.rar', 1000, 10], ['patch.pkg', 50, 1]]);
  assert.deepEqual(entries[0].files.map(({name}) => name), Array.from({length: 10}, (_, index) => `Game.part${index + 1}.rar`));
});

test('zero-padded numbers and an upper-case extension still make a set', () => {
  assert.deepEqual(shape(entriesOf([file(1, 'Game.part01.RAR', 5), file(2, 'Game.part02.RAR', 5)])),
    [{name: 'Game.rar', folder: '', sizeBytes: 10, files: ['Game.part01.RAR', 'Game.part02.RAR']}]);
});

test('volumes with a gap, a missing first, a repeat or no second one stay single', () => {
  for (const numbers of [[1, 3], [2, 3], [1, 1, 2], [1]]) {
    const entries = entriesOf(numbers.map((number, index) => file(index, `Game.part${number}.rar`, 5)));
    assert.deepEqual(entries.map(({files}) => files.length), numbers.map(() => 1), numbers.join());
  }
});

test('volumes of another folder or another name are another set', () => {
  const entries = entriesOf([
    file(1, 'Game.part1.rar', 5, 'a'), file(2, 'Game.part2.rar', 5, 'a'),
    file(3, 'Game.part1.rar', 4, 'b'), file(4, 'Game.part2.rar', 4, 'b'),
    file(5, 'Update.part1.rar', 3, 'a'), file(6, 'Update.part2.rar', 3, 'a'),
  ]);
  assert.deepEqual(entries.map(({name, folder}) => `${folder}/${name}`), ['a/Game.rar', 'b/Game.rar', 'a/Update.rar']);
});

test('a single file becomes a release named after it', () => {
  const [entry] = entriesOf([file(0, 'game.pkg', 900)]);
  const {id, ...release} = entryRelease(entry);
  assert.match(id, /^link-/);
  assert.deepEqual(release, {filename: 'game.pkg', url: entry.files[0].url, format: 'pkg', sizeBytes: 900, title: 'game.pkg', link: true});
});

test('a set becomes the queue\'s own set, one source per volume', () => {
  const [entry] = entriesOf([file(1, 'Game.part1.rar', 60), file(2, 'Game.part2.rar', 40)]);
  const release = entryRelease(entry);
  assert.match(release.id, /^set-[0-9a-f]+$/);
  assert.equal(release.filename, release.id);
  assert.deepEqual([release.format, release.title, release.link, release.sizeBytes], ['archive-set', 'Game.rar', true, 100]);
  assert.deepEqual(release.parts.map(({number, sources}) => [number, sources.length, sources[0].url, sources[0].sizeBytes]),
    [[1, 1, entry.files[0].url, 60], [2, 1, entry.files[1].url, 40]]);
});

test('the same pick always has the same id, and another pick another', () => {
  const set = first => entryRelease(entriesOf([file(first, 'Game.part1.rar', 60), file(first + 1, 'Game.part2.rar', 40)])[0]).id;
  assert.equal(set(1), set(1));
  assert.notEqual(set(1), set(5));
  const single = id => entryRelease(entriesOf([file(id, 'game.pkg', 1)])[0]).id;
  assert.equal(single(1), single(1));
  assert.notEqual(single(1), single(2));
});

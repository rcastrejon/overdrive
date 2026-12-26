#!/usr/bin/env node
// Writes app/data/title-ids.js: the title IDs the catalog does not list, by the catalog ID of the same game.
//
// A game has one title ID per region and the catalog lists one or two, so a file from another region
// carries an ID the app cannot find. Sony groups a game's IDs under a concept, but a concept also holds
// demos, soundtracks and sometimes other games. An ID enters only when it shares concept, console and
// name with exactly one catalog game: a wrong cover is worse than none.
//
//   node tools/title-ids.mjs            what it would write, and what it leaves out
//   node tools/title-ids.mjs --write    from the newest list, whose commit the file records
//   node tools/title-ids.mjs --check    exits 1 when the file is stale against the commit it records, or
//                                       when a catalog title disagrees with Sony's name for its ID
//   --lists DIR                         reads DIR/PS4.tsv and DIR/PS5.tsv instead of GitHub
//
// Run it after the importers, before a build. A disagreement is settled by hand: the ID goes to
// tools/title-ids-reviewed.json when it is the same game or a collection that holds it, and to
// app/data/misfiled-ids.js when it is another game.
//
// The lists are andshrew/PlayStation-Titles (MIT).
import {register} from 'node:module';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = resolve(root, 'app');
const out = resolve(app, 'data/title-ids.js');
const {values: options} = parseArgs({options: {write: {type: 'boolean'}, check: {type: 'boolean'}, lists: {type: 'string'}}});

register(pathToFileURL(resolve(app, 'state/download-queue-test-loader.mjs')).href, pathToFileURL(`${root}/`).href);
const {games, twins} = await import(pathToFileURL(resolve(app, 'data/catalog.js')).href);
const {misfiledIds} = await import(pathToFileURL(resolve(app, 'data/misfiled-ids.js')).href);
const reviewed = JSON.parse(readFileSync(resolve(root, 'tools/title-ids-reviewed.json'), 'utf8'));

// Without I and X, which are letters in too many names (Mega Man X, SPY x ANYA).
const ROMAN = {ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16};
// Only Latin letters lose their accents: in Japanese the mark is part of the letter.
const plain = (name) => name.replace(/[™®©℠]/g, ' ').normalize('NFD').replace(/([a-z])\p{M}+/giu, '$1').normalize('NFKC')
  .toLowerCase().replace(/&/g, ' and ').replace(/['’`]|(?<=\d),(?=\d{3})/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
  .split(' ').map((word) => ROMAN[word] ?? word).join(' ');

// tools/catalog_editions.py's words, except "remastered": a remaster has its own cover.
const EDITION = /\b(?:ultimate|deluxe|complete|definitive|standard|digital|premium|gold|special|collectors?|enhanced|directors cut|game of the year|goty|anniversary|launch|legendary|console|cross gen|bundle|edition|ps4|ps5|the|and)\b/g;
const withoutEdition = (name) => plain(name).replace(EDITION, ' ').replace(/ +/g, ' ').trim();
const glued = (name) => name.replaceAll(' ', '');

// Matched against plain(). Words that are also part of real titles are left out (Family Fun Pack, art
// of rally, Alpha Mission): the name must equal the catalog's, so they would only turn those away.
const NOT_A_GAME = new RegExp([
  String.raw`\b(?:demo|trial|beta|playtest|(?:closed|open|online|network|tech|internal) test|test ver(?:sion)?)\b`,
  String.raw`\b(?:soundtracks?|ost|art ?books?|digital art|dynamic theme|ps[45] theme|avatar set|dlc|add on|season pass|bonus content)\b`,
  '体験版|試遊版|試用版|お試し|デモ版|トライアル版|ベータ版|テスト版|βテスト|サウンドトラック|サントラ|アートブック|設定資料集|美術集|テーマ$|アバター$|特典',
  '體驗版|体验版|試玩|试玩|測試|测试|原聲|原声|音乐集|設定集|设定集|艺术集|藝術集',
  '체험판|데모|베타|테스트|사운드 ?트랙|아트북|테마$|아바타$',
].join('|'));

const all = [...games, ...twins];
const inCatalog = new Set(all.map((game) => game.id));
const workOf = (game) => game.work ?? game.id;

const current = existsSync(out) ? readFileSync(out, 'utf8') : '';
const LIST = 'github.com/andshrew/PlayStation-Titles';
const recorded = current.match(new RegExp(`${LIST} at (\\S+)`))?.[1];
if (options.check && !options.lists && !/^[0-9a-f]{40}$/.test(recorded)) {
  console.error('title-ids: app/data/title-ids.js names no commit of the list, run "node tools/title-ids.mjs --write"');
  process.exit(1);
}
const commit = options.check ? recorded : options.lists ? 'local-files' : await download(
  'https://api.github.com/repos/andshrew/PlayStation-Titles/commits/main', {accept: 'application/vnd.github.sha'});
const lists = await Promise.all(['PS4', 'PS5'].map((console) => options.lists
  ? readFileSync(resolve(options.lists, `${console}.tsv`), 'utf8')
  : download(`https://raw.githubusercontent.com/andshrew/PlayStation-Titles/${commit}/${console}_Titles.tsv`)));
const sony = new Map(lists.flatMap(parseList).map((title) => [title.id, title]));

const disagreements = all.filter((game) => sony.has(game.id) && !misfiledIds.includes(game.id) && !Object.hasOwn(reviewed, game.id)
  && !agree(game.title, sony.get(game.id).name));
const untrusted = new Set([...misfiledIds, ...disagreements.map((game) => game.id)]);

const trusted = all.filter((game) => sony.get(game.id)?.concept && !untrusted.has(game.id));
const byConcept = Map.groupBy(trusted, (game) => conceptOf(sony.get(game.id)));
const index = new Map();
const leftOut = new Map();
for (const title of sony.values()) {
  const related = byConcept.get(conceptOf(title));
  if (!title.concept || !related || inCatalog.has(title.id)) continue;
  const {game, reason} = match(title, related);
  if (game) index.set(game.id, [...index.get(game.id) ?? [], title.id.slice(4)]);
  else leftOut.set(reason, [...leftOut.get(reason) ?? [], title]);
}
const rows = [...index].map(([id, others]) => id + others.sort().join('')).sort();
const count = [...index.values()].reduce((sum, others) => sum + others.length, 0);
const text = `// Generated by tools/title-ids.mjs: the title IDs of the catalog's games that the catalog does not list.
// Each row is a catalog ID and the five digits of the same game's other IDs on the same console.
// From ${LIST} at ${commit}
// (MIT, Copyright (c) 2022 andshrew).

var titleIds = ${JSON.stringify(rows.join(' '))};

export { titleIds };
`;

if (disagreements.length) {
  console.error(`title-ids: ${disagreements.length} catalog titles disagree with Sony's name and nobody has reviewed them:`);
  for (const game of disagreements) console.error(`  ${game.id} "${game.title}" is "${sony.get(game.id).name}" (${sony.get(game.id).content})`);
}
if (options.check) {
  if (current !== text) console.error('title-ids: app/data/title-ids.js is stale, run "node tools/title-ids.mjs --write"');
  if (current !== text || disagreements.length) process.exit(1);
  console.log(`title-ids: up to date (${count} IDs)`);
} else {
  console.log(`title-ids: ${count} IDs for ${index.size} catalog games, ${Math.round(text.length / 1024)} KiB, from ${commit}`);
  for (const [reason, titles] of leftOut) {
    console.log(`  left out, ${reason}: ${titles.length}`);
    for (const title of titles.slice(0, 3)) console.log(`    ${title.id} "${title.name}"`);
  }
  if (options.write) writeFileSync(out, text);
  console.log(options.write ? 'title-ids: wrote app/data/title-ids.js' : 'title-ids: nothing written, --write writes it');
}

async function download(url, headers) {
  const response = await fetch(url, {headers});
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

function parseList(text) {
  return text.split(/\r?\n/).slice(1).filter(Boolean).map((line) => {
    const [id, concept, name, content, region] = line.split('\t');
    return {id: id.slice(0, 9), concept, name: name.replace(/^"(.*)"$/, '$1').replaceAll('""', '"'), content, region};
  });
}

function conceptOf(title) {
  return title.id.slice(0, 4) + title.concept;
}

function match(title, related) {
  if (NOT_A_GAME.test(plain(title.name))) return {reason: 'a demo or an extra'};
  const exact = related.filter((game) => plain(game.title) === plain(title.name));
  const edition = glued(withoutEdition(title.name));
  const named = exact.length ? exact : related.filter((game) => edition && glued(withoutEdition(game.title)) === edition);
  if (!named.length) return {reason: 'no catalog game of its concept has its name'};
  if (new Set(named.map(workOf)).size > 1) return {reason: 'more than one catalog game has its name'};
  // "games" comes before "twins" in the catalog's order. UP and UB are both the Americas: the first letter says the region.
  const sameRegion = named.find((game) => title.region && sony.get(game.id).region[0] === title.region[0]);
  return {game: sameRegion ?? named[0]};
}

// The numbers are the same, and the words are glued differently or more than half of the shorter name's are shared.
function agree(title, name) {
  const numbers = (text) => (withoutEdition(text).match(/\p{N}+/gu) ?? []).sort().join();
  if (numbers(title) !== numbers(name)) return false;
  const [a, b] = [glued(plain(title)), glued(plain(name))];
  if (a.includes(b) || b.includes(a)) return true;
  const words = (text) => new Set(withoutEdition(text).split(' ').filter((word) => !/^(?:a|of|in|for|to|game)$/.test(word)));
  const [x, y] = [words(title), words(name)];
  return x.intersection(y).size > Math.min(x.size, y.size) / 2;
}

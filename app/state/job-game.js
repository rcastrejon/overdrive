// The catalog game a download most likely is, worked out each time from what its job already holds. A
// link's job names no game (link-download.js), so its file names decide: a title ID first, then the
// title they start with. It can be wrong, and that is fine: a likely cover is worth more than an empty
// row. Nothing is stored on the job, so a better answer reaches the rows already in the list.

import { getGame } from './catalog.js';
import { LINK_GAME, fileNameOf, formatOf } from './link-download.js';
import { games, twins } from '../data/catalog.js';
import { misfiledIds } from '../data/misfiled-ids.js';
import { titleIds } from '../data/title-ids.js';

  var TITLE_ID = /(?<![A-Z0-9])(?:PPSA|CUSA)\d{5}(?![A-Z0-9])/g;
  var EXTENSION = /\.\d*[a-z][a-z0-9]{0,7}$/i;
  // What a release's name carries besides the title: tags in brackets, IDs, versions and firmwares (4.xx).
  var NOT_TITLE = /\[[^\]]*\]|\([^)]*\)|(?:PPSA|CUSA)\d{5}|\bv?\d{1,2}(?:\.\d+)+|\b\d{1,2}\.?xx/gi;
  var NUMERALS = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9" };
  var once = (build) => {
    let value;
    return () => value ??= build();
  };
  // The catalog's ID by each ID it lacks, usually another region's (tools/title-ids.mjs).
  var catalogIds = once(() => {
    const ids = new Map();
    for (const row of titleIds.split(" "))
      for (let at = 10; at < row.length; at += 5) ids.set((row[9] === "C" ? "CUSA" : "PPSA") + row.slice(at, at + 5), row.slice(0, 9));
    return ids;
  });
  function gameWithId(id) {
    if (misfiledIds.includes(id)) return null;
    return getGame(id) ?? getGame(catalogIds().get(id)) ?? null;
  }
  function wordsOf(text) {
    const words = text.replace(/([a-z])([A-Z])/g, "$1 $2").normalize("NFD").replace(/[\u0300-\u036f'\u2019\u2122\xAE]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return (words[0] === "the" ? words.slice(1) : words).map((word) => NUMERALS[word] ?? word);
  }
  // The most popular first. The main list wins over its other editions.
  var titles = once(() => {
    // A Japanese title can leave only "2" or "DX", which any file could match.
    const all = [...games, ...twins].map((game) => [wordsOf(game.title).join(" "), game]).filter(([title]) => /[a-z]{3}/.test(title));
    const exact = new Map([...all].reverse().map(([title, game]) => [title.replaceAll(" ", ""), game]));
    return { all: all.sort((a, b) => (b[1].recommendations ?? 0) - (a[1].recommendations ?? 0)), exact };
  });
  // The title that is the whole name, else one that starts with it, else the longest the name starts with.
  function gameTitled(name) {
    if (formatOf(name) === "binary" && EXTENSION.test(name)) return null;
    const words = wordsOf(name.replace(EXTENSION, "").replace(NOT_TITLE, " "));
    const { all, exact } = titles();
    const whole = exact.get(words.join(""));
    if (whole) return whole;
    // One word starts too many titles.
    const start = `${words.join(" ")} `;
    const longer = words.length > 1 && all.find(([title]) => title.startsWith(start));
    if (longer) return longer[1];
    for (let count = words.length - 1; count > 0; count--) {
      const game = exact.get(words.slice(0, count).join(""));
      // "Nioh 3" is not Nioh.
      if (game && !/^[2-9]$/.test(words[count])) return game;
    }
    return null;
  }
  function namesOf({ release, title, fileName, options }) {
    // A link that named no file was named by the address it led to, which the queue keeps.
    return [release.filename, release.parts?.[0]?.sources[0]?.filename, title, fileName, options?.url && fileNameOf(options.url)].filter(Boolean);
  }
  function likelyGame(names) {
    for (const id of names.flatMap((name) => name.toUpperCase().match(TITLE_ID) ?? [])) {
      const game = gameWithId(id);
      if (game) return game;
    }
    for (const name of names) {
      const game = gameTitled(name);
      if (game) return game;
    }
    return null;
  }
  // By the names: the queue makes new jobs on every progress update.
  var known = new Map();
  /** The catalog game of a queue's job, or null when nothing in its names tells. */
  function gameOf(job2) {
    if (job2.gameId !== LINK_GAME) return getGame(job2.gameId) ?? null;
    const names = namesOf(job2);
    const key = names.join("\n");
    if (!known.has(key)) known.set(key, likelyGame(names));
    return known.get(key);
  }

export { gameOf };

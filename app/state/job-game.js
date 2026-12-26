// The catalog game a download is of, worked out each time from what its job already holds. A link's job
// names no game (link-download.js), so the title IDs in its file names decide, and only when they leave
// no doubt: another game's cover is worse than none. Nothing is stored on the job, so a better answer
// reaches the rows already in the list.

import { getGame } from './catalog.js';
import { LINK_GAME, fileNameOf, formatOf } from './link-download.js';
import { misfiledIds } from '../data/misfiled-ids.js';
import { titleIds } from '../data/title-ids.js';

  var TITLE_ID = /(?<![A-Z0-9])(?:PPSA|CUSA)\d{5}(?![A-Z0-9])/g;
  // A version ends a name too ("v1.06"), so an extension has a letter.
  var EXTENSION = /\.\d*[a-z][a-z0-9]{0,7}$/i;
  var misfiled = new Set(misfiledIds);
  // A guide or a list of files can carry a game's ID without being the game.
  function idsIn(name) {
    const ids = name.toUpperCase().match(TITLE_ID);
    return ids && (formatOf(name) !== "binary" || !EXTENSION.test(name)) ? ids : [];
  }
  // A release's file names never change, and a split archive has one for each volume: read once, not on
  // every progress update of the queue.
  var releaseIds = new WeakMap();
  function idsOf({ release, title, fileName, options }) {
    if (!releaseIds.has(release)) {
      const volumes = (release.parts ?? []).flatMap((part) => part.sources.map((source) => source.filename));
      releaseIds.set(release, [release.filename, ...volumes].flatMap(idsIn));
    }
    // A link that named no file was named by the address it led to, which the queue keeps.
    const others = [title, fileName, options?.url && fileNameOf(options.url)].filter(Boolean);
    return [...releaseIds.get(release), ...others.flatMap(idsIn)];
  }
  // The catalog's ID of the game an ID it lacks belongs to, usually another region's. Read on the first
  // such ID: most sessions meet none.
  var catalogIds;
  function catalogIdOf(id) {
    if (!catalogIds) {
      catalogIds = new Map();
      for (const row of titleIds.split(" "))
        for (let at = 9; at < row.length; at += 5) catalogIds.set(row.slice(0, 4) + row.slice(at, at + 5), row.slice(0, 9));
    }
    return catalogIds.get(id);
  }
  // The game an ID stands for, or null.
  function gameWithId(id) {
    if (misfiled.has(id)) return null;
    return getGame(id) ?? getGame(catalogIdOf(id)) ?? null;
  }
  /** The catalog game of a queue's job, or null when it is not known. */
  function gameOf(job2) {
    if (job2.gameId !== LINK_GAME) return getGame(job2.gameId) ?? null;
    const [first, ...others] = [...new Set(idsOf(job2))].map(gameWithId);
    const same = (game) => game === first || Boolean(game?.work) && game.work === first.work;
    return first && others.every(same) ? first : null;
  }

export { gameOf };

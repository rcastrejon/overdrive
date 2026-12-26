// The buttons of a row in Downloads and the focus keys the D-pad moves between: information, the
// primary one and the X. It takes the row's catalog game, or null when it is not known: a button that
// leads to the game's page exists only with a game to open. No JSX here, so Node can test it.

import { STALE_PARTIAL, cause } from './errors.js';
import { BUSY } from '../state/download-queue.js';
import { LINK_GAME } from '../state/link-download.js';

  var primaryKey = (id) => `downloads:${id}`;
  var keyFor = (id, kind) => kind === "info" ? `downloads-info:${id}` : kind === "delete" ? `downloads-cancel:${id}` : primaryKey(id);
  function primary({ gameId, state, error: error2 }, game, run, openGame) {
    if (state === "pausing") return { icon: "pause", label: "downloads.action.pausing", onPress: () => {
    } };
    if (BUSY.includes(state)) return { icon: "pause", label: "downloads.action.pause", onPress: () => run("pause") };
    if (["paused", "failed"].includes(state) && STALE_PARTIAL.test(cause(error2))) return { icon: "download", label: "downloads.action.restart", onPress: () => run("restart") };
    if (state === "paused") return { icon: "play", label: "downloads.action.resume", onPress: () => run("resume") };
    if (state === "failed") return { icon: "download", label: "downloads.action.retry", onPress: () => run("resume") };
    if (state === "downloaded") return { icon: "circleCheck", label: "downloads.action.install", onPress: () => run("register") };
    // A game's page finds the browser check by the job's gameId, so it cannot continue a link's.
    if (!game || state === "awaiting-browser" && gameId === LINK_GAME) return null;
    if (state === "awaiting-browser") return { icon: "play", label: "downloads.action.continueOnPage", onPress: openGame, page: true };
    return { icon: "chevronRight", label: "downloads.action.gamePage", onPress: openGame, page: true };
  }
  // A primary button that already opens the game page needs no information button beside it.
  var infoShown = (job2, game) => Boolean(game) && !primary(job2, game)?.page;
  // The button that stands for the row wherever focus is sent to it: the X is all some rows have.
  var mainKey = (job2, game) => keyFor(job2.id, primary(job2, game) ? "primary" : infoShown(job2, game) ? "info" : "delete");
  // Where Up or Down lands in a neighbouring row, by the button it leaves from: the same button, or the
  // row's main one where it has no such button. Plain keys, so a row redraws only when they change:
  // the jobs themselves are new objects on every progress update.
  var linksOf = (job2, game) => ({ info: infoShown(job2, game) ? keyFor(job2.id, "info") : mainKey(job2, game), primary: mainKey(job2, game), delete: keyFor(job2.id, "delete") });
  var sameLinks = (a, b) => a === b || Boolean(a && b) && a.info === b.info && a.primary === b.primary && a.delete === b.delete;

export { infoShown, keyFor, linksOf, mainKey, primary, primaryKey, sameLinks };

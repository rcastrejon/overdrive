// TorBox (issue #20): a magnet or a link another host refuses is handed to TorBox's API, which
// fetches it on its own servers and then gives a direct link to the file, which the normal queue
// downloads. TorBox keeps what it fetched, so pasting the same magnet again is instant.
//
// The API key is the user's own, saved on the console (download-services.js); nothing is sent
// anywhere else. Every call answers { success, error, detail, data }; only data is returned.

import { linkInput } from './link-download.js';

  var API = "https://api.torbox.app";
  // What TorBox keeps, by kind: its endpoints, and the parameter that names an item to them.
  var KINDS = {
    torrent: { path: "/v1/api/torrents", idParam: "torrent_id" },
    web: { path: "/v1/api/webdl", idParam: "web_id" },
    usenet: { path: "/v1/api/usenet", idParam: "usenet_id" }
  };
  // Http's own limit. A thousand items without their files are about 1 MB, and one item with
  // thousands of files can be as much.
  var LIBRARY_BYTES = 4 * 1024 * 1024;
  // A cached file is ready in a second or two; one TorBox has to fetch waits this long at most,
  // then the user can add it again later (TorBox keeps fetching it in the meantime).
  var WAIT_MS = 30 * 60e3;
  var FIRST_MS = 2e3;
  var THEN_MS = 5e3;

  var FAILED = /^(error|failed|missingfiles|uploaderror|downloaderror)$/i;

  // The plan, not the key: TorBox answers this with HTTP 403, the same code as a refused key.
  function planRestricted(json) {
    const text = `${json?.error || ""} ${json?.detail || ""}`;
    return /PLAN_RESTRICTED|not available on your plan/i.test(text);
  }

  class PlanRestricted extends Error {}

  function message(json, status) {
    const detail = json && typeof json.detail === "string" ? json.detail.trim() : "";
    const error = json && typeof json.error === "string" ? json.error : "";
    if (/BAD_TOKEN|AUTH_ERROR|BAD_API_KEY|INVALID_TOKEN/i.test(error + detail))
      return "TorBox rejected the API key. Enter it again in the download settings.";
    // A free plan gets 403 PLAN_RESTRICTED_FEATURE from webdl (found on the console, 2026-10-27):
    // the key is good, so asking for it again would send the player in a circle.
    if (planRestricted(json))
      return "TorBox's web downloads need a paid plan. Upgrade the account or use another source.";
    if (/TOO_MANY|RATE_LIMIT/i.test(error + detail)) return "TorBox is rate limiting the key. Try again in a minute.";
    return detail || (error ? `TorBox: ${error}.` : `TorBox answered HTTP ${status}.`);
  }

  function refusal(json, status) {
    const text = message(json, status);
    return planRestricted(json) ? new PlanRestricted(text) : new Error(text);
  }

  // The torrent or web download an answer names, whatever the endpoint calls it.
  function createdId(kind, data) {
    const item = Array.isArray(data) ? data[0] : data;
    if (!item || typeof item !== "object") return null;
    const id = item[KINDS[kind].idParam] ?? item.webdownload_id ?? item.id;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  function listItem(kind, data) {
    const item = Array.isArray(data) ? data.find((entry) => entry && (entry.id ?? entry.torrent_id ?? entry.web_id)) ?? data[0] : data;
    return item && typeof item === "object" ? item : null;
  }

  // Whether the item is fetched and ready: TorBox's own flag, its state, or full progress.
  function ready(item) {
    if (!item) return false;
    if (item.download_finished === true || item.download_present === true) return true;
    if (typeof item.download_state === "string" && /^(cached|completed|uploading)$/i.test(item.download_state)) return true;
    return Number(item.progress) >= 1 && Number(item.size) > 0;
  }

  function failed(item) {
    if (!item) return "";
    const state = String(item.download_state ?? "");
    if (!FAILED.test(state)) return "";
    return `TorBox could not fetch it (${state.toLowerCase()}).`;
  }

  // The file to download: the largest one, so a release's own .nfo or sample is passed over.
  function pickFile(files) {
    if (!Array.isArray(files)) return null;
    let best = null;
    for (const file of files) {
      if (!file || !Number.isSafeInteger(file.id)) continue;
      const size = Number(file.size) || 0;
      if (!best || size > (Number(best.size) || 0)) best = file;
    }
    return best;
  }

  function baseName(value) {
    const text = String(value ?? "");
    const cut = text.slice(text.lastIndexOf("/") + 1);
    return cut || text;
  }

  // An item of the account as the library lists it. `download_finished` stays true for one TorBox has
  // since dropped from its servers, so only `download_present` makes it ready; `progress` is null when
  // nothing more is coming. The date stays TorBox's ISO text: the console's engine has no Date.parse.
  function libraryItem(kind, item) {
    const isReady = item.download_present === true;
    const stopped = item.download_finished === true || Boolean(failed(item));
    return {
      key: `${kind}:${item.id}`,
      kind,
      id: item.id,
      name: String(item.name ?? ""),
      sizeBytes: Number(item.size) || 0,
      addedAt: String(item.created_at ?? ""),
      ready: isReady,
      progress: isReady ? 1 : stopped ? null : Number(item.progress) || 0
    };
  }

  /**
   * The file a library URL stands for ({ kind, id, fileId }), or null for any other URL. files() gives
   * these instead of download links, which carry the key and stop working hours later.
   */
  function fileReference(url) {
    const match = /^https:\/\/api\.torbox\.app(\/v1\/api\/[a-z]+)\/requestdl\?([a-z_]+)=([1-9]\d{0,14})&file_id=(\d{1,15})$/.exec(url ?? "");
    const kind = match && Object.keys(KINDS).find((name) => KINDS[name].path === match[1] && KINDS[name].idParam === match[2]);
    return kind ? { kind, id: Number(match[3]), fileId: Number(match[4]) } : null;
  }

  function createTorbox({ http, key, wait = (ms) => new Promise((resolve2) => setTimeout(resolve2, ms)), now = Date.now, timeoutMs = WAIT_MS }) {
    if (!key) throw new Error("TorBox is not set up.");

    const redact = (text) => String(text).split(key).join("***").split(encodeURIComponent(key)).join("***");

    // A network error may name the URL, and requestdl's carries the key.
    async function call(path, options) {
      try {
        return await send(path, options);
      } catch (error) {
        const text = redact(error.message);
        if (text === error.message) throw error;
        throw Object.assign(new Error(text), { name: error.name });
      }
    }

    async function send(path, { method = "GET", form, signal, maxBytes = 1024 * 1024 } = {}) {
      const response = await http.request(API + path, {
        method,
        signal,
        maxBytes,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
        },
        ...(form ? { body: form } : {})
      });
      const text = await response.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
      }
      // The reason a link is refused is in the body, and nowhere else: a torrent or a web download
      // that fails says only "Conversion failed" to the user (catalog-torbox.js). Log the endpoint
      // without its query (requestdl carries the key there) and the body without the key in it.
      if (!response.ok || json?.success === false)
        console.log(`[torbox] ${path.split("?")[0]}: HTTP ${response.status} ${redact(text).slice(0, 300)}`);
      // Whatever the body says, these two are the key — unless the plan is the one refusing it.
      if (response.status === 401 || response.status === 403)
        throw planRestricted(json) ? refusal(json, response.status)
          : new Error("TorBox rejected the API key. Enter it again in the download settings.");
      if (!json || typeof json !== "object") throw new Error(`TorBox answered HTTP ${response.status}.`);
      if (!json.success) throw refusal(json, response.status);
      return json.data;
    }

    // Adds the link or magnet: a magnet is a torrent, anything else a web download. Both answer
    // with the item's id, which the status and the download link are asked for by.
    async function create(input, { signal } = {}) {
      const parsed = linkInput(input);
      if (parsed.kind === "magnet") {
        const data = await call(`${KINDS.torrent.path}/createtorrent`, { method: "POST", form: `magnet=${encodeURIComponent(parsed.value)}`, signal });
        const id = createdId("torrent", data);
        if (!id) throw new Error("TorBox took the magnet but named no torrent.");
        return { kind: "torrent", id };
      }
      const data = await call(`${KINDS.web.path}/createwebdownload`, { method: "POST", form: `link=${encodeURIComponent(parsed.value)}`, signal });
      const id = createdId("web", data);
      if (!id) throw new Error("TorBox took the link but named no download.");
      return { kind: "web", id };
    }

    async function status({ kind, id }, { signal } = {}) {
      const data = await call(`${KINDS[kind].path}/mylist?id=${id}`, { signal });
      return listItem(kind, data);
    }

    // Waits until TorBox has the file, reporting progress as a fraction of the item's size.
    async function fetched(created, { onProgress, signal } = {}) {
      const end = now() + timeoutMs;
      let pause = FIRST_MS;
      for (;;) {
        const item = await status(created, { signal });
        if (!item) throw new Error("TorBox does not list the download any more.");
        const failure = failed(item);
        if (failure) throw new Error(failure);
        if (ready(item) && pickFile(item.files)) return item;
        if (onProgress) onProgress({ progress: Number(item.progress) || 0, state: String(item.download_state ?? "") });
        if (signal?.aborted) throw new Error("Cancelled.");
        if (now() >= end)
          throw new Error("TorBox is still fetching it. Add it again later: TorBox keeps working on it.");
        await wait(pause);
        pause = THEN_MS;
      }
    }

    // The direct link to one file, valid for a few hours and carrying the key.
    async function link({ kind, id }, file, { signal } = {}) {
      const { path, idParam } = KINDS[kind];
      const data = await call(`${path}/requestdl?token=${encodeURIComponent(key)}&${idParam}=${id}&file_id=${file.id}`, { signal });
      if (typeof data !== "string" || !/^https?:\/\//.test(data)) throw new Error("TorBox gave no download link for the file.");
      return data;
    }

    /** Hands the input to TorBox and waits for the file; resolves to what linkRelease() needs. */
    async function prepare(input, { onProgress, signal } = {}) {
      const created = await create(input, { signal });
      console.log(`[torbox] added ${created.kind} ${created.id}; waiting for the file`);
      const item = await fetched(created, { onProgress, signal });
      const file = pickFile(item.files);
      const url = await link(created, file, { signal });
      const filename = baseName(file.short_name || file.name);
      console.log(`[torbox] ${created.kind} ${created.id}: ${filename} ready`);
      return { url, filename, sizeBytes: Number(file.size) || 0 };
    }

    async function listed(kind, signal) {
      const data = await call(`${KINDS[kind].path}/mylist?bypass_cache=true&files=false&limit=1000`, { signal, maxBytes: LIBRARY_BYTES });
      return (Array.isArray(data) ? data : []).filter((item) => Number.isSafeInteger(item?.id)).map((item) => libraryItem(kind, item));
    }

    /** Everything in the account, newest first. */
    async function library({ signal } = {}) {
      const restricted = [];
      const lists = await Promise.all(Object.keys(KINDS).map((kind) => listed(kind, signal).catch((error) => {
        if (!(error instanceof PlanRestricted)) throw error;
        restricted.push(error);
        return [];
      })));
      // A plan without one kind has nothing of it and the others still show; without any, it is the reason.
      if (restricted.length === lists.length) throw restricted[0];
      return lists.flat().sort((a, b) => a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0);
    }

    /** The files of a library item, each with a keyless URL for direct(); none until TorBox has them. */
    async function files({ kind, id }, { signal } = {}) {
      const { path, idParam } = KINDS[kind];
      const item = await call(`${path}/myitem?id=${id}&bypass_cache=true`, { signal, maxBytes: LIBRARY_BYTES });
      if (!item) throw new Error("TorBox no longer has this download.");
      if (item.download_present !== true || !Array.isArray(item.files)) return [];
      return item.files.filter((file) => Number.isSafeInteger(file?.id)).map((file) => ({
        name: file.short_name || baseName(file.name),
        // Without the torrent's own folder, which every file in it shares.
        folder: String(file.name ?? "").split("/").slice(1, -1).join("/"),
        sizeBytes: Number(file.size) || 0,
        url: `${API}${path}/requestdl?${idParam}=${id}&file_id=${file.id}`
      }));
    }

    /** Exchanges a library file's URL for its download link. */
    async function direct(url, { signal } = {}) {
      const reference = fileReference(url);
      if (!reference) throw new Error("Not a file of a TorBox account.");
      return link(reference, { id: reference.fileId }, { signal });
    }

    return { create, status, prepare, library, files, direct };
  }

export { baseName, createTorbox, createdId, fileReference, pickFile, ready };

// The files of a download the user already has in a debrid account, as rows to pick from and as the
// releases the queue takes. It knows no service: a file is { name, folder, sizeBytes, url }, and the
// queue's resolver exchanges the url for a real link when the job starts.

import { linkId, linkRelease } from './link-download.js';

const VOLUME = /^(.+)\.part(\d+)\.rar$/i;

const entry = (name, files) => ({
  key: files[0].url, name, folder: files[0].folder,
  sizeBytes: files.reduce((sum, file) => sum + file.sizeBytes, 0), files,
});

/** One entry per file, largest first; the volumes of one RAR are a single entry when none is missing. */
function entriesOf(files) {
  const sets = new Map(), entries = [];
  for (const file of files) {
    const [, name, number] = VOLUME.exec(file.name) ?? [];
    if (!name) {
      entries.push(entry(file.name, [file]));
      continue;
    }
    const key = `${file.folder}/${name}`;
    if (!sets.has(key)) sets.set(key, { name, volumes: [] });
    sets.get(key).volumes.push({ number: Number(number), file });
  }
  for (const { name, volumes } of sets.values()) {
    volumes.sort((a, b) => a.number - b.number);
    const complete = volumes.length > 1 && volumes.every((volume, index) => volume.number === index + 1);
    if (complete) entries.push(entry(`${name}.rar`, volumes.map(volume => volume.file)));
    else for (const { file } of volumes) entries.push(entry(file.name, [file]));
  }
  return entries.sort((a, b) => b.sizeBytes - a.sizeBytes);
}

const fileRelease = file => linkRelease({ url: file.url, filename: file.name, sizeBytes: file.sizeBytes });

/** The release the queue downloads: the file's own, or a set (release-sets.js) of its volumes. */
function entryRelease({ name, sizeBytes, files }) {
  if (files.length === 1) return fileRelease(files[0]);
  const id = `set-${linkId(files.map(file => file.url).join('\n'))}`;
  return {
    id, filename: id, format: 'archive-set', title: name, link: true, sizeBytes,
    parts: files.map((file, index) => ({ number: index + 1, sources: [fileRelease(file)] })),
  };
}

export { entriesOf, entryRelease };

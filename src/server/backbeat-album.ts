import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { AlbumStore, Found } from '../games/backbeat/album.ts';
import { writeSafely } from './file.ts';

const FILE = 'backbeat-album.json';

const isFound = (f: unknown): f is Found =>
  !!f && typeof (f as Found).id === 'string' && typeof (f as Found).by === 'string' && typeof (f as Found).at === 'number';

export type FileAlbum = AlbumStore & { failures: number; saved(): Promise<void>; retry(): Promise<boolean> };

/**
 * The arcade's album in `dir`/backbeat-album.json. A missing file is an empty album; a broken one
 * is moved aside and the album starts empty. Each add saves the whole file, one write at a time;
 * a failed write is counted and the next add writes everything again.
 */
export async function openAlbum(dir: string, write: (path: string, data: string) => Promise<void> = writeSafely): Promise<FileAlbum> {
  const path = join(dir, FILE);
  let found: Found[] = [];
  let text: string | null = null;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  if (text !== null) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    const list = (data as { found?: unknown } | null)?.found;
    if (Array.isArray(list) && list.every(isFound)) found = list;
    else {
      await rename(path, `${path}.broken-${Date.now()}`);
      console.log(`the Backbeat album in ${dir} was broken: moved it aside, starting empty`);
    }
  }
  let queue = Promise.resolve();
  let dirty = false; // the last write failed
  const save = () =>
    (queue = queue.then(() =>
      write(path, JSON.stringify({ v: 1, found })).then(
        () => void (dirty = false),
        () => {
          dirty = true;
          album.failures++;
        },
      ),
    ));
  const album: FileAlbum = {
    failures: 0,
    found: () => found,
    add(f) {
      found = [...found, f];
      void save();
    },
    saved: () => queue,
    /** Writes again if the last write failed: true when the file holds every find. */
    async retry() {
      await queue;
      if (dirty) await save();
      return !dirty;
    },
  };
  return album;
}

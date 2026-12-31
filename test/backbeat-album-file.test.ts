import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { openAlbum } from '../src/server/backbeat-album.ts';

const temp = () => mkdtemp(join(tmpdir(), 'bb-album-'));
const FILE = 'backbeat-album.json';
/** Waits until the background saves are done. */
const settled = (a: { saved(): Promise<void> }) => a.saved();

test('a missing file is an empty album', async () => {
  const a = await openAlbum(await temp());
  expect(a.found()).toEqual([]);
  expect(a.failures).toBe(0);
});

test('an add is saved and read back', async () => {
  const dir = await temp();
  const a = await openAlbum(dir);
  a.add({ id: 'dusk-1', by: 'Ana', at: 5 });
  a.add({ id: 'chip-2', by: 'Bo', at: 6 });
  expect(a.found()).toHaveLength(2);
  await settled(a);
  const b = await openAlbum(dir);
  expect(b.found()).toEqual([
    { id: 'dusk-1', by: 'Ana', at: 5 },
    { id: 'chip-2', by: 'Bo', at: 6 },
  ]);
  expect(JSON.parse(await readFile(join(dir, FILE), 'utf8')).v).toBe(1);
});

test('a broken file is moved aside and the album starts empty', async () => {
  const dir = await temp();
  await writeFile(join(dir, FILE), '{not json');
  const a = await openAlbum(dir);
  expect(a.found()).toEqual([]);
  const files = await readdir(dir);
  expect(files.some((f) => /^backbeat-album\.json\.broken-\d+$/.test(f))).toBe(true);
  expect(await readFile(join(dir, files.find((f) => f.includes('broken'))!), 'utf8')).toBe('{not json');
});

test('a file of the wrong shape is moved aside too', async () => {
  const dir = await temp();
  await writeFile(join(dir, FILE), JSON.stringify({ v: 1, found: [{ id: 3 }] }));
  const a = await openAlbum(dir);
  expect(a.found()).toEqual([]);
  expect((await readdir(dir)).some((f) => f.includes('broken'))).toBe(true);
});

test('unknown ids and v stay in the file', async () => {
  const dir = await temp();
  await writeFile(join(dir, FILE), JSON.stringify({ v: 1, found: [{ id: 'gone-9', by: 'Old', at: 1 }] }));
  const a = await openAlbum(dir);
  a.add({ id: 'dusk-1', by: 'Ana', at: 5 });
  await settled(a);
  const saved = JSON.parse(await readFile(join(dir, FILE), 'utf8'));
  expect(saved).toEqual({ v: 1, found: [{ id: 'gone-9', by: 'Old', at: 1 }, { id: 'dusk-1', by: 'Ana', at: 5 }] });
});

test('a failed write is counted and retried on the next add', async () => {
  const dir = await temp();
  let fail = true;
  const a = await openAlbum(dir, async (path, data) => {
    if (fail) throw new Error('disk full');
    await writeFile(path, data);
  });
  a.add({ id: 'dusk-1', by: 'Ana', at: 5 });
  await settled(a);
  expect(a.failures).toBe(1);
  fail = false;
  a.add({ id: 'chip-2', by: 'Bo', at: 6 });
  await settled(a);
  expect(JSON.parse(await readFile(join(dir, FILE), 'utf8')).found).toHaveLength(2);
});

test('retry writes the album again after a failed write', async () => {
  const dir = await temp();
  let fail = true;
  const a = await openAlbum(dir, async (path, data) => {
    if (fail) throw new Error('disk full');
    await writeFile(path, data);
  });
  a.add({ id: 'dusk-1', by: 'Ana', at: 5 });
  await settled(a);
  fail = false;
  expect(await a.retry()).toBe(true);
  expect(JSON.parse(await readFile(join(dir, FILE), 'utf8')).found).toHaveLength(1);
  expect(await a.retry()).toBe(true); // nothing to do
});

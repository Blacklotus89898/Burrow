import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { Names } from '../src/server/names.ts';
import { readSave, Saver } from '../src/games/burrow/save.ts';

const FIXTURE = 'test/fixtures/v1-world/world.burrow';
const STEVE = createHash('sha256').update('a'.repeat(43)).digest('hex');
let dir: string;
const at = (f: string) => join(dir, f);
const open = () => Names.open(dir, readSave(dir)?.names ?? []);
const onDisk = () => JSON.parse(readFileSync(at('names.json'), 'utf8'));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'burrow-names-'));
  copyFileSync(FIXTURE, at('world.burrow'));
});

test('the names of an old world move over, and the old world is kept untouched', async () => {
  const names = await open();
  expect(names.find('Steve')).toEqual({ name: 'Steve', keyHash: STEVE });
  expect(onDisk()).toEqual({ version: 1, names: [{ name: 'Steve', keyHash: STEVE }, { name: 'Alex', keyHash: '' }] });
  expect(readFileSync(at('world-before-arcade.burrow'))).toEqual(readFileSync(FIXTURE));
  const { players } = readSave(dir)!;
  expect(players.map((p) => [p.name, p.x, p.slots[0]!.n])).toEqual([['Steve', 20, 12], ['Alex', 30, 3]]);
});

test('a start that was killed after the copy finishes the move, and keeps the first copy', async () => {
  writeFileSync(at('world-before-arcade.burrow'), 'the first copy');
  expect((await open()).find('Steve')?.keyHash).toBe(STEVE);
  expect(readFileSync(at('world-before-arcade.burrow'), 'utf8')).toBe('the first copy');
});

test('a new server has no names and keeps no old world', async () => {
  rmSync(at('world.burrow'));
  expect((await open()).find('Steve')).toBeUndefined();
  expect(existsSync(at('world-before-arcade.burrow'))).toBe(false);
});

test('hourly copies never delete the kept world, and it does not count as one of them', async () => {
  const names = await open();
  const save = readSave(dir)!;
  let now = 0;
  const s = new Saver(dir, () => ({ ...save, keyOf: (n) => names.find(n)?.keyHash ?? '' }), () => now);
  for (let h = 0; h < 10; h++, now += 3_600_000) await s.save();
  expect(readFileSync(at('world-before-arcade.burrow'))).toEqual(readFileSync(FIXTURE));
  // The world still has the key, so the old image can read it with the names protected.
  expect(readSave(dir)!.names).toContainEqual({ name: 'Steve', keyHash: STEVE });
});

test('names.json wins over the world; a name only the world has is added', async () => {
  writeFileSync(at('names.json'), JSON.stringify({ version: 1, names: [{ name: 'Steve', keyHash: 'new' }] }));
  const names = await open();
  expect(names.find('Steve')!.keyHash).toBe('new');
  expect(names.find('Alex')).toBeTruthy();
});

test('a damaged names.json stops the start and is not changed', async () => {
  for (const bad of ['', '{"version":1,"names":[{"name":"Ste', '{"version":2,"names":[]}', '{"version":1,"names":[{"name":5}]}']) {
    writeFileSync(at('names.json'), bad);
    await expect(open()).rejects.toThrow(/names\.json/);
    expect(readFileSync(at('names.json'), 'utf8')).toBe(bad);
  }
});

test('a claimed name is found in any case and is there after a restart', async () => {
  const names = await open();
  names.claim('Robin', 'h1');
  expect(names.find('ROBIN')).toEqual({ name: 'Robin', keyHash: 'h1' });
  expect(await names.saved()).toBe(true);
  expect((await open()).find('robin')!.keyHash).toBe('h1');
});

test('a released name is free, and stays so after a restart', async () => {
  const names = await open();
  expect(names.release('STEVE')).toBe('Steve');
  expect(names.release('nobody')).toBeNull();
  await names.saved();
  expect((await open()).find('Steve')).toEqual({ name: 'Steve', keyHash: '' });
});

test('a failed save is counted, and the next one works', async () => {
  const names = await open();
  mkdirSync(at('names.json.tmp')); // makes writing impossible, like a full disk
  names.claim('Robin', 'h1');
  expect(await names.saved()).toBe(false);
  expect(names.failures).toBe(1);
  rmSync(at('names.json.tmp'), { recursive: true });
  await names.retry();
  expect(onDisk().names).toContainEqual({ name: 'Robin', keyHash: 'h1' });
});

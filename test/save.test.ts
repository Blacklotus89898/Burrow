import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { readSave, type SaveData, Saver, writeSave } from '../src/games/burrow/save.ts';
import { B } from '../src/games/burrow/blocks.ts';
import { startingSlots } from '../src/games/burrow/rules.ts';
import { generate } from '../src/games/burrow/worldgen.ts';

let dir: string;
let data: SaveData;
const HOUR = 3_600_000;
const file = () => join(dir, 'world.burrow');
const copies = () => readdirSync(dir).filter((f) => /^world-.+\.burrow$/.test(f)).sort();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'burrow-save-'));
  data = {
    seed: 5,
    world: generate(5, 512, 256),
    players: [{ name: 'Steve', x: 10.25, y: 99, slots: startingSlots() }],
  };
});

test('write then read gives the same world and players', async () => {
  data.world.set(7, 7, B.Gold);
  await writeSave(dir, data);
  const back = readSave(dir)!;
  expect(back.seed).toBe(5);
  expect(back.players).toEqual(data.players);
  expect([back.world.w, back.world.h]).toEqual([512, 256]);
  expect(Buffer.compare(back.world.blocks, data.world.blocks)).toBe(0);
  expect(Buffer.compare(back.world.walls, data.world.walls)).toBe(0);
});

test('no file: null', () => expect(readSave(dir)).toBeNull());

test('a damaged file is an error that names the file, never a new world', async () => {
  await writeSave(dir, data);
  const good = readFileSync(file());
  const changed = Buffer.from(good);
  changed[good.length - 100] ^= 1;
  const header = Buffer.from(good);
  header[12] ^= 1;
  const body = Buffer.from(good.subarray(0, -32).toString('latin1').replace('"version":1', '"version":9'), 'latin1');
  const newer = Buffer.concat([body, createHash('sha256').update(body).digest()]);
  for (const bad of [Buffer.alloc(0), good.subarray(0, good.length / 2), changed, header, newer, Buffer.from('hello')]) {
    writeFileSync(file(), bad);
    expect(() => readSave(dir)).toThrow(/world\.burrow/);
  }
  writeFileSync(file(), newer);
  expect(() => readSave(dir)).toThrow(/version 9/);
});

test('only copies left: an error, because the world was there before', async () => {
  await new Saver(dir, () => data, () => 0).save();
  rmSync(file());
  expect(copies()).toHaveLength(1);
  expect(() => readSave(dir)).toThrow(/copy/);
});

test('a left-over world.tmp does not matter', async () => {
  await writeSave(dir, data);
  writeFileSync(join(dir, 'world.tmp'), 'half');
  expect(readSave(dir)!.seed).toBe(5);
  await writeSave(dir, data);
  expect(existsSync(join(dir, 'world.tmp'))).toBe(false);
});

test('after 8 hourly saves there are 5 copies, the newest ones; saves in between add none', async () => {
  let now = Date.UTC(2026, 0, 1);
  const s = new Saver(dir, () => data, () => now);
  for (let h = 0; h < 8; h++) {
    await s.save();
    now += HOUR / 2;
    await s.save();
    now += HOUR / 2;
  }
  expect(copies()).toHaveLength(5);
  expect(copies().at(-1)).toContain('07-00');
  // A restart does not start the hour again.
  now -= HOUR / 2;
  await new Saver(dir, () => data, () => now).save();
  expect(copies()).toHaveLength(5);
  expect(copies().at(-1)).toContain('07-00');
});

test('a failed write keeps the old file, counts, and the next try works', async () => {
  await writeSave(dir, data);
  const before = readFileSync(file());
  mkdirSync(join(dir, 'world.tmp')); // makes writing impossible, like a full disk
  const s = new Saver(dir, () => data, () => 1000);
  expect(await s.save()).toBe(false);
  expect([s.failures, s.lastOk]).toEqual([1, 0]);
  expect(readFileSync(file())).toEqual(before);
  rmSync(join(dir, 'world.tmp'), { recursive: true });
  expect(await s.save()).toBe(true);
  expect([s.failures, s.lastOk]).toEqual([1, 1000]);
});

test('two saves at the same time run one after the other, and the last state wins', async () => {
  const s = new Saver(dir, () => data, () => 0);
  const first = s.save();
  data.world.set(3, 3, B.Gold);
  await Promise.all([first, s.save()]);
  expect(readSave(dir)!.world.get(3, 3)).toBe(B.Gold);
});

test('only the copy from before the arcade left: an error too, not a new world', async () => {
  await writeSave(dir, data);
  renameSync(file(), join(dir, 'world-before-arcade.burrow'));
  expect(() => readSave(dir)).toThrow(/world-before-arcade\.burrow/);
});

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { copyFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync, gzip } from 'node:zlib';
import type { SavedPlayer } from './game.ts';
import { World } from './world.ts';
import { writeSafely } from '../../server/file.ts';
import type { Owner } from '../../server/names.ts';

const VERSION = 1;
const MAGIC = 'BRW1';
const FILE = 'world.burrow';
const COPY = /^world-(\d{4}-\d\d-\d\dT\d\d-\d\d)\.burrow$/;
const COPIES = 5;
/** Kept by names.ts when the names moved out of the world. */
const OLDEST = 'world-before-arcade.burrow';
const HOUR = 3_600_000;
const SUM = 32;

const sha = (b: Buffer) => createHash('sha256').update(b).digest();
const zip = promisify(gzip);

export interface SaveData {
  seed: number;
  world: World;
  players: SavedPlayer[];
  /** The hash of a name's key. Saved here too, so that the image from before names.json can read the world. */
  keyOf?: (name: string) => string;
}

/**
 * File: "BRW1", length of the header (4 bytes), header (JSON), blocks and walls (gzip),
 * sha256 of everything before it.
 */
export async function writeSave(dir: string, d: SaveData): Promise<void> {
  const { world } = d;
  const players = d.players.map((p) => ({ ...p, keyHash: d.keyOf?.(p.name) ?? '' }));
  const header = Buffer.from(JSON.stringify({ version: VERSION, seed: d.seed, w: world.w, h: world.h, players }));
  const cells = Buffer.concat([world.blocks, world.walls]); // a copy: the game goes on meanwhile
  const size = Buffer.alloc(4);
  size.writeUInt32LE(header.length);
  const body = Buffer.concat([Buffer.from(MAGIC), size, header, await zip(cells, { level: 4 })]);

  await writeSafely(join(dir, FILE), Buffer.concat([body, sha(body)]), join(dir, 'world.tmp'));
}

/** null only when there was never a world here. Anything unreadable is an error. */
export function readSave(dir: string): (SaveData & { names: Owner[] }) | null {
  const path = join(dir, FILE);
  if (!existsSync(path)) {
    const copies = [OLDEST, ...listCopies(dir)].filter((f) => existsSync(join(dir, f)));
    if (copies.length === 0) return null;
    throw new Error(`${path} is missing, but there is a copy of a world: ${copies.at(-1)}. Restore it, or move the copies away.`);
  }
  try {
    const all = readFileSync(path);
    const body = all.subarray(0, Math.max(0, all.length - SUM));
    if (body.length < 8 || body.toString('latin1', 0, 4) !== MAGIC) throw new Error('this is not a Burrow world');
    if (!sha(body).equals(all.subarray(-SUM))) throw new Error('the file is damaged');
    const end = 8 + body.readUInt32LE(4);
    const header = JSON.parse(body.toString('utf8', 8, end));
    if (header.version !== VERSION) throw new Error(`version ${header.version} is not supported`);
    const world = new World(header.w, header.h);
    const cells = gunzipSync(body.subarray(end));
    if (cells.length !== world.blocks.length * 2) throw new Error('the world has the wrong size');
    world.blocks.set(cells.subarray(0, world.blocks.length));
    world.walls.set(cells.subarray(world.blocks.length));
    const saved: (SavedPlayer & Owner)[] = header.players;
    return {
      seed: header.seed,
      world,
      players: saved.map(({ keyHash, ...p }) => p),
      names: saved.map(({ name, keyHash }) => ({ name, keyHash })),
    };
  } catch (e) {
    throw new Error(`Cannot read ${path}: ${(e as Error).message}. The file was not changed.`);
  }
}

function listCopies(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => COPY.test(f)).sort() : [];
}

export class Saver {
  /** Time of the last good save (ms), 0 = none since the start. */
  lastOk = 0;
  failures = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private dir: string,
    private data: () => SaveData,
    private now: () => number = Date.now,
  ) {}

  /** Saves after any save that is still running. Never throws; false = it failed. */
  save(): Promise<boolean> {
    const mine = this.queue.then(() => this.write());
    this.queue = mine;
    return mine;
  }

  private async write(): Promise<boolean> {
    try {
      await writeSave(this.dir, this.data());
      await this.hourlyCopy();
      this.lastOk = this.now();
      return true;
    } catch (e) {
      this.failures++;
      console.error(`saving failed: ${(e as Error).message}`);
      return false;
    }
  }

  private async hourlyCopy(): Promise<void> {
    const copies = listCopies(this.dir);
    const newest = COPY.exec(copies.at(-1) ?? '')?.[1];
    if (newest) {
      const at = Date.parse(newest.replace(/T(\d\d)-(\d\d)$/, 'T$1:$2:00Z'));
      if (this.now() - at < HOUR) return;
    }
    const name = `world-${new Date(this.now()).toISOString().slice(0, 16).replace(':', '-')}.burrow`;
    const temp = join(this.dir, 'copy.tmp');
    await copyFile(join(this.dir, FILE), temp);
    await rename(temp, join(this.dir, name));
    for (const old of [...copies, name].slice(0, -COPIES)) await rm(join(this.dir, old));
  }
}

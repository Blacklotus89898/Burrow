import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeSafely } from './file.ts';

/** A player's name. keyHash '' = free: the next browser that asks gets it. */
export interface Owner {
  name: string;
  keyHash: string;
}

const VERSION = 1;

/** Who owns which name, for all games. Saved at each change. */
export class Names {
  failures = 0;
  private byName = new Map<string, Owner>();
  private unsaved = false;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private path: string) {}

  /** old: names that were saved inside a Burrow world, before there was a names.json. */
  static async open(dir: string, old: Owner[]): Promise<Names> {
    const names = new Names(join(dir, 'names.json'));
    if (existsSync(names.path)) names.read();
    else await keepOldWorld(dir);
    for (const o of old) if (!names.find(o.name)) names.set(o);
    if (names.unsaved) await names.save();
    return names;
  }

  find(name: string): Owner | undefined {
    return this.byName.get(name.toLowerCase());
  }

  claim(name: string, keyHash: string): void {
    if (this.find(name)?.keyHash === keyHash) return;
    this.set({ name, keyHash });
    void this.save();
  }

  /** Makes a name free for the next browser. Returns the name as it is written. */
  release(name: string): string | null {
    const o = this.find(name);
    if (!o) return null;
    this.claim(o.name, '');
    return o.name;
  }

  /** Waits for the running saves. true = everything is on the disk. */
  async saved(): Promise<boolean> {
    await this.queue;
    return !this.unsaved;
  }

  /** Tries again after a failed save. */
  async retry(): Promise<boolean> {
    if (this.unsaved) void this.save();
    return this.saved();
  }

  private set(o: Owner): void {
    this.byName.set(o.name.toLowerCase(), { name: o.name, keyHash: o.keyHash });
    this.unsaved = true;
  }

  private save(): Promise<void> {
    const mine = this.queue.then(async () => {
      this.unsaved = false;
      try {
        await writeSafely(this.path, JSON.stringify({ version: VERSION, names: [...this.byName.values()] }));
      } catch (e) {
        this.unsaved = true;
        this.failures++;
        console.error(`saving the names failed: ${(e as Error).message}`);
      }
    });
    this.queue = mine;
    return mine;
  }

  private read(): void {
    try {
      const d = JSON.parse(readFileSync(this.path, 'utf8'));
      if (d.version !== VERSION) throw new Error(`version ${d.version} is not supported`);
      for (const o of d.names) {
        if (typeof o.name !== 'string' || typeof o.keyHash !== 'string') throw new Error('a name is damaged');
        this.set(o);
      }
      this.unsaved = false;
    } catch (e) {
      throw new Error(`Cannot read ${this.path}: ${(e as Error).message}. The file was not changed.`);
    }
  }
}

/** A copy of the world from before the arcade. The hourly copies never delete it. */
async function keepOldWorld(dir: string): Promise<void> {
  const world = join(dir, 'world.burrow');
  const kept = join(dir, 'world-before-arcade.burrow');
  if (existsSync(world) && !existsSync(kept)) await writeSafely(kept, await readFile(world));
}

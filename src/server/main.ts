import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game } from '../games/burrow/game.ts';
import { BackbeatRoom } from '../games/backbeat/room.ts';
import { openAlbum } from './backbeat-album.ts';
import { BurrowRoom } from '../games/burrow/room.ts';
import { generate } from '../games/burrow/worldgen.ts';
import { FuseRooms } from '../games/fuse/rooms.ts';
import { startServer } from './http.ts';
import { Hub, shouldRestart } from '../shared/hub.ts';
import { Names } from './names.ts';
import { readSave, Saver } from '../games/burrow/save.ts';

const env = process.env;
const dir = env.BURROW_DATA ?? 'data';

function load() {
  const save = readSave(dir);
  if (save) {
    console.log(`loaded the world from ${dir}, ${save.players.length} players`);
    return save;
  }
  const seed = Number(env.BURROW_SEED ?? Math.floor(Math.random() * 1e9));
  const [w, h] = (env.BURROW_SIZE ?? '2048x512').split('x').map(Number);
  console.log(`no world in ${dir}: made a new one, seed ${seed}`);
  return { seed, world: generate(seed, w, h), players: [], names: [] };
}

async function main() {
  const { seed, world, players, names: old } = load();
  const names = await Names.open(dir, old);
  const album = await openAlbum(dir);
  const game = new Game(world, players);
  const saver = new Saver(dir, () => ({ seed, world, players: game.players(), keyOf: (n) => names.find(n)?.keyHash ?? '' }));
  const hub = new Hub({ burrow: new BurrowRoom(game), fuse: new FuseRooms(Date.now()), backbeat: new BackbeatRoom(undefined, Number(env.BURROW_BACKBEAT_MINUTE ?? 60), album) });
  const server = await startServer({
    port: Number(env.PORT ?? 8080),
    host: env.BURROW_HOST,
    password: env.BURROW_PASSWORD ?? '',
    hub,
    names,
    staticDir: env.BURROW_STATIC ?? join(fileURLToPath(new URL('.', import.meta.url)), 'client'),
    trustedProxy: env.BURROW_TRUSTED_PROXY,
    visualsUrl: env.BURROW_VISUALS_URL,
    metrics: () =>
      `burrow_last_save_timestamp_seconds ${Math.floor(saver.lastOk / 1000)}\nburrow_save_failures_total ${saver.failures + names.failures + album.failures}`,
  });
  await saver.save(); // shows at once when the disk cannot be written
  console.log(`Burrow listens on port ${server.port}`);

  // After a fault the world may be half changed: the last good save stays.
  const worldIsGood = () => !hub.broken.has('burrow');

  let busy = false;
  const saving = setInterval(async () => {
    if (busy) return;
    busy = true;
    await names.retry();
    if (game.dirty && worldIsGood()) {
      game.dirty = false;
      if (!(await saver.save())) game.dirty = true;
    }
    busy = false;
  }, Number(env.BURROW_SAVE_MS ?? 30_000));

  const releasing = setInterval(() => releaseNames(names), Number(env.BURROW_RELEASE_MS ?? 5000));

  const restarting = setInterval(() => shouldRestart(hub) && stop(), 1000);

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(saving);
    clearInterval(releasing);
    clearInterval(restarting);
    await server.close();
    const worldOk = worldIsGood() && (await saver.save());
    const albumOk = await album.retry();
    const ok = (await names.retry()) && worldOk && albumOk;
    if (!albumOk) console.log('the Backbeat album was not saved');
    console.log(ok ? 'saved, stopped' : 'stopped without a save of the last state');
    process.exit(ok && hub.broken.size === 0 ? 0 : 1);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

/** Reads the names that the release-name command asked for. */
function releaseNames(names: Names): void {
  const file = join(dir, 'release.txt');
  if (!existsSync(file)) return;
  try {
    renameSync(file, file + '.now'); // a name added meanwhile waits for the next round
    const asked = readFileSync(file + '.now', 'utf8').split('\n').map((n) => n.trim()).filter(Boolean);
    rmSync(file + '.now');
    for (const n of asked) {
      const found = names.release(n);
      console.log(found ? `released ${found}` : `no player called ${n}`);
    }
  } catch (e) {
    console.error(`release-name failed: ${(e as Error).message}`);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});

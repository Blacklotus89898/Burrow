import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game } from '../shared/game.ts';
import { generate } from '../shared/worldgen.ts';
import { startServer } from './http.ts';

const env = process.env;
const seed = Number(env.BURROW_SEED ?? 42);
const game = new Game(generate(seed));
const server = await startServer({
  port: Number(env.PORT ?? 8080),
  password: env.BURROW_PASSWORD ?? '',
  game,
  staticDir: env.BURROW_STATIC ?? join(fileURLToPath(new URL('.', import.meta.url)), 'client'),
  trustedProxy: env.BURROW_TRUSTED_PROXY,
});
console.log(`Burrow listens on port ${server.port}`);

import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { readSave } from '../src/games/burrow/save.ts';
import { PROTOCOL, type ServerMsg } from '../src/shared/protocol.ts';
import { type Input, NEUTRAL } from '../src/games/burrow/rules.ts';

let dir: string;
let pages: string;
let server: ChildProcess | null = null;
let log = '';
const PORT = 5197;

async function start(env: object = {}) {
  log = '';
  server = spawn('node', ['dist/main.mjs'], {
    env: { ...process.env, PORT: String(PORT), BURROW_PASSWORD: 'pw', BURROW_DATA: dir, BURROW_STATIC: pages, BURROW_SIZE: '512x256', ...env },
  });
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  const me = server;
  await vi.waitFor(() => expect(me.exitCode !== null || log.includes('listens')).toBe(true), { timeout: 10_000, interval: 20 });
  if (me.exitCode !== null) throw new Error('stopped: ' + log);
}
async function end(signal: NodeJS.Signals) {
  const p = server!;
  if (p.exitCode === null && p.signalCode === null) await new Promise((r) => p.once('exit', r).kill(signal));
  server = null;
}

function player(name: string, key?: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const p = { ws, key: '', me: null as any, seq: 0, input: (i: Partial<Input>) => ws.send(JSON.stringify({ t: 'play', game: 'burrow', m: { i: { ...NEUTRAL, ...i, seq: ++p.seq } } })) };
  ws.on('error', () => {});
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', v: PROTOCOL, name, password: 'pw', key })));
  ws.on('message', (d) => {
    const m: ServerMsg = JSON.parse(String(d));
    if (m.t === 'welcome') {
      p.key = m.key;
      ws.send(JSON.stringify({ t: 'open', game: 'burrow' }));
    }
    if (m.t === 'refused') p.me = m;
    if (m.t === 'play' && m.m.t === 'step') p.me = m.m.me;
  });
  return p;
}
async function digDown(p: ReturnType<typeof player>) {
  await vi.waitFor(() => expect(p.me?.body.grounded).toBe(true));
  const at: [number, number] = [Math.floor(p.me.body.x), Math.round(p.me.body.y)];
  const t = setInterval(() => p.input({ dig: at }), 50);
  await vi.waitFor(() => expect(p.me.slots[2]?.n).toBe(1), { timeout: 5000 });
  clearInterval(t);
  return at;
}

beforeAll(() => {
  execFileSync('npm run build:server', { shell: true, stdio: 'ignore' } as any);
});
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'burrow-restart-'));
  dir = join(root, 'data');
  pages = join(root, 'pages');
  mkdirSync(pages);
  writeFileSync(join(pages, 'index.html'), 'x');
});
afterAll(() => void server?.kill('SIGKILL'));

test('killed without warning 20 times during saves: every start loads a valid world', async () => {
  for (let n = 0; n < 20; n++) {
    await start({ BURROW_SAVE_MS: '5' });
    const p = player('Steve');
    await vi.waitFor(() => expect(p.me ?? p.key).toBeTruthy());
    await new Promise((r) => setTimeout(r, 40 + n * 7));
    await end('SIGKILL');
    expect(readSave(dir)!.players.length).toBeLessThanOrEqual(1);
  }
}, 60_000);

test('a dug block, the items and the name are still there after a crash', async () => {
  await start({ BURROW_SAVE_MS: '100' });
  const p = player('Steve');
  const at = await digDown(p);
  await new Promise((r) => setTimeout(r, 500));
  await end('SIGKILL');
  await start();
  expect(readSave(dir)!.world.get(...at)).toBe(0);
  const back = player('Steve', p.key);
  await vi.waitFor(() => expect(back.me?.slots?.[2]?.n).toBe(1));
  const thief = player('steve');
  await vi.waitFor(() => expect(thief.me).toEqual({ t: 'refused', why: 'taken' }));
  await end('SIGKILL');
}, 30_000);

// Windows cannot send SIGTERM; CI runs this on Linux.
test.skipIf(process.platform === 'win32')('a normal stop saves the last second', async () => {
  await start();
  const at = await digDown(player('Steve'));
  await end('SIGTERM');
  expect(readSave(dir)!.world.get(...at)).toBe(0);
}, 30_000);

test('nothing changed: no write', async () => {
  await start({ BURROW_SAVE_MS: '20' });
  const file = join(dir, 'world.burrow');
  const before = statSync(file).mtimeMs;
  await new Promise((r) => setTimeout(r, 400));
  expect(statSync(file).mtimeMs).toBe(before);
  player('Steve');
  await vi.waitFor(() => expect(statSync(file).mtimeMs).toBeGreaterThan(before));
  await end('SIGKILL');
});

test('a damaged world: the server refuses to start and leaves the file alone', async () => {
  mkdirSync(dir);
  writeFileSync(join(dir, 'world.burrow'), 'damaged');
  await expect(start()).rejects.toThrow(/world\.burrow/);
  expect(readFileSync(join(dir, 'world.burrow'), 'utf8')).toBe('damaged');
});

test('a released name goes to the next browser, with the old items', async () => {
  await start({ BURROW_RELEASE_MS: '50' });
  const p = player('Steve');
  await digDown(p);
  p.ws.close();
  const run = (name: string) => execFileSync(process.execPath, ['dist/release-name.mjs', name], { env: { ...process.env, BURROW_DATA: dir } });
  run('STEVE');
  await vi.waitFor(() => expect(log).toContain('released Steve'));
  const next = player('Steve');
  await vi.waitFor(() => expect(next.me?.slots?.[2]?.n).toBe(1));
  expect(next.key).not.toBe(p.key);
  run('nobody');
  await vi.waitFor(() => expect(log).toContain('no player called nobody'));
  await end('SIGKILL');
}, 30_000);

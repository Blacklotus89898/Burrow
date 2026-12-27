import { BackbeatRoom } from '../src/games/backbeat/room.ts';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WebSocket } from 'ws';
import { clientAddress, proxyRange, startServer } from '../src/server/http.ts';
import { Hub } from '../src/shared/hub.ts';
import { Names } from '../src/server/names.ts';
import { Game } from '../src/games/burrow/game.ts';
import { PROTOCOL, type ServerMsg } from '../src/shared/protocol.ts';
import { NEUTRAL } from '../src/games/burrow/rules.ts';
import { BurrowRoom } from '../src/games/burrow/room.ts';
import { FuseRooms } from '../src/games/fuse/rooms.ts';
import { generate } from '../src/games/burrow/worldgen.ts';

const PASSWORD = 'correct-horse';
let server: Awaited<ReturnType<typeof startServer>>;
let game: Game;
let names: Names;
let hub: Hub;
let fuse: FuseRooms;
const open: WebSocket[] = [];

function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  open.push(ws);
  const got: ServerMsg[] = [];
  const c = {
    ws,
    got,
    closed: 0,
    ready: new Promise<void>((r) => ws.on('open', () => r())),
    send: (m: object) => ws.send(JSON.stringify(m)),
    async join(name: string, over: object = {}) {
      await c.ready;
      c.send({ t: 'join', v: PROTOCOL, name, password: PASSWORD, ...over });
      await vi.waitFor(() => expect(got.length || c.closed).toBeTruthy());
      return got[0];
    },
    async play(name: string, over: object = {}) {
      const first = await c.join(name, over);
      c.send({ t: 'open', game: 'burrow' });
      await vi.waitFor(() => expect(steps(c)).toBeGreaterThan(0));
      return first;
    },
    act: (i: object) => c.send({ t: 'play', game: 'burrow', m: { i } }),
  };
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  ws.on('close', (code) => (c.closed = code));
  ws.on('error', () => {});
  return c;
}
const steps = (c: ReturnType<typeof client>) => c.got.filter((m) => m.t === 'play' && m.m.t === 'step').length;

beforeEach(async () => {
  const root = mkdtempSync(join(tmpdir(), 'burrow-'));
  mkdirSync(join(root, 'client/assets'), { recursive: true });
  writeFileSync(join(root, 'package.json'), 'SECRET');
  writeFileSync(join(root, 'client/index.html'), '<title>Burrow</title>');
  writeFileSync(join(root, 'client/assets/a.js'), '1');
  game = new Game(generate(1, 512, 256));
  fuse = new FuseRooms(1);
  hub = new Hub({ burrow: new BurrowRoom(game), fuse, backbeat: new BackbeatRoom() });
  names = await Names.open(join(root, 'data'), []);
  server = await startServer({ port: 0, password: PASSWORD, hub, names, staticDir: join(root, 'client') });
});
afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  await server.close();
});

test('join, play, and the rest of the game goes on when one leaves', async () => {
  const a = client();
  const b = client();
  expect(await a.play('Steve')).toMatchObject({ t: 'welcome', name: 'Steve' });
  expect(a.got.find((m) => m.t === 'play')).toMatchObject({ m: { t: 'world', w: 512, h: 256 } });
  await b.play('Alex');
  await vi.waitFor(() => expect(a.got.at(-1)).toMatchObject({ m: { t: 'step', others: [{ name: 'Alex' }] } }));
  b.ws.close();
  await vi.waitFor(() => expect(game.online()).toEqual(['Steve']));
});

test('wrong password gives the reason and closes', async () => {
  const a = client();
  expect(await a.join('Steve', { password: 'no' })).toEqual({ t: 'refused', why: 'password' });
  await vi.waitFor(() => expect(a.closed).toBeTruthy());
  expect(game.online()).toEqual([]);
});

test('9th player: full; a player already in the game can still reconnect and replaces the old window', async () => {
  const all = Array.from({ length: 8 }, client);
  const first = await all[0].join('p-0');
  for (let i = 1; i < 8; i++) await all[i].join('p-' + i);
  expect(await client().join('p-8')).toEqual({ t: 'refused', why: 'full' });
  const again = client();
  expect(await again.play('p-0', { key: (first as any).key })).toMatchObject({ t: 'welcome' });
  await vi.waitFor(() => expect(all[0].closed).toBe(4001));
  await vi.waitFor(() => expect(steps(again)).toBeGreaterThan(3));
  expect(hub.online()).toHaveLength(8);
});

test('garbage, a 5 KB message and 100 messages at once close only that connection', async () => {
  const good = client();
  await good.play('Good');
  const bad = [client(), client(), client(), client(), client()];
  for (const [i, c] of bad.entries()) await c.play('bad-' + i);
  bad[0].ws.send('{{{');
  bad[1].ws.send('x'.repeat(5000));
  for (let i = 0; i < 100; i++) bad[2].act({ ...NEUTRAL, seq: i });
  bad[3].ws.send(Buffer.from([1, 2, 3]));
  bad[4].act({ seq: 'x' });
  await vi.waitFor(() => expect(bad.every((c) => c.closed)).toBe(true));
  const n = steps(good);
  await vi.waitFor(() => expect(steps(good)).toBeGreaterThan(n + 5));
  expect(good.closed).toBe(0);
  expect(game.online()).toEqual(['Good']);
});

test('a fault in a bomber room: its people get the game page, Burrow goes on', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const a = client();
  const b = client();
  await a.play('Steve');
  await b.join('Alex');
  b.send({ t: 'open', game: 'fuse' });
  await vi.waitFor(() => expect(b.got.at(-1)).toMatchObject({ t: 'play', game: 'fuse', m: { t: 'state', phase: 'wait' } }));
  fuse.rooms[0].step = () => {
    throw new Error('broken');
  };
  await vi.waitFor(() => expect(b.got.at(-1)).toMatchObject({ t: 'lobby', closed: [], why: 'fault' }));
  const before = steps(a);
  await vi.waitFor(() => expect(steps(a)).toBeGreaterThan(before + 5));
  expect([a.closed, b.closed]).toEqual([0, 0]);
  b.send({ t: 'open', game: 'fuse' });
  await vi.waitFor(() => expect(b.got.at(-1)).toMatchObject({ t: 'play', game: 'fuse' }));
  expect(log).toHaveBeenCalledTimes(1);
  log.mockRestore();
});

test('metrics count everybody on the server, and the people in each game', async () => {
  await client().join('Steve');
  await client().play('Alex');
  const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`)).text();
  expect(text).toMatch(/^burrow_players 2$/m);
  expect(text).toMatch(/^arcade_people\{game="burrow"\} 1$/m);
  expect(text).toMatch(/^arcade_people\{game="fuse"\} 0$/m);
});

test('input before joining closes the connection', async () => {
  const a = client();
  await a.ready;
  a.act({ ...NEUTRAL, seq: 1 });
  await vi.waitFor(() => expect(a.closed).toBeTruthy());
});

test('health, pages, and nothing outside the page folder', async () => {
  const url = `http://127.0.0.1:${server.port}`;
  expect(await (await fetch(url + '/health')).text()).toBe('ok');
  expect(await (await fetch(url + '/?x=1')).text()).toContain('Burrow');
  expect((await fetch(url + '/assets/a.js')).headers.get('content-type')).toContain('javascript');
  expect(await (await fetch(url + '/metrics')).text()).toMatch(/^burrow_players 0$/m);
  expect((await fetch(url + '/', { method: 'POST' })).status).toBe(405);
  const raw = (path: string) =>
    new Promise<string>((done) => {
      const s = connect(server.port, '127.0.0.1', () => s.end(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
      let text = '';
      s.on('data', (d) => (text += d)).on('close', () => done(text));
    });
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/%', '/constructor', '//']) {
    expect(await raw(path)).toMatch(/^HTTP\/1.1 404/);
  }
});

test('the address behind a proxy is used only when the proxy is trusted', () => {
  const gateway = proxyRange('10.42.0.0/16');
  expect(clientAddress('::ffff:10.42.0.9', '9.9.9.9, 192.168.0.7', gateway)).toBe('192.168.0.7');
  expect(clientAddress('192.168.0.50', '9.9.9.9', gateway)).toBe('192.168.0.50');
  expect(clientAddress('fe80::1', '9.9.9.9', gateway)).toBe('fe80::1');
  expect(clientAddress('10.42.0.9', '9.9.9.9', undefined)).toBe('10.42.0.9');
  expect(clientAddress('10.42.0.9', undefined, gateway)).toBe('10.42.0.9');
  expect(clientAddress('fd00::9', '192.168.0.7', proxyRange('fd00::/8'))).toBe('192.168.0.7');
});

test.each(['10.42.0.0', '10.42.0.0/99', 'gateway/16', '/'])('proxy range %j stops the start, not a later join', async (trustedProxy) => {
  await expect(startServer({ port: 0, password: PASSWORD, hub, names, staticDir: tmpdir() + '/none', trustedProxy })).rejects.toThrow(/BURROW_TRUSTED_PROXY/);
});

test('the password is never in the log output', async () => {
  const out: string[] = [];
  const spies = (['log', 'warn', 'error'] as const).map((k) => vi.spyOn(console, k).mockImplementation((...a) => void out.push(a.join(' '))));
  await client().join('Steve');
  await client().join('Alex', { password: 'wrong-secret' });
  await vi.waitFor(() => expect(out.join('\n')).toContain('Steve'));
  for (const s of spies) s.mockRestore();
  expect(out.join('\n')).not.toMatch(/correct-horse|wrong-secret/);
});

test('/visuals gives the Bashboard address only when it is an http(s) one', async () => {
  const url = (s: { port: number }) => fetch(`http://127.0.0.1:${s.port}/visuals`).then((r) => r.json());
  expect(await url(server)).toEqual({ url: null });
  for (const [given, want] of [
    ['https://bash.example', 'https://bash.example'],
    ['http://b:5199/x/', 'http://b:5199/x'],
    ['javascript:alert(1)', null],
    ['not a url', null],
  ] as const) {
    const s = await startServer({ port: 0, password: PASSWORD, hub, names, staticDir: emptyDir(), visualsUrl: given });
    try {
      expect(await url(s), given).toEqual({ url: want });
    } finally {
      await s.close();
    }
  }
});

function emptyDir(): string {
  return mkdtempSync(join(tmpdir(), 'burrow-empty-'));
}

test('the page may frame Bashboard only when its address is set', async () => {
  const csp = async (s: { port: number }) => (await fetch(`http://127.0.0.1:${s.port}/health`)).headers.get('content-security-policy') ?? '';
  expect(await csp(server)).not.toContain('frame-src');
  const s = await startServer({ port: 0, password: PASSWORD, hub, names, staticDir: emptyDir(), visualsUrl: 'https://bash.example/x' });
  try {
    const c = await csp(s);
    expect(c).toContain('frame-src https://bash.example;');
    expect(c).toContain("frame-ancestors 'none'");
  } finally {
    await s.close();
  }
});

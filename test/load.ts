// 8 simulated players with 150 ms delay run, dig and place for 60 s. Run: npm run load
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { PROTOCOL, type ServerMsg } from '../src/shared/protocol.ts';
import { NEUTRAL } from '../src/games/burrow/rules.ts';

const PORT = 5196;
const PLAYERS = 8;
const SECONDS = 60;
const DELAY = 150;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['dist/main.mjs'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    BURROW_HOST: '127.0.0.1',
    BURROW_PASSWORD: 'load',
    BURROW_DATA: mkdtempSync(join(tmpdir(), 'burrow-load-')),
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
process.on('exit', () => server.kill('SIGKILL'));

async function metrics(): Promise<Record<string, number>> {
  const text = await (await fetch(`http://127.0.0.1:${PORT}/metrics`)).text();
  return Object.fromEntries(text.trim().split('\n').map((l) => [l.split(' ')[0], Number(l.split(' ')[1])]));
}

const problems: string[] = [];
for (let i = 0; i < 100 && !(await metrics().catch(() => null)); i++) await wait(100);

const stats = Array.from({ length: PLAYERS }, () => ({ steps: 0, changes: 0, bytes: 0 }));
let ending = false;
for (const [n, s] of stats.entries()) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let at: [number, number] | null = null;
  let seq = 0;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', v: PROTOCOL, name: 'load-' + n, password: 'load' })));
  ws.on('close', () => ending || problems.push(`player ${n} was disconnected`));
  ws.on('message', (d) =>
    setTimeout(() => {
      const outer: ServerMsg = JSON.parse(String(d));
      if (outer.t === 'welcome') ws.send(JSON.stringify({ t: 'open', game: 'burrow' }));
      if (outer.t !== 'play' || outer.m.t !== 'step') return;
      const m = outer.m;
      s.steps++;
      s.bytes += String(d).length;
      s.changes += m.changes.length;
      at = [Math.floor(m.me.body.x), Math.round(m.me.body.y)];
      seq++;
      const phase = Math.floor(seq / 60 + n) % 4;
      const i = {
        ...NEUTRAL,
        seq,
        right: phase === 0 || (phase === 1 && n % 2 === 0),
        left: phase === 2,
        jump: seq % 15 === 0,
        dig: phase === 1 || phase === 3 ? at : null,
        place: phase === 2 ? ([at[0] + 2, at[1] - 1] as [number, number]) : null,
      };
      setTimeout(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ t: 'play', game: 'burrow', m: { i } })), DELAY / 2);
    }, DELAY / 2),
  );
}

await wait(2000);
await metrics(); // reading it starts the slowest-step measurement again
const before = stats.map((s) => s.steps);
const began = performance.now();
let slowest = 0;
let memory = 0;
while (performance.now() - began < SECONDS * 1000) {
  await wait(1000);
  const m = await metrics();
  slowest = Math.max(slowest, m.burrow_step_seconds_max * 1000);
  memory = Math.max(memory, m.process_resident_memory_bytes / 1048576);
  if (m.burrow_players !== PLAYERS) problems.push(`${m.burrow_players} players online`);
  if (m.burrow_save_failures_total) problems.push('a save failed');
}
const expected = ((performance.now() - began) / 1000) * 20;
const fewest = Math.min(...stats.map((s, i) => s.steps - before[i]));
const changes = Math.max(...stats.map((s) => s.changes));
const kbps = Math.max(...stats.map((s) => s.bytes)) / 1024 / SECONDS;
ending = true;

if (fewest < expected * 0.983) problems.push('too few steps');
if (slowest > 40) problems.push('a step was too slow');
if (memory > 256) problems.push('too much memory');
if (changes < 50) problems.push('the players hardly changed the world, so this proves little');
console.log(
  `${PLAYERS} players: ${fewest} of ${Math.round(expected)} steps, slowest step ${slowest.toFixed(1)} ms, ` +
    `memory ${memory.toFixed(0)} MB, ${changes} block changes, ${kbps.toFixed(1)} KB/s to each player`,
);
console.log(problems.length ? 'FAIL: ' + [...new Set(problems)].join('; ') : 'PASS');
process.exit(problems.length ? 1 : 0);

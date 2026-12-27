// 8 simulated players with 150 ms delay for 60 s: 4 run, dig and place in Burrow, 4 play Short Fuse. Run: npm run load
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { PROTOCOL, type ServerMsg } from '../src/shared/protocol.ts';
import { NEUTRAL } from '../src/games/burrow/rules.ts';

const PORT = 5196;
const IN_BURROW = 3;
const IN_FUSE = 3; // bots fill the fourth place
const IN_BACKBEAT = 2; // 8 in all: the arcade's limit
const PLAYERS = IN_BURROW + IN_FUSE + IN_BACKBEAT;
const PRESSES = 10; // per second, half the room's limit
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
let rounds = 0;
const heard = Array.from({ length: PLAYERS }, () => 0); // presses from the other Backbeat player
for (const [n, s] of stats.entries()) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let at: [number, number] | null = null;
  let seq = 0;
  const game = n < IN_BURROW ? 'burrow' : n < IN_BURROW + IN_FUSE ? 'fuse' : 'backbeat';
  const slot = n - IN_BURROW - IN_FUSE;
  let phase = '';
  const answer = (m: object) =>
    setTimeout(() => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ t: 'play', game, m })), DELAY / 2);
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', v: PROTOCOL, name: 'load-' + n, password: 'load' })));
  ws.on('close', () => ending || problems.push(`player ${n} was disconnected`));
  ws.on('message', (d) =>
    setTimeout(() => {
      const outer: ServerMsg = JSON.parse(String(d));
      if (outer.t === 'welcome') ws.send(JSON.stringify({ t: 'open', game }));
      if (outer.t === 'opened' && game === 'backbeat') {
        let down = false;
        const timer = setInterval(() => {
          if (ws.readyState !== ws.OPEN) return clearInterval(timer);
          down = !down;
          ws.send(JSON.stringify({ t: 'play', game, m: { t: 'press', slot, down } }));
        }, 1000 / PRESSES);
      }
      if (outer.t === 'play' && outer.m.t === 'press') {
        s.bytes += String(d).length;
        if (outer.m.slot !== slot) heard[n]++;
        return;
      }
      if (outer.t === 'play' && game === 'backbeat') s.bytes += String(d).length;
      if (outer.t !== 'play' || (outer.m.t !== 'step' && outer.m.t !== 'state')) return;
      const m = outer.m;
      s.steps++;
      s.bytes += String(d).length;
      if (m.t === 'state') {
        if (n === IN_BURROW + IN_FUSE - 1 && m.phase === 'round' && phase !== 'round') rounds++;
        phase = m.phase;
        seq++;
        if (phase === 'wait' && seq % 10 === 0) answer({ t: 'ready', on: true });
        if (phase === 'round') answer({ t: 'act', a: { seq, dir: (Math.floor(seq / 12) * (n + 3)) % 5, bomb: seq % 45 === n } });
        return;
      }
      s.changes += m.changes.length;
      at = [Math.floor(m.me.body.x), Math.round(m.me.body.y)];
      seq++;
      const turn = Math.floor(seq / 60 + n) % 4;
      const i = {
        ...NEUTRAL,
        seq,
        right: turn === 0 || (turn === 1 && n % 2 === 0),
        left: turn === 2,
        jump: seq % 15 === 0,
        dig: turn === 1 || turn === 3 ? at : null,
        place: turn === 2 ? ([at[0] + 2, at[1] - 1] as [number, number]) : null,
      };
      answer({ i });
    }, DELAY / 2),
  );
}

await wait(2000);
await metrics(); // reading it starts the slowest-step measurement again
const before = stats.map((s) => s.steps);
const heardBefore = [...heard];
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
const fewest = Math.min(...stats.slice(0, IN_BURROW + IN_FUSE).map((s, i) => s.steps - before[i]));
const fewestHeard = Math.min(...heard.slice(IN_BURROW + IN_FUSE).map((h, i) => h - heardBefore[IN_BURROW + IN_FUSE + i]));
const changes = Math.max(...stats.map((s) => s.changes));
const kbps = Math.max(...stats.map((s) => s.bytes)) / 1024 / SECONDS;
ending = true;

if (fewest < expected * 0.983) problems.push('too few steps');
if (slowest > 40) problems.push('a step was too slow');
if (memory > 256) problems.push('too much memory');
if (rounds < 2) problems.push('too few rounds of Short Fuse');
if (fewestHeard < SECONDS * PRESSES * 0.9) problems.push('a Backbeat player missed presses from the other one');
if (changes < 50) problems.push('the players hardly changed the world, so this proves little');
console.log(
  `${PLAYERS} players: ${fewest} of ${Math.round(expected)} steps, slowest step ${slowest.toFixed(1)} ms, ` +
    `memory ${memory.toFixed(0)} MB, ${changes} block changes, ${rounds} rounds, ${fewestHeard} Backbeat presses heard, ` +
    `${kbps.toFixed(1)} KB/s to a player at most`,
);
console.log(problems.length ? 'FAIL: ' + [...new Set(problems)].join('; ') : 'PASS');
process.exit(problems.length ? 1 : 0);

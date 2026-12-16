import { expect, test } from 'vitest';
import type { FuseMsg } from '../src/games/fuse/messages.ts';
import { Guess } from '../src/games/fuse/predict.ts';
import { type Act, C, type Dir, FUSE, Round } from '../src/games/fuse/rules.ts';
import { random } from '../src/shared/random.ts';

function field(): Round {
  const r = new Round(3, ['a', 'b']);
  for (let i = 0; i < r.cells.length; i++) if (r.cells[i] === C.Block) r.cells[i] = C.Floor;
  return r;
}
const message = (r: Round, ack: number): FuseMsg =>
  structuredClone({
    t: 'state', phase: 'round', people: [], seats: [], bots: true, you: 0, ack,
    round: { tick: r.tick, cells: r.cells.join(''), fighters: r.fighters, bombs: r.bombs, flames: r.flames, gifts: r.gifts },
  });

test('the own walking is the same as on the server, with 150 ms delay', () => {
  const server = field();
  const guess = new Guess();
  const next = random(5);
  const up: Act[] = [];
  const down: FuseMsg[] = [];
  const guessed: string[] = [];
  let dir: Dir = 0;
  let bombs = 0;
  guess.server(message(server, 0));
  const at = () => `${guess.me!.x.toFixed(6)} ${guess.me!.y.toFixed(6)}`;
  for (let seq = 1; seq <= 203; seq++) {
    if (next() < 0.2) dir = Math.floor(next() * 5) as Dir;
    const a = { seq, dir, bomb: next() < 0.1 };
    guess.local(a);
    guessed[seq] = at();
    up.push(a);
    if (up.length <= 3) continue;
    const used = up.shift()!;
    const n = server.bombs.length;
    server.act(0, used);
    if (server.bombs.length > n) bombs++;
    server.step();
    server.fighters.forEach((f) => (f.out = false)); // this test is about walking
    const f = server.fighters[0];
    expect(guessed[used.seq], `act ${used.seq}`).toBe(`${f.x.toFixed(6)} ${f.y.toFixed(6)}`);
    down.push(message(server, used.seq));
    if (down.length > 3) {
      guess.server(down.shift()!);
      expect(at()).toBe(guessed[seq]); // an answer never moves the player
    }
  }
  expect(bombs).toBeGreaterThan(2);
});

test('the own bomb shows at once, and only once when the server has it too', () => {
  const server = field();
  const guess = new Guess();
  guess.server(message(server, 0));
  guess.local({ seq: 1, dir: 0, bomb: true });
  expect(guess.bombs()).toMatchObject([{ x: 1, y: 1, owner: 0 }]);
  guess.server(message(server, 0)); // the server did not see it yet
  expect(guess.bombs()).toHaveLength(1);
  server.act(0, { seq: 1, dir: 0, bomb: true });
  server.step();
  guess.server(message(server, 1));
  expect(guess.bombs()).toHaveLength(1);
});

test('a bomb stays on the screen until the server says that it exploded', () => {
  const server = field();
  const guess = new Guess();
  server.bombs.push({ x: 5, y: 5, owner: 1, age: FUSE - 2, blast: 2 });
  guess.server(message(server, 0));
  for (let seq = 1; seq <= 4; seq++) guess.local({ seq, dir: 0, bomb: false });
  expect(guess.bombs()).toHaveLength(1);
});

test('a new round and a lost connection forget old acts', () => {
  const server = field();
  const guess = new Guess();
  guess.server(message(server, 0));
  guess.local({ seq: 1, dir: 2, bomb: false });
  expect(guess.me!.x).toBeGreaterThan(1);
  guess.forget();
  guess.server(message(server, 0));
  expect(guess.me!.x).toBe(1);
  guess.server({ ...message(server, 0), phase: 'wait', round: undefined });
  expect(guess.me).toBeNull();
  expect(guess.bombs()).toEqual([]);
});

test('who watches has no fighter', () => {
  const guess = new Guess();
  guess.server({ ...message(field(), 0), you: -1 });
  guess.local({ seq: 1, dir: 2, bomb: true });
  expect(guess.me).toBeNull();
  expect(guess.bombs()).toEqual([]);
});

test('a player who comes back as a watcher: an act that is still waiting is dropped', () => {
  const guess = new Guess();
  guess.server(message(field(), 0));
  guess.local({ seq: 9, dir: 2, bomb: false });
  guess.server({ ...message(field(), 0), you: -1 });
  expect(guess.me).toBeNull();
});

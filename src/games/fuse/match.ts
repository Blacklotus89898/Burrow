import { InputQueue } from '../../shared/queue.ts';
import { random } from '../../shared/random.ts';
import type { Send } from '../../shared/room.ts';
import { Bot } from './bots.ts';
import type { FuseInput, FuseMsg, Phase, Seat } from './messages.ts';
import { type Act, Round } from './rules.ts';

export const SEATS = 4;
const AWAY = 100; // steps to come back after a lost connection
const END = 60; // steps that the result stays on the screen
const WINS = 3;
const FAST = 4;
// Nobody can take these: a player's name has no space.
const BOTS = ['Bot Ash', 'Bot Fern', 'Bot Moss', 'Bot Reed'];
const IDLE = { dir: 0, bomb: false } as const;

interface Person {
  /** null = away. */
  send: Send | null;
  away: number;
  ready: boolean;
  queue: InputQueue<Act>;
}

/** One room: up to 4 people, and bots on the free seats. Plays rounds until somebody has 3 wins. */
export class Match {
  readonly people = new Map<string, Person>();
  round: Round | null = null;
  private phase: Phase = 'wait';
  private seats: Seat[] = [];
  private bots = true;
  private brains: Bot[] = [];
  private left = 0;
  private winner: string | null = null;
  private champion: string | undefined;
  private next: () => number;

  constructor(seed: number) {
    this.next = random(seed);
  }

  join(name: string, send: Send): void {
    const old = this.people.get(name);
    this.people.set(name, { send, away: 0, ready: old?.ready ?? false, queue: new InputQueue() });
    this.arrange();
  }

  leave(name: string, lost: boolean): void {
    const p = this.people.get(name);
    if (!p) return;
    if (lost) p.send = null;
    else this.remove(name);
  }

  input(name: string, m: FuseInput): void {
    const p = this.people.get(name);
    if (!p) return;
    if (m.t === 'act') p.queue.push(m.a);
    else if (this.phase !== 'wait') return;
    else if (m.t === 'ready') p.ready = m.on;
    else {
      this.bots = m.on;
      this.arrange();
    }
  }

  /** Names of the people who are connected. */
  present(): string[] {
    return [...this.people].filter(([, p]) => p.send).map(([n]) => n);
  }

  step(): void {
    for (const [name, p] of this.people) if (!p.send && ++p.away >= AWAY) this.remove(name);
    if (this.phase === 'wait' && this.allReady()) this.start();
    else if (this.phase === 'end' && --this.left <= 0) this.toWait();
    const acts = this.acts();
    if (this.phase === 'round') this.play(acts);
    this.tell();
  }

  private allReady(): boolean {
    const here = [...this.people.values()].filter((p) => p.send);
    return here.length >= (this.bots ? 1 : 2) && here.every((p) => p.ready);
  }

  private start(): void {
    this.round = new Round(this.seed(), this.seats.map((s) => s.name));
    this.brains = this.seats.map(() => new Bot(this.seed()));
    this.phase = 'round';
  }

  private seed(): number {
    return Math.floor(this.next() * 2 ** 32);
  }

  /** What the people do in this step. Also taken when nobody can move, so that nothing old is left for later. */
  private acts(): Map<string, Act[]> {
    return new Map([...this.people].map(([name, p]) => [name, p.send ? p.queue.next(IDLE) : [{ seq: 0, ...IDLE }]]));
  }

  private play(acts: Map<string, Act[]>): void {
    const round = this.round!;
    const human = this.seats.some((s, i) => !s.bot && !round.fighters[i].out);
    for (let k = 0; k < (human ? 1 : FAST) && this.phase === 'round'; k++) {
      this.seats.forEach((s, i) => {
        if (round.fighters[i].out) return;
        if (s.bot) round.act(i, this.brains[i].act(round, i));
        else for (const a of acts.get(s.name) ?? []) round.act(i, a);
      });
      round.step();
      this.finish();
    }
  }

  private finish(): void {
    const n = this.round!.result();
    if (n === undefined) return;
    this.phase = 'end';
    this.left = END;
    this.winner = n === null ? null : this.seats[n].name;
    if (n !== null && ++this.seats[n].wins >= WINS) this.champion = this.winner!;
    for (const p of this.people.values()) p.ready = false;
  }

  private toWait(): void {
    if (this.champion) for (const s of this.seats) s.wins = 0;
    this.champion = undefined;
    this.round = null;
    this.phase = 'wait';
    this.arrange();
  }

  private remove(name: string): void {
    this.people.delete(name);
    const i = this.seatOf(name);
    if (i >= 0) this.round?.knockOut(i);
    this.arrange();
  }

  private seatOf(name: string): number {
    return this.seats.findIndex((s) => !s.bot && s.name === name);
  }

  /** Gives every person a seat and the rest to bots. During a round the seats stay as they are. */
  private arrange(): void {
    if (this.phase !== 'wait') return;
    this.seats = this.seats.filter((s) => (s.bot ? this.bots : this.people.has(s.name)));
    for (const name of this.people.keys()) {
      if (this.seatOf(name) >= 0) continue;
      const bot = this.seats.findIndex((s) => s.bot);
      const seat = { name, bot: false, wins: 0 };
      if (this.seats.length < SEATS || bot < 0) this.seats.push(seat);
      else this.seats[bot] = seat;
    }
    while (this.bots && this.seats.length < SEATS) {
      const free = BOTS.filter((b) => !this.seats.some((s) => s.name === b));
      const own = BOTS[this.seats.length];
      this.seats.push({ name: free.includes(own) ? own : free[0], bot: true, wins: 0 });
    }
  }

  private tell(): void {
    const r = this.round;
    const all: Omit<FuseMsg, 'ack' | 'you'> = {
      t: 'state',
      phase: this.phase,
      people: [...this.people].map(([name, p]) => ({ name, ready: p.ready, away: !p.send })),
      seats: this.seats,
      bots: this.bots,
      ...(this.phase === 'end' ? { winner: this.winner, match: this.champion } : {}),
      ...(r ? { round: { tick: r.tick, cells: r.cells.join(''), fighters: r.fighters, bombs: r.bombs, flames: r.flames, gifts: r.gifts } } : {}),
    };
    for (const [name, p] of this.people) p.send?.({ ...all, ack: p.queue.ack, you: this.seatOf(name) });
  }
}

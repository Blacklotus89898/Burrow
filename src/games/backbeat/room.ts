import type { Room, Send } from '../../shared/room.ts';
import { barLength, type Clock, clockAt, type Part } from './beat.ts';
import { claimOnTouch, type Claims, dropAt, letGo, loadShared, mayChange, newOnline, type Online, playAt, pressAt, retime, slotOf, STYLE_MARGIN, TEMPO_MARGIN } from './online.ts';
import { type AlbumStore, type Found, known, memoryAlbum } from './album.ts';
import { type Bonus, ComboWatch, type Completer } from './combo-watch.ts';
import type { ComboId } from './combos.ts';
import { cancel, LENGTHS, type Phase, type Round, results, startRound, stepRound, vote } from './round.ts';
import { apply, decode, encode, SLOTS, type Stage } from './stage.ts';
import { type StyleId, styleOf } from './styles/index.ts';

type Did = 'tempo' | 'playing' | 'load' | 'style' | 'switch' | 'drop';

/** A compare round as one player sees it. mine: their private stage (builders, while building).
 *  mixes: save codes in play order, from Listen on. own: which of them is theirs (-1: none). */
export type RoundMsg =
  | { t: 'round'; phase: null; why?: string }
  | {
      t: 'round';
      phase: Phase;
      starter: string;
      ends: number;
      mine?: Stage;
      mixes?: string[];
      own?: number;
      listenFrom?: number;
      voted: number | null;
      results?: ReturnType<typeof results>;
      /** During Build: this builder's own combo bonus. */
      bonus?: Bonus | null;
    };

/** Server to page. stage: to everyone after a change (by and did name who changed the whole stage). */
export type BackbeatMsg =
  | { t: 'stage'; stage: Stage; clock: Clock; oldClock: Clock | null; claims: Claims; playFrom: number; drop: number | null; bonus: Bonus | null; by?: string; did?: Did }
  | { t: 'pong'; c: number; s: number }
  | { t: 'press'; slot: number; down: boolean; at: number }
  | { t: 'tick' }
  | { t: 'album'; found: Found[] }
  | { t: 'found'; id: ComboId; by: string; at: number; count: number }
  | RoundMsg;

/** A lost connection keeps its characters this long (seconds). */
export const KEEP_LOST = 30;
const PRESSES_PER_SECOND = 20;

const isSlot = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < SLOTS;

/** One shared stage for everyone in Backbeat, on the server's clock (seconds from now()). */
export class BackbeatRoom implements Room {
  private o: Online;
  private sends = new Map<string, Send>();
  private lost = new Map<string, number>();
  private presses = new Map<string, number[]>();
  /** Hit and Gate characters each player holds down, so a release is never lost. */
  private held = new Map<string, Set<number>>();
  private ticked: number;
  private round: Round | null = null;
  /** The band's combos, and each builder's own during a round's Build. */
  private watch = new ComboWatch(true);
  private builds = new Map<string, ComboWatch>();
  /** Finds made in a round's Build: recorded when the round ends, by loop line then play order. */
  private pending: { id: ComboId; by: string; line: number; order: number }[] = [];

  /** minute: seconds in a round's minute (shorter only in tests). */
  constructor(
    private now: () => number = () => performance.now() / 1000,
    private minute = 60,
    private album: AlbumStore = memoryAlbum(),
    private wall: () => number = () => Date.now(),
  ) {
    this.o = newOnline(now());
    this.ticked = now();
  }

  join(name: string, send: Send): void {
    this.sends.set(name, send);
    this.lost.delete(name);
    send({ t: 'album', found: known(this.album.found()) }); // first: the page's hint needs it
    send(this.stageMsg());
    if (this.round) send(this.roundMsg(name));
  }

  leave(name: string, lost: boolean): void {
    this.sends.delete(name);
    this.presses.delete(name);
    this.release(name);
    if (!lost && this.round?.builders.includes(name)) this.round.out.add(name);
    if (lost) return void this.lost.set(name, this.now());
    letGo(this.o, name);
    this.tellAll();
  }

  input(name: string, m: unknown): boolean {
    const send = this.sends.get(name);
    if (!send || typeof m !== 'object' || m === null) return false;
    const msg = m as Record<string, unknown>;
    if (msg.t === 'ping') {
      if (typeof msg.c !== 'number' || !Number.isFinite(msg.c)) return false;
      send({ t: 'pong', c: msg.c, s: this.now() });
      return true;
    }
    if (msg.t === 'letgo') {
      if (!isSlot(msg.slot)) return false;
      this.release(name, msg.slot);
      letGo(this.o, name, msg.slot);
      this.tellAll();
      return true;
    }
    if (msg.t === 'round' || msg.t === 'cancel' || msg.t === 'vote' || msg.t === 'band') return this.roundInput(name, msg);
    if (this.round) return this.inRound(name, msg);
    if (msg.t === 'press') return this.press(name, msg);
    if (msg.t === 'switch') return this.switchTo(name, msg.to);
    if (msg.t === 'drop') return this.dropIt(name);
    // A stage message: refused only when broken. One that is not allowed (a character somebody
    // else holds) changes nothing and the sender gets the stage back: a lost race must not cut them off.
    const trial = structuredClone(this.o.stage);
    if (!apply(trial, m)) return false;
    if (!mayChange(this.o, name, m)) {
      send(this.stageMsg());
      return true;
    }
    const slot = slotOf(m);
    if (slot !== null) claimOnTouch(this.o, name, slot);
    const wasPlaying = this.o.stage.playing;
    if (msg.t === 'load') {
      loadShared(this.o, name, msg.code as string);
      const loaded = decode(msg.code as string)!;
      this.setClock(loaded.style, loaded.bpm);
    } else if (msg.t === 'tempo') this.setClock(this.o.stage.style, msg.bpm as number);
    else if (msg.t === 'style') this.setClock(msg.style as StyleId, styleOf(msg.style as StyleId).tempo);
    else apply(this.o.stage, m);
    if (this.o.stage.playing !== wasPlaying) {
      this.o.playFrom = playAt(this.o.oldClock, this.o.clock, this.now());
      if (!this.o.stage.playing) this.watch.cancel(this.now(), this.o.playFrom);
    }
    this.watch.changed(this.o.stage, this.now(), { by: name, load: msg.t === 'load' });
    const did = msg.t === 'tempo' || msg.t === 'playing' || msg.t === 'load' || msg.t === 'style' ? msg.t : undefined;
    this.tellAll(did && { by: name, did });
    return true;
  }

  step(): void {
    const now = this.now();
    const d = this.o.drop;
    if (d !== null && now >= d + barLength(clockAt(this.o.oldClock, this.o.clock, d).bpm)) this.o.drop = null;
    if (now - this.ticked >= 1) {
      this.ticked = now;
      for (const send of this.sends.values()) send({ t: 'tick' }); // the page counts 5 s of silence as a lost connection
    }
    let freed = false;
    for (const [name, since] of this.lost)
      if (now - since > KEEP_LOST) {
        this.lost.delete(name);
        letGo(this.o, name);
        freed = true;
      }
    if (freed) this.tellAll();
    const playing = clockAt(this.o.oldClock, this.o.clock, now);
    if (!this.round) {
      const had = this.watch.bonus(now) !== null;
      // While a new clock waits, the old one's loop lines book nothing: a bonus starts on the new clock.
      const waits = this.o.clock.start > now;
      if ((!waits && this.booked(this.watch.step(this.o.stage, playing, now))) || (had && !this.watch.bonus(now))) this.tellAll();
    } else {
      if (this.round.phase === 'build' && this.o.clock.start <= now)
        for (const [name, w] of this.builds) {
          const b = w.step(this.round.stages.get(name)!, playing, now);
          if (!b) continue;
          if (!w.completer(b.id)?.load) this.pending.push({ id: b.id, by: name, line: b.at, order: this.round.order.indexOf(name) });
          this.sends.get(name)?.(this.roundMsg(name));
        }
      const phase = this.round.phase;
      const r = stepRound(this.round, now, playing, [...this.sends.keys()]);
      if (!r) this.endRound();
      else if (r.phase !== phase) {
        this.builds.clear(); // Listen, Vote and Results play no bonuses
        this.tellRound();
      }
    }
  }

  private roundInput(name: string, msg: Record<string, unknown>): boolean {
    const send = this.sends.get(name)!;
    const r = this.round;
    if (msg.t === 'round') {
      if (!(LENGTHS as readonly unknown[]).includes(msg.minutes)) return false;
      if (r) return void send(this.roundMsg(name)), true;
      const now = this.now();
      const started = startRound([...this.sends.keys()], name, msg.minutes as number, this.o.stage.bpm, now, this.minute);
      if (!started) return void send({ t: 'round', phase: null, why: 'A round needs 2 people in Backbeat.' }), true;
      for (const s of started.stages.values()) s.style = this.o.stage.style; // the round plays in the band's style
      for (const n of [...this.held.keys()]) this.release(n); // nothing of the band stays held
      this.round = started;
      const hadBonus = this.watch.bonus(this.now()) !== null;
      this.watch.cancel(this.now(), this.now()); // the band's bonus stops with the band
      for (const [n, st] of started.stages) {
        const w = new ComboWatch(false);
        w.changed(st, this.now(), { by: n, load: false });
        this.builds.set(n, w);
      }
      const dropWaits = this.o.drop !== null && this.o.drop > this.now();
      if (dropWaits) this.o.drop = null; // a private mix is not dropped; one already playing ends on its bar
      if (dropWaits || hadBonus) this.tellAll();
      this.tellRound();
      return true;
    }
    if (msg.t === 'vote') {
      if (!Number.isInteger(msg.mix)) return false;
      if (r && vote(r, name, msg.mix as number)) send(this.roundMsg(name));
      return true;
    }
    if (msg.t === 'cancel') {
      if (r && cancel(r, name)) this.endRound();
      return true;
    }
    if (r?.phase === 'results') this.endRound(); // band: back to the band
    return true;
  }

  /** During a round: a builder's stage messages and presses go to their private stage; the band waits. */
  private inRound(name: string, msg: Record<string, unknown>): boolean {
    const r = this.round!;
    const send = this.sends.get(name)!;
    const mine = r.phase === 'build' && !r.out.has(name) ? r.stages.get(name) : undefined;
    if (msg.t === 'press') {
      if (!isSlot(msg.slot) || typeof msg.down !== 'boolean') return false;
      if (mine) send({ t: 'press', slot: msg.slot, down: msg.down, at: pressAt(this.o.oldClock, this.o.clock, this.now()) });
      return true;
    }
    if (msg.t === 'letgo') return isSlot(msg.slot);
    if (msg.t === 'switch' || msg.t === 'drop') return true; // the band's moves wait for the round's end
    const trial = structuredClone(mine ?? this.o.stage);
    if (!apply(trial, msg)) return false;
    if (mine && msg.t !== 'tempo' && msg.t !== 'playing' && msg.t !== 'load' && msg.t !== 'style') {
      apply(mine, msg);
      this.builds.get(name)?.changed(mine, this.now(), { by: name, load: false });
    }
    send(this.roundMsg(name));
    return true;
  }

  private roundMsg(name: string): RoundMsg {
    const r = this.round;
    if (!r) return { t: 'round', phase: null };
    const listening = r.phase !== 'build';
    const mine = r.phase === 'build' && !r.out.has(name) ? r.stages.get(name) : undefined;
    return {
      t: 'round',
      phase: r.phase,
      starter: r.starter,
      ends: r.ends,
      ...(mine && { mine }),
      ...(listening && { mixes: r.mixes.map((n) => encode(r.stages.get(n)!)), own: r.mixes.indexOf(name), listenFrom: r.listenFrom }),
      voted: r.votes.get(name) ?? null,
      ...(mine && { bonus: this.builds.get(name)?.bonus(this.now()) ?? null }),
      ...(r.phase === 'results' && { results: results(r) }),
    };
  }

  private tellRound(): void {
    for (const [name, send] of this.sends) send(this.roundMsg(name));
  }

  private endRound(): void {
    this.round = null;
    this.builds.clear();
    const pending = this.pending.sort((a, b) => a.line - b.line || a.order - b.order);
    this.pending = [];
    this.tellRound();
    this.tellAll();
    for (const p of pending) this.find(p.id, { by: p.by, load: false }); // after the round's lines, so they stay
  }

  /** The band's bonus was booked: a find, unless it came from a load. Passes the bonus on. */
  private booked(b: Bonus | null): Bonus | null {
    const c = b && this.watch.completer(b.id);
    if (b && c) this.find(b.id, c);
    return b;
  }

  /** Records a combo's first find, by hand, and tells everyone in Backbeat. */
  private find(id: ComboId, c: Completer): void {
    if (c.load || this.album.found().some((f) => f.id === id)) return;
    const f: Found = { id, by: c.by, at: this.wall() };
    this.album.add(f);
    const msg: BackbeatMsg = { t: 'found', ...f, count: known(this.album.found()).length };
    for (const send of this.sends.values()) send(msg);
  }

  private press(name: string, msg: Record<string, unknown>): boolean {
    if (!isSlot(msg.slot) || typeof msg.down !== 'boolean') return false;
    const slot = msg.slot;
    const held = this.held.get(name) ?? new Set<number>();
    if (!msg.down) {
      if (held.delete(slot)) this.sendPress(slot, false); // a release of a held one always goes through
      return true;
    }
    if (held.has(slot)) return true;
    const now = this.now();
    const recent = (this.presses.get(name) ?? []).filter((t) => now - t < 1);
    if (recent.length >= PRESSES_PER_SECOND || !mayChange(this.o, name, { t: 'toggle', slot })) {
      this.presses.set(name, recent);
      return true; // dropped
    }
    this.presses.set(name, [...recent, now]);
    this.held.set(name, held.add(slot));
    const claimed = this.o.claims[slot] === null;
    claimOnTouch(this.o, name, slot);
    if (claimed) this.tellAll();
    this.sendPress(slot, true);
    return true;
  }

  private sendPress(slot: number, down: boolean): void {
    const out: BackbeatMsg = { t: 'press', slot, down, at: pressAt(this.o.oldClock, this.o.clock, this.now()) };
    for (const send of this.sends.values()) send(out);
  }

  /** Releases what a player holds (one character, or all of them). */
  private release(name: string, slot?: number): void {
    const held = this.held.get(name);
    if (!held) return;
    for (const s of [...held]) if (slot === undefined || s === slot) {
      held.delete(s);
      this.sendPress(s, false);
    }
    if (!held.size) this.held.delete(name);
  }

  /** A new tempo or style starts on a bar line; one still waiting to start is dropped. A new
   *  style waits STYLE_MARGIN, so every page can render it, and lets go of held characters. */
  private setClock(style: StyleId, bpm: number): void {
    const stage = this.o.stage;
    if (bpm === stage.bpm && style === stage.style) return;
    const now = this.now();
    const shown = style !== stage.style; // pages let go of what they hold when the style they show changes
    stage.bpm = bpm;
    stage.style = style;
    const playing = clockAt(this.o.oldClock, this.o.clock, now);
    const switched = style !== (playing.style ?? 'dusk');
    this.o.oldClock = playing;
    this.o.clock = retime(playing, bpm, now, switched ? STYLE_MARGIN : undefined, style, this.o.clock.part);
    if (this.o.drop !== null && this.o.drop > now) this.o.drop = null; // a waiting one may no longer fall on a bar line; one playing ends on its own
    this.watch.cancel(now, this.o.clock.start); // a waiting bonus may no longer fall on a loop line; one playing ends where the new clock starts
    if (switched || shown) for (const n of [...this.held.keys()]) this.release(n);
  }

  /** The band moves to a part on a bar: the drop's end if one waits, else 1 s ahead. The latest
   *  clock (waiting or playing) says the part it is going to; a press for that part does nothing. */
  private switchTo(name: string, to: unknown): boolean {
    if (to !== 'verse' && to !== 'chorus') return false;
    const part = to as Part;
    const cur = this.o.clock;
    if ((cur.part ?? 'verse') === part) return true;
    const now = this.now();
    const chorus = part === 'chorus' ? { part } : {};
    const { part: _, ...rest } = cur;
    if (cur.start > now) this.o.clock = { ...rest, ...chorus }; // a waiting clock keeps its bar
    else {
      const d = this.o.drop;
      const end = d === null ? null : d + barLength(clockAt(this.o.oldClock, cur, d).bpm);
      this.o.oldClock = cur;
      this.o.clock = end !== null && end >= now + TEMPO_MARGIN ? { ...rest, start: end, ...chorus } : retime(cur, cur.bpm, now, TEMPO_MARGIN, cur.style, part);
    }
    this.watch.cancel(this.o.clock.start, Infinity); // a bonus waiting past the switch is booked again on the new loop lines
    this.tellAll({ by: name, did: 'switch' });
    return true;
  }

  /** Everything but the Beats out for one bar, on the next bar 1 s ahead; one at a time. */
  private dropIt(name: string): boolean {
    if (this.o.drop !== null) return true;
    this.o.drop = dropAt(this.o.oldClock, this.o.clock, this.now());
    this.tellAll({ by: name, did: 'drop' });
    return true;
  }

  private stageMsg(extra?: { by: string; did: Did }): BackbeatMsg {
    return { t: 'stage', stage: this.o.stage, clock: this.o.clock, oldClock: this.o.oldClock, claims: this.o.claims, playFrom: this.o.playFrom, drop: this.o.drop, bonus: this.watch.bonus(this.now()), ...extra };
  }

  private tellAll(extra?: { by: string; did: Did }): void {
    const m = this.stageMsg(extra);
    for (const send of this.sends.values()) send(m);
  }
}

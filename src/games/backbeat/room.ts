import type { Room, Send } from '../../shared/room.ts';
import { type Clock, clockAt } from './beat.ts';
import { claimOnTouch, type Claims, letGo, loadShared, mayChange, newOnline, type Online, playAt, pressAt, retime, slotOf } from './online.ts';
import { apply, decode, SLOTS, type Stage } from './stage.ts';

/** Server to page. stage: to everyone after a change (by and did name who changed the whole stage). */
export type BackbeatMsg =
  | { t: 'stage'; stage: Stage; clock: Clock; oldClock: Clock | null; claims: Claims; playFrom: number; by?: string; did?: 'tempo' | 'playing' | 'load' }
  | { t: 'pong'; c: number; s: number }
  | { t: 'press'; slot: number; down: boolean; at: number }
  | { t: 'tick' };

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

  constructor(private now: () => number = () => performance.now() / 1000) {
    this.o = newOnline(now());
    this.ticked = now();
  }

  join(name: string, send: Send): void {
    this.sends.set(name, send);
    this.lost.delete(name);
    send(this.stageMsg());
  }

  leave(name: string, lost: boolean): void {
    this.sends.delete(name);
    this.presses.delete(name);
    this.release(name);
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
    if (msg.t === 'press') return this.press(name, msg);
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
      this.setTempo(decode(msg.code as string)!.bpm);
    } else if (msg.t === 'tempo') this.setTempo(msg.bpm as number);
    else apply(this.o.stage, m);
    if (this.o.stage.playing !== wasPlaying) this.o.playFrom = playAt(this.o.oldClock, this.o.clock, this.now());
    const did = msg.t === 'tempo' || msg.t === 'playing' || msg.t === 'load' ? msg.t : undefined;
    this.tellAll(did && { by: name, did });
    return true;
  }

  step(): void {
    const now = this.now();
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

  private setTempo(bpm: number): void {
    if (bpm === this.o.stage.bpm) return;
    const now = this.now();
    this.o.stage.bpm = bpm;
    const playing = clockAt(this.o.oldClock, this.o.clock, now); // a tempo still waiting to start is dropped
    this.o.oldClock = playing;
    this.o.clock = retime(playing, bpm, now);
  }

  private stageMsg(extra?: { by: string; did: 'tempo' | 'playing' | 'load' }): BackbeatMsg {
    return { t: 'stage', stage: this.o.stage, clock: this.o.clock, oldClock: this.o.oldClock, claims: this.o.claims, playFrom: this.o.playFrom, ...extra };
  }

  private tellAll(extra?: { by: string; did: 'tempo' | 'playing' | 'load' }): void {
    const m = this.stageMsg(extra);
    for (const send of this.sends.values()) send(m);
  }
}

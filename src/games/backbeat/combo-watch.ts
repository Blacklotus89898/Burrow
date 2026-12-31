import { barAt, barLength, barStart, type Clock, LOOP_BARS } from './beat.ts';
import { COMBOS, type ComboId, playing } from './combos.ts';
import type { Stage } from './stage.ts';

/** A booked bonus: the combo, and the loop line (room seconds) its 4 bars start on. */
export type Bonus = { id: ComboId; at: number };
/** Who made the change that completed a combo, and whether it was a load (Surprise, a code). */
export type Completer = { by: string; load: boolean };

const BONUS_LOOPS = 2; // a bonus is 2 loops: 4 bars
const EPS = 1e-6;

/**
 * Turns one stage's changes and the clock's loop lines into bonuses. A combo that played a whole
 * loop is booked on the loop line after the next; booking spends it until it stops playing.
 * One bonus at a time; a combo never booked before goes first, then list order.
 */
export class ComboWatch {
  private since = new Map<ComboId, number>(); // playing without a break since
  private spent = new Set<ComboId>();
  private ever = new Set<ComboId>();
  private by = new Map<ComboId, Completer>();
  /** Combos a load put on a stopped band (or that were loaded when it stopped): still the load's when it starts. */
  private loaded = new Map<ComboId, Completer>();
  private booked: (Bonus & { until: number }) | null = null;
  private line: number | null = null;

  /** band: the shared band online, where Solo is each page's own. */
  constructor(private band: boolean) {}

  /** After every change to the stage (or the band starting): who made it. */
  changed(s: Stage, now: number, by: Completer): void {
    const on = new Set(playing(s, this.band));
    if (!s.playing) {
      // Stopped, nothing plays: remember which whole combos a load is behind, until one breaks.
      const there = new Set(playing({ ...s, playing: true }, this.band));
      for (const id of there) {
        const was = this.since.has(id) ? this.by.get(id) : undefined;
        if (by.load) this.loaded.set(id, by);
        else if (was?.load) this.loaded.set(id, was);
      }
      for (const id of [...this.loaded.keys()]) if (!there.has(id)) this.loaded.delete(id);
    }
    for (const id of on)
      if (!this.since.has(id)) {
        this.since.set(id, now);
        this.by.set(id, this.loaded.get(id) ?? by);
        this.loaded.delete(id);
      }
    for (const id of [...this.since.keys()])
      if (!on.has(id)) {
        this.since.delete(id);
        this.spent.delete(id);
      }
  }

  /** Every room step, with the clock playing now. Returns a bonus booked at this step, or null. */
  step(_s: Stage, clock: Clock, now: number): Bonus | null {
    const loop = LOOP_BARS * barLength(clock.bpm);
    const line = barStart(clock, Math.floor(barAt(clock, now) / LOOP_BARS) * LOOP_BARS);
    const first = this.line === null;
    if (!first && Math.abs(line - this.line!) < EPS) return null;
    this.line = line;
    if (first) return null;
    const at = line + loop;
    if (this.booked && this.booked.until > at + EPS) return null; // one at a time
    const ready = COMBOS.filter((c) => {
      const since = this.since.get(c.id);
      return since !== undefined && since <= line - loop + EPS && !this.spent.has(c.id);
    });
    const pick = ready.find((c) => !this.ever.has(c.id)) ?? ready[0];
    if (!pick) return null;
    this.spent.add(pick.id);
    this.ever.add(pick.id);
    this.booked = { id: pick.id, at, until: at + BONUS_LOOPS * loop };
    return { id: pick.id, at };
  }

  /** The booked bonus, waiting or playing; null once its 4 bars are over. */
  bonus(now: number): Bonus | null {
    if (this.booked && now >= this.booked.until - EPS) this.booked = null;
    return this.booked && { id: this.booked.id, at: this.booked.at };
  }

  /** The bonus ends: a waiting one is dropped (and may be booked again), a playing one ends at `until`. */
  cancel(now: number, until: number): void {
    const b = this.booked;
    if (!b) return;
    if (b.at > now + EPS) {
      this.booked = null;
      this.spent.delete(b.id);
      this.ever.delete(b.id); // never heard: it still goes first next time
    } else b.until = Math.min(b.until, until);
  }

  /** Who completed a combo, the last time it started playing. */
  completer(id: ComboId): Completer | undefined {
    return this.by.get(id);
  }
}

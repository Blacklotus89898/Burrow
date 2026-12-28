import { expect, test } from 'vitest';
import type { Clock } from '../src/games/backbeat/beat.ts';
import { ComboWatch } from '../src/games/backbeat/combo-watch.ts';
import { comboById } from '../src/games/backbeat/combos.ts';
import { apply, newStage, type Stage } from '../src/games/backbeat/stage.ts';

// 100 bpm: a bar is 2.4 s, a loop 4.8 s; loop lines at 100, 104.8, 109.6, 114.4, 119.2, 124 …
const clock: Clock = { start: 100, bpm: 100 };
const A = { by: 'A', load: false };

function withCombo(id: string): Stage {
  const s = newStage();
  comboById(id)!.sounds.forEach((sound, slot) => apply(s, { t: 'put', slot, sound }));
  return s;
}
/** Steps the watch every 0.1 s from `from` to `to`; returns the bonuses it booked. */
function run(w: ComboWatch, s: Stage, from: number, to: number, c = clock) {
  const booked = [];
  for (let t = from; t <= to + 1e-9; t += 0.1) {
    const b = w.step(s, c, t);
    if (b) booked.push(b);
  }
  return booked;
}

test('a combo that played a whole loop is booked on the loop line after the next', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  run(w, newStage(), 100, 100.4);
  w.changed(s, 100.5, A);
  expect(run(w, s, 100.5, 109.5)).toEqual([]);
  const [b] = run(w, s, 109.6, 109.7);
  expect(b.id).toBe('dusk-1');
  expect(b.at).toBeCloseTo(114.4, 6);
  expect(w.completer('dusk-1')).toEqual(A);
});

test('a booked combo is not booked again while it stays', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  expect(run(w, s, 100, 130).map((b) => b.id)).toEqual(['dusk-1']);
});

test('a combo that breaks and comes back is booked again', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  run(w, s, 100, 115);
  apply(s, { t: 'mute', slot: 0 });
  w.changed(s, 115, A);
  apply(s, { t: 'mute', slot: 0 });
  w.changed(s, 116, { by: 'B', load: false });
  const again = run(w, s, 115.1, 130);
  expect(again).toHaveLength(1);
  expect(again[0].at).toBeCloseTo(128.8, 6); // counts from 116: whole loop 119.2-124, booked at 124 for 128.8
  expect(w.completer('dusk-1')).toEqual({ by: 'B', load: false });
});

test('one bonus at a time; a never-booked combo goes first', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1'); // characters 0-2
  comboById('dusk-3')!.sounds.forEach((sound, i) => apply(s, { t: 'put', slot: 4 + i, sound }));
  w.changed(s, 100, A);
  const booked = run(w, s, 100, 140);
  expect(booked.map((b) => b.id)).toEqual(['dusk-1', 'dusk-3']);
  expect(booked[1].at - booked[0].at).toBeGreaterThanOrEqual(9.6 - 1e-6); // after the first one's 4 bars
  const w2 = new ComboWatch(true);
  const one = withCombo('dusk-1');
  w2.changed(one, 100, A);
  run(w2, one, 100, 110); // dusk-1 booked once
  apply(one, { t: 'mute', slot: 0 });
  w2.changed(one, 125, A); // dusk-1 breaks
  apply(one, { t: 'mute', slot: 0 });
  comboById('dusk-3')!.sounds.forEach((sound, i) => apply(one, { t: 'put', slot: 4 + i, sound }));
  w2.changed(one, 126, A); // both count again from 126
  expect(run(w2, one, 125, 150)[0]?.id).toBe('dusk-3');
});

test('a booked bonus plays even if the combo breaks', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  run(w, s, 100, 105);
  apply(s, { t: 'mute', slot: 0 });
  w.changed(s, 106, A);
  expect(w.bonus(106)?.id).toBe('dusk-1');
  expect(w.bonus(110)?.id).toBe('dusk-1');
});

test('bonus(now) is null after 4 bars', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  const [b] = run(w, s, 100, 105); // booked at 104.8 for 109.6
  expect(b.at).toBeCloseTo(109.6, 6);
  expect(w.bonus(119.1)).not.toBeNull();
  expect(w.bonus(119.3)).toBeNull();
});

test('cancel drops a waiting bonus and cuts a playing one', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  run(w, s, 100, 105);
  w.cancel(105, 107.2);
  expect(w.bonus(105)).toBeNull();
  const w2 = new ComboWatch(true);
  w2.changed(s, 100, A);
  run(w2, s, 100, 105);
  w2.cancel(110, 112);
  expect(w2.bonus(111.9)?.id).toBe('dusk-1');
  expect(w2.bonus(112.1)).toBeNull();
});

test('a cancelled waiting bonus can be booked again on the new clock', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100, A);
  run(w, s, 100, 105);
  w.cancel(105, 107.2);
  const fast: Clock = { start: 107.2, bpm: 120 }; // bar 2 s, loop 4 s
  const again = run(w, s, 105.1, 120, fast);
  expect(again).toHaveLength(1);
  expect(((again[0].at - 107.2) / 4) % 1).toBeCloseTo(0, 6); // on a loop line of the new clock
});

test('moving a sound between characters does not reset the combo', () => {
  const w = new ComboWatch(true);
  const s = withCombo('dusk-1');
  w.changed(s, 100.5, A);
  run(w, s, 100.5, 107);
  apply(s, { t: 'put', slot: 7, sound: comboById('dusk-1')!.sounds[0] });
  w.changed(s, 107, { by: 'B', load: false });
  const [b] = run(w, s, 107.1, 110);
  expect(b?.at).toBeCloseTo(114.4, 6);
  expect(w.completer('dusk-1')).toEqual(A);
});

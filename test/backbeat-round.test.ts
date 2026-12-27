import { expect, test } from 'vitest';
import { barLength } from '../src/games/backbeat/beat.ts';
import { MARGIN } from '../src/games/backbeat/online.ts';
import { cancel, MIX_BARS, RESULTS_SECONDS, results, type Round, startRound, stepRound, VOTE_SECONDS, vote } from '../src/games/backbeat/round.ts';
import { apply, decode } from '../src/games/backbeat/stage.ts';

const clock = { start: 0, bpm: 100 }; // 2.4 s bars
const first = () => 0; // Fisher-Yates with rand 0 swaps each item with the first

/** Builds a round of ana and bob (and cy, who builds nothing) at time 100. */
function round(people = ['ana', 'bob', 'cy']): Round {
  const r = startRound(people, 'ana', 2, 100, 100, 60, () => 0.999)!;
  apply(r.stages.get('ana')!, { t: 'put', slot: 0, sound: 'b1' });
  apply(r.stages.get('bob')!, { t: 'put', slot: 1, sound: 'v1' });
  return r;
}
const toListen = (r: Round) => stepRound(r, 220.1, clock, ['ana', 'bob', 'cy'])!;

test('a round needs 2 people and a known length, started by one of them', () => {
  expect(startRound(['ana'], 'ana', 3, 100, 0)).toBeNull();
  expect(startRound(['ana', 'bob'], 'ana', 4, 100, 0)).toBeNull();
  expect(startRound(['ana', 'bob'], 'cy', 3, 100, 0)).toBeNull();
  const r = startRound(['ana', 'bob'], 'ana', 3, 110, 50)!;
  expect(r).toMatchObject({ phase: 'build', starter: 'ana', ends: 230, builders: ['ana', 'bob'] });
  for (const n of ['ana', 'bob']) {
    expect(r.stages.get(n)!.bpm).toBe(110);
    expect(r.stages.get(n)!.slots.every((x) => x.sound === null)).toBe(true);
  }
  expect(startRound(['ana', 'bob'], 'ana', 2, 100, 0, 3)!.ends).toBe(6); // a test minute of 3 s
});

test('building goes on until the time is up', () => {
  const r = round();
  expect(stepRound(r, 219.9, clock, ['ana', 'bob'])).toBe(r);
  expect(r.phase).toBe('build');
});

test('Listen plays the mixes with a sound, shuffled, from a bar line at least MARGIN ahead', () => {
  const r = startRound(['ana', 'bob', 'cy'], 'ana', 2, 100, 100, 60, first)!;
  apply(r.stages.get('ana')!, { t: 'put', slot: 0, sound: 'b1' });
  apply(r.stages.get('bob')!, { t: 'put', slot: 1, sound: 'v1' });
  const kept = stepRound(r, 220.1, clock, ['ana', 'bob', 'cy'])!;
  expect(kept.phase).toBe('listen');
  expect(kept.mixes).toEqual(['bob', 'ana']); // rand 0 swaps each with the first: [ana, bob] -> [bob, ana]
  expect(kept.listenFrom).toBeCloseTo(220.8); // 220.1 + MARGIN = 220.3 -> next bar line 220.8 (bar 92 of 2.4 s)
  expect(kept.listenFrom - 220.1).toBeGreaterThanOrEqual(MARGIN);
  expect(kept.ends).toBeCloseTo(220.8 + 2 * MIX_BARS * barLength(100));
  const other = toListen(round());
  expect(other.mixes).toEqual(['ana', 'bob']); // rand near 1 keeps the order
});

test('after Listen comes Vote; a vote for your own mix, twice, out of range or outside Vote is refused', () => {
  const r = toListen(round());
  expect(vote(r, 'bob', 0)).toBe(false); // not Vote yet
  stepRound(r, r.ends, clock, ['ana', 'bob', 'cy']);
  expect(r.phase).toBe('vote');
  expect(r.ends).toBeCloseTo(r.listenFrom + 2 * MIX_BARS * barLength(100) + VOTE_SECONDS, 1);
  expect(vote(r, 'ana', 0)).toBe(false); // mix 0 is ana's
  expect(vote(r, 'ana', 2)).toBe(false);
  expect(vote(r, 'ana', 1.5)).toBe(false);
  expect(vote(r, 'ana', 1)).toBe(true);
  expect(vote(r, 'ana', 1)).toBe(false);
});

test('Vote ends early when every voter has voted, and a tie means all tied win', () => {
  const r = toListen(round());
  stepRound(r, r.ends, clock, ['ana', 'bob', 'cy']);
  const now = r.ends - VOTE_SECONDS + 1;
  vote(r, 'ana', 1);
  vote(r, 'bob', 0);
  expect(stepRound(r, now, clock, ['ana', 'bob', 'cy'])!.phase).toBe('vote'); // cy has not voted
  stepRound(r, now, clock, ['ana', 'bob']); // cy left
  expect(r.phase).toBe('results');
  expect(r.ends).toBeCloseTo(now + RESULTS_SECONDS);
  const res = results(r);
  expect(res.map((x) => [x.name, x.votes, x.won])).toEqual([
    ['ana', 1, true],
    ['bob', 1, true],
  ]);
  expect(decode(res[0].code)!.slots[0].sound).toBe('b1');
  expect(stepRound(r, r.ends, clock, ['ana', 'bob'])).toBeNull();
});

test('fewer than 2 mixes: no vote; none at all: straight to Results', () => {
  const one = startRound(['ana', 'bob'], 'ana', 2, 100, 100)!;
  apply(one.stages.get('ana')!, { t: 'put', slot: 0, sound: 'b1' });
  stepRound(one, 220.1, clock, ['ana', 'bob']);
  expect(one.mixes).toEqual(['ana']);
  stepRound(one, one.ends, clock, ['ana', 'bob']);
  expect(one.phase).toBe('results');
  expect(results(one)).toEqual([expect.objectContaining({ name: 'ana', votes: 0, won: false })]);
  const none = startRound(['ana', 'bob'], 'ana', 2, 100, 100)!;
  stepRound(none, 220.1, clock, ['ana', 'bob']);
  expect(none.phase).toBe('results');
  expect(results(none)).toEqual([]);
});

test('only the starter can cancel, and only while building', () => {
  const r = round();
  expect(cancel(r, 'bob')).toBe(false);
  expect(cancel(r, 'ana')).toBe(true);
  const later = toListen(round());
  expect(cancel(later, 'ana')).toBe(false);
});

test('a mix that would not sound (all off or muted, or only Hit and Gate characters) is left out like an empty one', () => {
  const r = round();
  apply(r.stages.get('ana')!, { t: 'put', slot: 0, sound: 'b1' });
  apply(r.stages.get('ana')!, { t: 'toggle', slot: 0 }); // off
  apply(r.stages.get('bob')!, { t: 'put', slot: 1, sound: 'v1' });
  apply(r.stages.get('bob')!, { t: 'mode', slot: 1, mode: 'hit' });
  apply(r.stages.get('cy')!, { t: 'put', slot: 2, sound: 'c1' });
  const listen = toListen(r);
  expect(listen.mixes).toEqual(['cy']);
});

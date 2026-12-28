import { barLength, type Clock } from './beat.ts';
import { playAt } from './online.ts';
import { audible, encode, newStage, type Stage } from './stage.ts';

/** A compare round: everyone builds a mix alone, then all listen, vote and see who won. */

export const LENGTHS = [2, 3, 5] as const; // minutes
export const MIX_BARS = 4; // each mix plays this long in Listen
export const VOTE_SECONDS = 30;
export const RESULTS_SECONDS = 20;

export type Phase = 'build' | 'listen' | 'vote' | 'results';

/**
 * ends: server time the phase ends. builders: who build (the people there at the start).
 * out: builders who left on purpose (their mix still plays if it has a sound). mixes: builders
 * in play order (from order, the builders shuffled at the start, with a sound). votes: voter -> mix index.
 */
export type Round = {
  phase: Phase;
  starter: string;
  ends: number;
  builders: string[];
  order: string[];
  out: Set<string>;
  stages: Map<string, Stage>;
  mixes: string[];
  listenFrom: number;
  votes: Map<string, number>;
};

/** null when fewer than 2 people, an unknown length, or a starter who is not there. */
export function startRound(people: string[], name: string, minutes: number, bpm: number, now: number, minute = 60, rand = Math.random): Round | null {
  if (people.length < 2 || !(LENGTHS as readonly number[]).includes(minutes) || !people.includes(name)) return null;
  const stages = new Map(people.map((p) => [p, { ...newStage(), bpm }]));
  return { phase: 'build', starter: name, ends: now + minutes * minute, builders: [...people], order: shuffle(people, rand), out: new Set(), stages, mixes: [], listenFrom: 0, votes: new Map() };
}

/** A mix with a loop that sounds: Listen plays loops only, so presses-only or all-off mixes are empty. */
const hasSound = (s: Stage | undefined) => !!s?.slots.some((x, i) => x.mode === 'loop' && audible(s, i));

function shuffle<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Who among the voters still has a mix to vote for (not their own). */
const canVote = (r: Round, voter: string) => r.mixes.some((m) => m !== voter);

/**
 * Moves the round on when its phase has ended (Vote also when every voter has voted).
 * Returns the round, or null when Results are over. clock: the shared clock playing now.
 */
export function stepRound(r: Round, now: number, clock: Clock, voters: string[]): Round | null {
  const eligible = voters.filter((v) => canVote(r, v));
  const allVoted = r.phase === 'vote' && eligible.length > 0 && eligible.every((v) => r.votes.has(v));
  if (now < r.ends && !allVoted) return r;
  if (r.phase === 'build') {
    r.mixes = r.order.filter((b) => hasSound(r.stages.get(b)));
    if (!r.mixes.length) return toResults(r, now);
    r.phase = 'listen';
    r.listenFrom = playAt(null, clock, now);
    r.ends = r.listenFrom + r.mixes.length * MIX_BARS * barLength(clock.bpm);
    return r;
  }
  if (r.phase === 'listen') {
    if (r.mixes.length < 2) return toResults(r, now);
    r.phase = 'vote';
    r.ends = now + VOTE_SECONDS;
    return r;
  }
  if (r.phase === 'vote') return toResults(r, now);
  return null;
}

function toResults(r: Round, now: number): Round {
  r.phase = 'results';
  r.ends = now + RESULTS_SECONDS;
  return r;
}

export function vote(r: Round, voter: string, mix: number): boolean {
  if (r.phase !== 'vote' || !Number.isInteger(mix) || mix < 0 || mix >= r.mixes.length) return false;
  if (r.mixes[mix] === voter || r.votes.has(voter)) return false;
  r.votes.set(voter, mix);
  return true;
}

/** Each mix in play order with its votes; the most votes win (all of them on a tie, nobody without votes). */
export function results(r: Round): { name: string; code: string; votes: number; won: boolean }[] {
  const counts = r.mixes.map((_, i) => [...r.votes.values()].filter((v) => v === i).length);
  const most = Math.max(0, ...counts);
  return r.mixes.map((name, i) => ({ name, code: encode(r.stages.get(name)!), votes: counts[i], won: most > 0 && counts[i] === most }));
}

/** Only the starter, only while building. */
export function cancel(r: Round, name: string): boolean {
  return r.phase === 'build' && name === r.starter;
}

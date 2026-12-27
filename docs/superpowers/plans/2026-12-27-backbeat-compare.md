# Backbeat Compare Round Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** friends each build a mix in the same time, listen to all mixes together, vote, and see who won.

**Architecture:**
- Pure round rules in `src/games/backbeat/round.ts` (phases, timers, mixes, votes) on an injected
  clock. They run on the server; the page only shows what the room sends.
- `BackbeatRoom` holds `round: Round | null`. During a round it routes builders' stage messages and
  presses to their private stage, refuses changes to the shared band, and drives the phases in `step()`.
- The page plays whatever stage holds at each bar's time (`stageAt(t)`): its private stage while
  building, the mix whose 4 bars contain `t` while listening, the shared band otherwise.

**Tech Stack:** TypeScript, Web Audio, the arcade hub, vitest, Playwright (real server: `test/e2e/server.ts`).

**Spec:** `docs/superpowers/specs/2026-12-27-backbeat-compare-design.md`.

## Global Constraints
- Lengths 2, 3 (default) or 5 minutes. At least 2 people in Backbeat to start.
- Listen: 4 bars per mix (`MIX_BARS = 4`), shuffled, no names, empty mixes left out, loops only.
- Vote: 30 s (`VOTE_SECONDS`), ends early when every voter has voted; not your own mix; one vote each.
- Results: 20 s (`RESULTS_SECONDS`) or **Back to the band**; a tie means all tied win.
- Listen starts on a bar line at least `MARGIN` (0.2 s) after building ends, on the shared clock.
- Tempo is fixed during a round (tempo, play and load messages are answered with the round state).
- `PROTOCOL` 5 → 6. No DOM in `round.ts` or `room.ts`. Original names only.
- `npm run check && npm test && npm run e2e && npm run load` before the PR.

## Review Focus
1. Fewer than 2 non-empty mixes at Listen: what there is plays, then Results without a vote
   ("Not enough mixes to vote"). Zero mixes: straight to Results.
2. A builder who loses their connection and returns during Build gets their private stage back.
3. A player who joins during a round watches: no private stage, but votes; one who joins during
   Results goes back to the band with everyone.
4. A vote for your own mix, a second vote, or a vote outside Vote changes nothing and keeps the
   connection (returns true).
5. Every page plays the same mix at the same time in Listen (mixes switch on bar lines of the shared clock).

### Task 1: Round rules (`round.ts`)
**Files:** Create `src/games/backbeat/round.ts`; Test `test/backbeat-round.test.ts`.

**Interfaces — Produces:**
- `type Phase = 'build' | 'listen' | 'vote' | 'results'`
- `type Round = { phase: Phase; starter: string; ends: number; builders: string[]; out: Set<string>;
  stages: Map<string, Stage>; mixes: string[] /* builder names in play order */; listenFrom: number;
  votes: Map<string, number> /* voter -> mix index */ }`
- `startRound(people: string[], name: string, minutes: number, bpm: number, now: number, minute = 60, rand = Math.random): Round | null`
  (null when fewer than 2 people or minutes not in 2/3/5).
- `stepRound(r: Round, now: number, clock: Clock, voters: string[]): Round | null` — moves on when
  `ends` has passed: build → listen (picks `mixes` from non-empty stages of builders, shuffled;
  `listenFrom = playAt(null, clock, now)`; `ends = listenFrom + mixes.length * MIX_BARS * barLength`),
  listen → vote (or → results when fewer than 2 mixes), vote → results (also early when every
  voter has voted), results → null.
- `vote(r: Round, voter: string, mix: number): boolean` — false when not Vote, out of range, own mix or already voted.
- `results(r: Round): { name: string; code: string; votes: number; won: boolean }[]` in play order.
- `cancel(r: Round, name: string): boolean` — true only for the starter during Build.

- [ ] **Step 1:** tests: start needs 2 people and a known length; each builder gets an empty stage at
  the band's bpm; build ends at `now + minutes*minute`; Listen leaves out empty and left-on-purpose-empty
  mixes, shuffles with the injected `rand`, starts on a bar line ≥ MARGIN ahead; votes (own, twice,
  outside Vote, out of range → false); Vote ends early when all voters voted; ties all win; fewer
  than 2 mixes skips Vote; cancel only by the starter in Build.
- [ ] **Step 2:** run `npx vitest run test/backbeat-round.test.ts` — Expected: FAIL (no module).
- [ ] **Step 3:** implement `round.ts`.
- [ ] **Step 4:** run it again — Expected: PASS. Commit `feat(backbeat): compare round rules`.

### Task 2: The room runs rounds
**Files:** Modify `src/games/backbeat/room.ts`, `src/shared/protocol.ts`, `src/server/main.ts`, `test/e2e/server.ts`;
Test `test/backbeat-room.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:** messages page → room: `{t:'round', minutes}`,
`{t:'cancel'}`, `{t:'vote', mix}`, `{t:'band'}` (Back to the band, Results only). Room → page:
`{t:'round', phase, starter, ends, mine?: Stage, mixes?: string[] /* codes, from Listen on */,
listenFrom?: number, voted?: number | null, results?: ReturnType<typeof results>, why?: string}`
and `{t:'round', phase: null}` when none. `mine` goes only to its builder.
`new BackbeatRoom(now, minute = 60)`: seconds in a round's minute. `main.ts` reads
`BURROW_BACKBEAT_MINUTE` (default 60, for tests only; README env table); `freshServer()` may pass env.

- [ ] **Step 1:** tests:
  - start → every player gets the round; each builder's `mine` only to them;
  - a builder's `put` changes only their private stage; the shared stage and claims stay;
  - a builder's press goes only to them, with `at` as before;
  - tempo/play/load during a round → nothing changes, sender gets the round back, returns true;
  - watcher (joined mid-round) gets the round without `mine`; can vote;
  - lost builder returns in Build and gets `mine` back;
  - `step()` drives the phases on the injected clock; Listen sends all codes; Results to all;
  - `band` in Results and the 20 s end both send `{t:'round', phase: null}` and the unchanged shared stage;
  - starter cancel; others' cancel ignored; broken messages (bad minutes, bad mix) → false.
- [ ] **Step 2:** run room tests — Expected: the new ones FAIL.
- [ ] **Step 3:** implement; `PROTOCOL = 6`.
- [ ] **Step 4:** room + round tests PASS; `npm test` green. Commit `feat(backbeat): the room runs compare rounds`.

### Task 3: Playing the stage of each bar
**Files:** Modify `src/games/backbeat/plan.ts`, `src/games/backbeat/audio.ts`; Test `test/backbeat-plan.test.ts`.

**Interfaces — Produces:** `plan()` and `planOn()` take `s: Stage | ((t: number) => Stage)`; a bar is
booked from the stage at its start time. `Player.run(getStage: (t?: number) => Stage)`.
`listenStage(mixes: Stage[], from: number, clock: Clock, t: number): Stage | null` in `plan.ts`
(the mix whose `MIX_BARS` bars contain `t`; null outside Listen).

- [ ] **Step 1:** tests: a function stage switches mixes exactly on a bar line (bar before from the first
  mix, bar at the line from the second); `listenStage` before, inside and after Listen.
- [ ] **Step 2:** run plan tests — Expected: FAIL.
- [ ] **Step 3:** implement; Player books each bar from `getStage(barStart)`; presses keep using `getStage()`.
- [ ] **Step 4:** plan tests PASS; solo e2e `test/e2e/backbeat.spec.ts` PASS. Commit `feat(backbeat): book each bar from its own stage`.

### Task 4: The round on the page
**Files:** Modify `src/games/backbeat/view.ts`, `src/client/style.css`; Test `test/e2e/backbeat-together.spec.ts`.

- [ ] **Step 1:** e2e (two browsers, real server):
  - Ana starts a 2-minute round; the test server runs with `BURROW_BACKBEAT_MINUTE=3`, so Build lasts 6 s;
  - both see the timer; Ana and Bob build different mixes and do not hear each other's
    (`booked()` has only their own sounds);
  - at Listen both pages book the same mix codes at the same room times; "Mix 1 of 2" shows;
  - Bob votes for Ana's mix; Ana cannot vote for her own (button disabled);
  - Results show Ana won with 1 vote and both save codes; **Back to the band** returns both to the
    shared stage as it was.
- [ ] **Step 2:** run it — Expected: FAIL.
- [ ] **Step 3:** implement the round panel: **Start a round** + length select (shown with ≥2 people),
  timer (last 10 s big), Build on `mine` (the stage controls act on the private stage; claims and
  owner labels hidden), Listen label, vote buttons + **Play again** (page-only, 4 bars from the
  next bar), Results list with save codes and **Back to the band**, **Cancel** for the starter.
- [ ] **Step 4:** e2e PASS; full `npm run e2e` PASS. Commit `feat(backbeat): compare rounds on the page`.

### Task 5: Docs, load, PR, deploy
- [ ] README: "Compare round" paragraph.
- [ ] `npm run load` PASS (the Backbeat load players do not start rounds).
- [ ] Final opus review, one fix pass, PRs (ask first), Homelab image bump.

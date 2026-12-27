# Backbeat Online Shared Stage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** friends in the arcade jam on one Backbeat stage and hear Hits and changes on the same beat.

**Architecture:**
- Pure rules in `src/games/backbeat/online.ts` (claims, who may change what, server-time beats)
  and `sync.ts` (clock offset). They run on the server and in the browser.
- `BackbeatRoom` keeps one shared stage, a server clock and claims.
- The view schedules on server time mapped to its audio clock. Solo runs the same room in the page,
  with offset 0.

**Tech Stack:** TypeScript, Web Audio, the arcade hub, vitest, Playwright (real server: `test/e2e/server.ts`).

**Spec:** `docs/superpowers/specs/2026-12-27-backbeat-online-design.md`, adding to `2026-12-26-backbeat-design.md`.

## Global Constraints
- `MARGIN = 0.2` s: Hits, Gates, tempo and play changes land at least this far ahead of server time.
- `PROTOCOL` 4 → 5.
- No DOM in `online.ts`, `sync.ts` or `room.ts`. A fault closes only the Backbeat room.
- Plain `http://` must work. Original names only.
- `npm run check && npm test && npm run e2e && npm run load` before the PR.

## Review Focus
1. A press arriving late (after its beat) is never booked in the past: the beat is picked from server time.
2. A player who reconnects within 30 s gets their claims and the same stage. After 30 s, the
   claims are free and someone else can take them.
3. Two players touching the same free character at once: exactly one gets it. The other gets
   the stage back unchanged.
4. A tempo change mid-loop: everyone switches on the same bar, with no doubled or missing bar.
5. A message for another player's character is refused without changing anything. It is
   counted as a bad message like any other.

### Task 1: Shared rules (`online.ts`)
**Interfaces (produces):**
- `type Claims = (string | null)[]` (one per slot).
- `type Online = { stage: Stage; clock: Clock; claims: Claims }`.
- `mayChange(o: Online, name: string, m: StageMsg): boolean`. Slot messages need a free slot or
  one of your own; tempo, playing and load are open to anyone.
- `claimOnTouch(o, name, slot): void`.
- `letGo(o, name, slot?): void`.
- `loadShared(o, name, code): boolean` replaces only free and own slots.
- `pressBeat(c: Clock, now: number): number` = `nextBeat(c, now + MARGIN)`.
- `retime(c: Clock, bpm: number, now: number): Clock` starts at the next bar at least `MARGIN` ahead.
- [ ] Tests in `test/backbeat-online.test.ts`:
  - free slot claimed by the first touch;
  - other player refused;
  - let go frees the slot;
  - load keeps others' slots;
  - pressBeat is never before `now + 0.2` (sweep now over 3 bars);
  - retime has no doubled or missing bar at bpm 100→137;
  - same-time touches: the second is refused.
- [ ] Run: FAIL. Implement. Run: PASS. Commit.

### Task 2: Clock sync (`sync.ts`)
**Interfaces:**
- `type Sample = { sent: number; got: number; server: number }`.
- `offset(samples: Sample[]): number` returns server minus local, from the sample with the
  shortest round trip.
- `audioTime(server: number, off: number, perfNow: number, ctxNow: number): number`.
- [ ] Tests:
  - best of samples with jitter;
  - 150 ms one-way delay gives an error under 10 ms when one sample is symmetric;
  - audioTime round trip.
- [ ] FAIL, implement, PASS, commit.

### Task 3: Shared room
**Files:** `room.ts`, `src/shared/protocol.ts` (PROTOCOL 5), `test/backbeat-room.test.ts`.

**Interfaces (messages):**
- Page → server:
  - `StageMsg | {t:'ping', c} | {t:'press', slot, down} | {t:'letgo', slot}`.
- Server → page:
  - `{t:'stage', stage, clock, claims, by?, did?}` to all;
  - `{t:'pong', c, s}` to the sender;
  - `{t:'hit', slot, beat}` to all;
  - `{t:'gate', slot, down, at}` to all.
- The room takes `now: () => number` (seconds) for tests.
- [ ] Tests:
  - two players share one stage;
  - refused change → `input` false and nothing sent;
  - a press gives one `hit` with beat ≥ now+0.2 to both;
  - more than 20 presses/s dropped;
  - lost player keeps claims 30 s, then they are freed by `step()`;
  - leave frees at once;
  - tempo change broadcasts `retime`'s clock;
  - the fault test still closes only this room.
- [ ] FAIL, implement, PASS, commit.

### Task 4: View online
**Files:** `view.ts`, `audio.ts` (scheduling on a given clock), `style.css`.

- Pings at join (5) and every 10 s. The clock maps through `audioTime`.
- Server `hit`/`gate` messages are booked by the player. Online, local presses only send.
- The name badge on claimed characters; disabled controls for others' characters; a Let go button.
- The status line: "<name> set tempo 110".
- [ ] e2e (solo, still in `backbeat.spec.ts`): all existing tests pass unchanged (offset 0).
- [ ] e2e `test/e2e/backbeat-together.spec.ts` (real server, two browsers):
  - B sees A's claim and cannot change it;
  - A's Hit is booked for the same beat in both, with 150 ms delay added to B's socket messages
    (an in-page wrapper on WebSocket.send/onmessage, test-only);
  - tempo by B changes both on the same bar;
  - A reloads within 30 s: same stage, claims kept.
- [ ] FAIL, implement, PASS, commit.

### Task 5: Docs, load, PR, deploy
- [ ] README: online section and "My calls".
- [ ] `npm run load` with a Backbeat room.
- [ ] Final opus review, one fix pass, PRs (ask first), Homelab image bump.
- [ ] The owner tests with a friend over the VPN.

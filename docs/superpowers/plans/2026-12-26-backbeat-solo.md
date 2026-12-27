# Backbeat PR 1: Solo Jam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third arcade game, Backbeat, where you drop sounds on 8 characters and they loop in time; it works alone in the page (`/?solo&game=backbeat`) and in the arcade (each player has a private stage).

**Architecture:** Shared rules in `src/games/backbeat/` (beat math, sound list, stage state, save code, which bar segments play) run in the browser and on the server. The `BackbeatRoom` keeps one private stage per player. The browser renders the sounds with Web Audio and books bar-long segments ahead on the `AudioContext` clock, so changes land on the next bar and nothing drifts.

**Tech Stack:** TypeScript, Vite, Vitest, Playwright, Web Audio (`OfflineAudioContext`, `AudioBufferSourceNode`). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-26-backbeat-design.md` (this plan is build step 1; steps 2–5 get their own plans). The secret bonus combos are deferred to a later PR, as the design allows.

## Global Constraints

- Original art, names and sounds only; nothing from Incredibox but the idea.
- `src/shared/` and game rules: no sockets, files, DOM or audio. Audio and DOM only in `view.ts`, `synth.ts`, `audio.ts`.
- A changed message format needs `PROTOCOL` + 1 (2 → 3).
- The page must work on plain `http://`: no `crypto.subtle`, clipboard or service worker.
- A fault in a Backbeat room closes that room only (the hub's `guard` does this; do not catch around it).
- 8 characters; 20 sounds in 4 roles (`beats`, `bass`, `chords`, `voices`), 5 each; loops are 2 bars of 4/4; tempo default 100, allowed 70–140.
- Changes take effect on the next bar.
- Keys: `1`–`8` select a character; `Q W E R T Y U I` toggle characters 1–8 on/off (Loop mode); `M` mute, `S` solo the selected one; `Space` stop/start all.
- Tests first. Before the PR: `npm run check && npm test && npm run e2e`.

## Review Focus

1. Audio cannot start before a click/key (browser autoplay rule): the page shows "Click or press a key to start" and books nothing until the `AudioContext` runs.
2. A hidden tab throttles timers: when the scheduler wakes late, it never books a bar whose start is already past; it skips to the next bar (no burst of stacked sounds).
3. A pasted save code that is broken, too long or has unknown sounds or tempo out of range is refused with a message and the stage is unchanged.
4. Mashing a key many times within one bar: only the state at the bar start counts; never two copies of one segment.
5. One sound on two characters: not allowed; dropping it on a second character moves it there.

---

## File map

- Create `src/games/backbeat/beat.ts` — beat math (pure).
- Create `src/games/backbeat/sounds.ts` — the 20 sound ids, names, roles (pure, no audio).
- Create `src/games/backbeat/stage.ts` — stage state, messages, `apply`, `encode`/`decode` (pure).
- Create `src/games/backbeat/plan.ts` — which segments to book for a time window (pure).
- Create `src/games/backbeat/room.ts` — `BackbeatRoom implements Room`.
- Create `src/games/backbeat/synth.ts` — renders the 20 loops with `OfflineAudioContext`.
- Create `src/games/backbeat/audio.ts` — look-ahead timer that turns plans into `AudioBufferSourceNode`s.
- Create `src/games/backbeat/view.ts` — `openBackbeat: OpenView`, the page.
- Modify `src/shared/room.ts` (GAMES), `src/shared/protocol.ts` (PROTOCOL 3), `src/client/lobby.ts` (CARD), `src/client/link.ts` (`soloLink` per game), `src/client/main.ts` (`?game=`), `src/server/main.ts` (room), `src/client/style.css`, `index.html` (solo link), `README.md`.
- Tests: `test/backbeat-beat.test.ts`, `test/backbeat-stage.test.ts`, `test/backbeat-plan.test.ts`, `test/backbeat-room.test.ts`, `test/hub.test.ts` (new key), `test/e2e/backbeat.spec.ts`.

---

### Task 1: Beat math and sound list

**Files:**
- Create: `src/games/backbeat/beat.ts`, `src/games/backbeat/sounds.ts`
- Test: `test/backbeat-beat.test.ts`

**Interfaces:**
- Produces (`beat.ts`):
  - `BEATS = 4`, `LOOP_BARS = 2`, `TEMPO = { min: 70, max: 140, start: 100 }`
  - `type Clock = { start: number; bpm: number }` (seconds on whatever clock the caller uses)
  - `barLength(bpm: number): number` — seconds per bar
  - `barAt(c: Clock, t: number): number` — index of the bar `t` falls in (floor; negative before start)
  - `barStart(c: Clock, bar: number): number`
  - `nextBar(c: Clock, t: number): number` — index of the first bar whose start is `>= t` (a bar starting exactly at `t` counts)
- Produces (`sounds.ts`):
  - `type Role = 'beats' | 'bass' | 'chords' | 'voices'`, `ROLES: Role[]` in that order
  - `SOUNDS: readonly { id: string; role: Role; name: string }[]` — 20 entries, 5 per role, ids `b1..b5`, `l1..l5` (bass), `c1..c5`, `v1..v5`; names are the builder's own short words
  - `soundById(id: string): (typeof SOUNDS)[number] | undefined`

- [ ] **Step 1: Write the failing tests**

```ts
test('bar length at 100 bpm is 2.4 s', () => expect(barLength(100)).toBeCloseTo(2.4));
test('barAt and barStart agree', () => {
  const c = { start: 10, bpm: 100 };
  expect(barAt(c, 10)).toBe(0);
  expect(barAt(c, 12.39)).toBe(0);
  expect(barAt(c, 12.4)).toBe(1);
  expect(barAt(c, 9)).toBe(-1);
  expect(barStart(c, 3)).toBeCloseTo(17.2);
});
test('nextBar counts a bar that starts exactly now', () => {
  const c = { start: 0, bpm: 120 }; // 2 s bars
  expect(nextBar(c, 4)).toBe(2);
  expect(nextBar(c, 4.001)).toBe(3);
});
test('20 sounds, 5 per role, unique ids', () => {
  expect(SOUNDS).toHaveLength(20);
  for (const r of ROLES) expect(SOUNDS.filter((s) => s.role === r)).toHaveLength(5);
  expect(new Set(SOUNDS.map((s) => s.id)).size).toBe(20);
});
```

- [ ] **Step 2:** Run `npx vitest run test/backbeat-beat.test.ts` — FAIL (modules missing).
- [ ] **Step 3:** Implement both files. Use a small epsilon (1e-9) in `barAt` so float error at a boundary does not round down.
- [ ] **Step 4:** Run the test — PASS.
- [ ] **Step 5:** Commit `feat(backbeat): beat math and sound list`.

---

### Task 2: Stage state, messages and save code

**Files:**
- Create: `src/games/backbeat/stage.ts`
- Test: `test/backbeat-stage.test.ts`

**Interfaces:**
- Consumes: `TEMPO`, `soundById` from Task 1.
- Produces:
  - `SLOTS = 8`
  - `type Slot = { sound: string | null; on: boolean; mute: boolean; solo: boolean }`
  - `type Stage = { bpm: number; playing: boolean; slots: Slot[] }`
  - `newStage(): Stage` — bpm 100, playing true, 8 empty slots with `on: true`
  - `type StageMsg = { t: 'put'; slot: number; sound: string | null } | { t: 'toggle'; slot: number } | { t: 'mute'; slot: number } | { t: 'solo'; slot: number } | { t: 'playing'; on: boolean } | { t: 'tempo'; bpm: number } | { t: 'load'; code: string }`
  - `apply(s: Stage, m: unknown): boolean` — mutates `s`; false for anything not a valid `StageMsg` (wrong type, slot out of 0..7 or not an integer, unknown sound, bpm out of range or not an integer, bad code). `put` of a sound already on another slot moves it (the other slot becomes empty). `load` replaces the whole stage with the decoded one.
  - `audible(s: Stage, slot: number): boolean` — has a sound, `on`, not `mute`, and if any slot is `solo`, this one is `solo`.
  - `encode(s: Stage): string` / `decode(code: string): Stage | null` — a short text code (builder's format, e.g. `bb1.100.b2-l1-...`, `_` for empty, flags as letters). `decode` returns null for anything invalid or longer than 200 characters; a decoded stage always passes the same checks as `apply`. `encode(decode(x))` round-trips.

- [ ] **Step 1: Write the failing tests**

```ts
test('put, move and empty', () => {
  const s = newStage();
  expect(apply(s, { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
  expect(apply(s, { t: 'put', slot: 3, sound: 'b1' })).toBe(true);
  expect(s.slots[0].sound).toBeNull();
  expect(s.slots[3].sound).toBe('b1');
  expect(apply(s, { t: 'put', slot: 3, sound: null })).toBe(true);
  expect(s.slots[3].sound).toBeNull();
});
test.each([
  { t: 'put', slot: 8, sound: 'b1' },
  { t: 'put', slot: 1.5, sound: 'b1' },
  { t: 'put', slot: 0, sound: 'nope' },
  { t: 'tempo', bpm: 69 },
  { t: 'tempo', bpm: 141 },
  { t: 'load', code: 'garbage' },
  { t: 'dance' },
  null,
])('refuses %j and changes nothing', (m) => {
  const s = newStage();
  const before = structuredClone(s);
  expect(apply(s, m)).toBe(false);
  expect(s).toEqual(before);
});
test('solo wins over the rest, mute wins over solo', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  apply(s, { t: 'put', slot: 1, sound: 'l1' });
  apply(s, { t: 'solo', slot: 1 });
  expect([audible(s, 0), audible(s, 1)]).toEqual([false, true]);
  apply(s, { t: 'mute', slot: 1 });
  expect(audible(s, 1)).toBe(false);
});
test('save code round-trips and refuses junk', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 2, sound: 'v4' });
  apply(s, { t: 'tempo', bpm: 128 });
  apply(s, { t: 'mute', slot: 2 });
  expect(decode(encode(s))).toEqual(s);
  expect(decode('x'.repeat(201))).toBeNull();
  expect(decode(encode(s).replace('v4', 'zz'))).toBeNull();
});
```

- [ ] **Step 2:** Run `npx vitest run test/backbeat-stage.test.ts` — FAIL.
- [ ] **Step 3:** Implement `stage.ts`. `decode` reuses the same validation as `apply` (one check function).
- [ ] **Step 4:** Run the test — PASS.
- [ ] **Step 5:** Commit `feat(backbeat): stage rules and save code`.

---

### Task 3: Booking plan

**Files:**
- Create: `src/games/backbeat/plan.ts`
- Test: `test/backbeat-plan.test.ts`

**Interfaces:**
- Consumes: `Clock`, `barLength`, `barStart`, `nextBar`, `LOOP_BARS` (Task 1); `Stage`, `audible` (Task 2).
- Produces:
  - `type Segment = { slot: number; sound: string; at: number; offset: number; length: number; bar: number }` — play `sound`'s buffer from `offset` for `length` seconds starting at `at`.
  - `AHEAD = 0.12` (seconds booked ahead)
  - `plan(c: Clock, s: Stage, booked: number, now: number): { segments: Segment[]; booked: number }` — `booked` is the last bar already booked (start with `-Infinity`). Returns segments for every bar `b` with `booked < b`, `barStart(c, b) >= now`, `barStart(c, b) < now + AHEAD`, for each audible slot when `s.playing`; `offset = (b mod LOOP_BARS) * barLength` (use a non-negative modulo); and the new `booked`. Bars whose start is already before `now` are skipped, never booked late.

- [ ] **Step 1: Write the failing tests**

```ts
const c = { start: 0, bpm: 120 }; // 2 s bars
const one = () => { const s = newStage(); apply(s, { t: 'put', slot: 0, sound: 'b1' }); return s; };
test('books the next bar once, inside the window', () => {
  const s = one();
  const a = plan(c, s, -Infinity, 1.9);
  expect(a.segments).toEqual([{ slot: 0, sound: 'b1', at: 2, offset: 2, length: 2, bar: 1 }]);
  expect(plan(c, s, a.booked, 1.95).segments).toEqual([]); // no double booking
});
test('a late wake skips past bars', () => {
  const r = plan(c, one(), 0, 9.5); // woke 3 bars late
  expect(r.segments).toEqual([]);
  expect(plan(c, one(), r.booked, 9.95).segments.map((x) => x.bar)).toEqual([5]);
});
test('a change mid-bar shows only from the next bar', () => {
  const s = one();
  const r = plan(c, s, -Infinity, 1.95);
  apply(s, { t: 'put', slot: 0, sound: null });
  expect(plan(c, s, r.booked, 3.95).segments).toEqual([]);
});
test('stopped stage books nothing', () => {
  const s = one();
  apply(s, { t: 'playing', on: false });
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
});
test('10 simulated minutes with a jittery timer: every bar once, in order', () => {
  const s = one();
  let booked = -Infinity, bars: number[] = [];
  for (let t = 0; t < 600; t += 0.02 + Math.random() * 0.03) {
    const r = plan(c, s, booked, t);
    booked = r.booked;
    bars.push(...r.segments.map((x) => x.bar));
  }
  expect(bars).toEqual([...Array(300).keys()]);
});
```

- [ ] **Step 2:** Run `npx vitest run test/backbeat-plan.test.ts` — FAIL.
- [ ] **Step 3:** Implement `plan.ts`.
- [ ] **Step 4:** Run the test — PASS.
- [ ] **Step 5:** Commit `feat(backbeat): look-ahead booking plan`.

---

### Task 4: The room and registering the game

**Files:**
- Create: `src/games/backbeat/room.ts`
- Modify: `src/shared/room.ts` (`GAMES = ['burrow', 'fuse', 'backbeat']`), `src/shared/protocol.ts` (`PROTOCOL = 3`), `src/server/main.ts` (`backbeat: new BackbeatRoom()` in the hub), `src/client/link.ts`, `test/hub.test.ts` (lobby/people now include `backbeat: []`)
- Test: `test/backbeat-room.test.ts`

**Interfaces:**
- Consumes: `Stage`, `newStage`, `apply` (Task 2); `Room`, `Send` (`src/shared/room.ts`).
- Produces:
  - Server → page message: `{ t: 'stage'; stage: Stage }`, sent on join and after every accepted input.
  - `class BackbeatRoom implements Room` — one private stage per name. `leave(name, true)` keeps the stage (a reconnect gets it back); `leave(name, false)` drops it. `input` returns `apply(...)`'s result and sends nothing when false. `step()` does nothing.
  - `soloLink(seed: number, game: GameId = 'burrow'): Link` — builds the hub with only that game (`burrow` as today, `backbeat: new BackbeatRoom()`).

- [ ] **Step 1: Write the failing tests**

```ts
test('each player has an own stage, kept over a lost connection', () => {
  const room = new BackbeatRoom();
  const got: Record<string, any[]> = { A: [], B: [] };
  room.join('A', (m) => got.A.push(m));
  room.join('B', (m) => got.B.push(m));
  expect(room.input('A', { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
  expect(got.A.at(-1).stage.slots[0].sound).toBe('b1');
  expect(got.B.at(-1).stage.slots[0].sound).toBeNull();
  room.leave('A', true);
  room.join('A', (m) => got.A.push(m));
  expect(got.A.at(-1).stage.slots[0].sound).toBe('b1');
  room.leave('A', false);
  room.join('A', (m) => got.A.push(m));
  expect(got.A.at(-1).stage.slots[0].sound).toBeNull();
});
test('a bad input is refused and answered with nothing', () => {
  const room = new BackbeatRoom();
  const got: any[] = [];
  room.join('A', (m) => got.push(m));
  expect(room.input('A', { t: 'put', slot: 99, sound: 'b1' })).toBe(false);
  expect(got).toHaveLength(1);
});
```

Update `test/hub.test.ts` expectations to `{ burrow: [], fuse: [], backbeat: [] }` (and the `Steve` variants).

- [ ] **Step 2:** Run `npx vitest run test/backbeat-room.test.ts test/hub.test.ts` — FAIL.
- [ ] **Step 3:** Implement the room and the four modifications.
- [ ] **Step 4:** Run `npm run check && npm test` — PASS.
- [ ] **Step 5:** Commit `feat(backbeat): room, game id and protocol 3`.

---

### Task 5: Sounds, audio and the page

**Files:**
- Create: `src/games/backbeat/synth.ts`, `src/games/backbeat/audio.ts`, `src/games/backbeat/view.ts`
- Modify: `src/client/lobby.ts` (card), `src/client/main.ts` (`?game=`), `src/client/style.css` (`.backbeat` rules), `index.html` (second link "Try Backbeat alone"), `README.md` (a Backbeat section: what it is, keys, `?solo&game=backbeat`)
- Test: `test/e2e/backbeat.spec.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `renderAll(bpm: number, sampleRate?: number): Promise<Map<string, AudioBuffer>>` in `synth.ts` — one `OfflineAudioContext` per sound, `LOOP_BARS * barLength(bpm)` seconds long. Recipes are the builder's: a 16-step-per-bar pattern per sound and one voice per role (beats: noise/sine kick, snare, hats; bass: saw/square through a low-pass; chords: detuned saws or plucks; voices: formant-filtered pulses for "oo/ah/hey"). All in the same key (A minor) so any mix sounds good. Keep each loop's level so 8 together do not clip (master gain 0.7 + a `DynamicsCompressorNode`).
  - `class Player` in `audio.ts`: `constructor(ctx: AudioContext, buffers: Map<string, AudioBuffer>)`, `run(getStage: () => Stage, clock: Clock): void` (a 25 ms `setInterval` calling `plan` and starting `AudioBufferSourceNode`s at `seg.at` with `start(at, offset, length)`), `stop(): void`, `booked(): Segment[]` (last 64 segments, for the debug hook). The clock's `start` is `ctx.currentTime` rounded up to the next 0.1 s when the page starts playing; a tempo change re-renders the buffers, then restarts the clock at the next bar.
  - `openBackbeat: OpenView` in `view.ts`:
    - Page: a stage with 8 characters (original simple shapes: rounded body, eyes, a hat or shape per role, colour per role; empty = grey outline; playing = bobs on the beat and glows), a bar light (`bar 1 of 2 ●○○○`), the tray in 4 role groups, Mute / Solo / Play-Stop buttons, tempo number input (70–140), a "Save code" text field with Load button (no clipboard API).
    - Drag a tray sound onto a character (pointer events, so touch works too), or select a character and click a sound. Drag a character's sound off the stage to empty it.
    - Keys as in Global Constraints. Inputs from the page go through `send` as `StageMsg`; the view draws only from the last `{ t: 'stage' }` received.
    - Before the first click/key: an overlay "Click or press a key to start"; `AudioContext` is created/resumed on that gesture, then `renderAll` runs (show "Making sounds..." while it renders).
    - A refused load code shows "That code doesn't work." and changes nothing (check with `decode` before sending).
    - `?debug` exposes `window.backbeat = { stage(), booked(), time() }` (`time` = `ctx.currentTime`).
    - `stop()` stops the `Player`, closes the `AudioContext` and removes listeners (use an `AbortController` like `openFuse`).
  - Lobby card: `backbeat: { title: 'Backbeat', text: 'Drop sounds on the band and jam. Your own stage for now.', open: openBackbeat }`.
  - `main.ts`: `?solo` with `game=backbeat` uses `soloLink(seed, 'backbeat')` and `wanted = 'backbeat'`; without `game` it stays Burrow.

- [ ] **Step 1: Write the failing e2e test**

```ts
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?solo=1&game=backbeat&debug');
});
test.afterEach(() => expect(errors).toEqual([]));

test('drop a sound and it is booked on a bar', async ({ page }) => {
  await page.mouse.click(640, 360); // the start overlay
  await page.waitForFunction(() => (window as any).backbeat?.time() > 0);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b1"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].sound)).toBe('b1');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.booked().length), { timeout: 8000 }).toBeGreaterThan(0);
  const seg = await page.evaluate(() => (window as any).backbeat.booked()[0]);
  expect(seg.sound).toBe('b1');
});
test('Q toggles character 1 and M mutes it', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.keyboard.press('1');
  await page.locator('[data-sound="l2"]').click();
  await page.keyboard.press('q');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].on)).toBe(false);
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].mute)).toBe(true);
});
test('a broken save code is refused', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.getByLabel('Save code').fill('nonsense');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByText("That code doesn't work.")).toBeVisible();
});
```

Tray buttons carry `data-sound`; the save field is labelled "Save code".

- [ ] **Step 2:** Run `npx playwright test test/e2e/backbeat.spec.ts` — FAIL.
- [ ] **Step 3:** Implement `synth.ts`, `audio.ts`, `view.ts` and the client modifications.
- [ ] **Step 4:** Run `npm run check && npm test && npm run e2e` — all PASS (Burrow and Fuse e2e unchanged).
- [ ] **Step 5:** Listen: `npm run dev`, open `/?solo&game=backbeat`, fill all 8 characters, toggle and mute for 2 minutes. No clicks at bar joins, no clipping, stays in time. Fix what you hear.
- [ ] **Step 6:** Commit `feat(backbeat): sounds, player and the page`.

---

### Task 6: Pull request

- [ ] **Step 1:** Run `npm run check && npm test && npm run e2e && npm run load` — all PASS.
- [ ] **Step 2:** Ask the owner before pushing; then push `feat/backbeat-solo` and open a PR to `main` that names the design and this plan and notes `PROTOCOL` 3 (old pages get "Reload the page"). Deploying is a separate Homelab image bump, after the owner tries it.

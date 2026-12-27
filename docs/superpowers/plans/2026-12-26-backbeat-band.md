# Backbeat PR 2: Band Stage, Hit and Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Characters stand where you drag them on the stage (left/right = pan, back/front = softer with more room / louder and drier), and each character plays in Loop, Hit or Gate mode.

**Architecture:** Mode and position are stage state (messages through the room, saved in the code). Presses of Hit and Gate characters stay in the page for now: the `Player` turns them into booked sounds with pure helpers in `plan.ts`. The online PR will route presses through the server with a beat stamp, so they are deliberately not stage state here.

**Tech Stack:** TypeScript, Web Audio (`StereoPannerNode`, `ConvolverNode`), Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-backbeat-design.md` (build step 2). Builds on PR 1 (`src/games/backbeat/`).

## Global Constraints

- Three modes per character: **Loop** (plays by itself), **Hit** (each press plays the sound's short hit on the next beat; holding repeats it every beat), **Gate** (the full loop plays only while the key is held).
- Gate starts take effect on the next bar; a Gate stops on the next beat after the key is let go; Hits land on the next beat. Loop changes on the next bar, as before.
- Keys: `Q W E R T Y U I` play characters 1-8 (Hit or Gate: press/hold), or toggle Loop ones on/off; `Tab` cycles the selected character's mode (Loop → Hit → Gate → Loop). `1-8`, `M`, `S`, `Space` as before.
- Position: x, y are integers 0-100. x sets pan (0 = left, 100 = right); y = 0 is the back (volume 0.6, room send 0.5), y = 100 the front (volume 1.0, room send 0.1), linear between.
- Each sound has a hit; pitched hits follow the chord at that beat (Am F C G, half a bar each).
- `PROTOCOL` 3 → 4. Save codes: new tag `bb2`; `bb1` codes still load (Loop mode, default positions).
- Same arcade rules as PR 1 (no DOM/audio in shared rules, original sounds, tests first, `npm run check && npm test && npm run e2e`).

## Review Focus

1. A key held down sends repeated `keydown` events: only the first counts as a press (`e.repeat` ignored), so a held Hit repeats once per beat, not per key repeat.
2. Releasing a Gate key, or the window losing focus while held (alt-tab), stops the gate on the next beat; a key never stays "stuck" down.
3. Changing a held character's mode or emptying it while held: its presses are dropped, nothing keeps playing.
4. A tap shorter than the time to the next beat still plays exactly one hit.
5. A character dragged to the stage edge or beyond is clamped to 0-100, never NaN or outside the stage.

---

## File map

- Modify `src/games/backbeat/beat.ts` — `beatLength`, `beatStart`, `nextBeat`, `chordAtBeat`.
- Modify `src/games/backbeat/stage.ts` — `mode`, `x`, `y` on `Slot`; `mode` and `move` messages; `playable`; `bb2` codes.
- Create `src/games/backbeat/place.ts` — `placeSound(x, y)`.
- Modify `src/games/backbeat/plan.ts` — Gate in `plan`; `planHits`; `gateStop`.
- Modify `src/games/backbeat/synth.ts` — `renderHits`.
- Modify `src/games/backbeat/audio.ts` — per-slot pan/volume/room chain, presses, hits, gate stop.
- Modify `src/games/backbeat/view.ts`, `src/client/style.css`, `README.md`.
- Modify `src/shared/protocol.ts` — `PROTOCOL = 4`.
- Tests: `test/backbeat-beat.test.ts`, `test/backbeat-stage.test.ts`, `test/backbeat-place.test.ts`, `test/backbeat-plan.test.ts`, `test/e2e/backbeat.spec.ts`.

---

### Task 1: Beats, modes, positions and the new save code

**Files:**
- Modify: `src/games/backbeat/beat.ts`, `src/games/backbeat/stage.ts`, `src/shared/protocol.ts`
- Create: `src/games/backbeat/place.ts`
- Test: `test/backbeat-beat.test.ts`, `test/backbeat-stage.test.ts`, `test/backbeat-place.test.ts`

**Interfaces:**
- Produces (`beat.ts`):
  - `beatLength(bpm: number): number`
  - `beatStart(c: Clock, beat: number): number`
  - `nextBeat(c: Clock, t: number): number` — first beat index whose start is `>= t` (same epsilon and `-0` care as `nextBar`)
  - `chordAtBeat(beat: number): number` — 0..3, `Math.floor(mod(beat, 8) / 2)` (a loop is 8 beats; a chord lasts 2)
- Produces (`stage.ts`):
  - `type Mode = 'loop' | 'hit' | 'gate'`, `MODES: readonly Mode[]` in that order
  - `Slot` gains `mode: Mode; x: number; y: number`. `newStage()` slots: mode `loop`, positions from `HOME = [[15,30],[38,30],[62,30],[85,30],[15,80],[38,80],[62,80],[85,80]]`
  - `StageMsg` gains `{ t: 'mode'; slot: number; mode: Mode }` and `{ t: 'move'; slot: number; x: number; y: number }` (integers 0-100, else refused)
  - `playable(s, slot): boolean` — has a sound, on, not muted, solo rule (what `audible` checked before)
  - `audible(s, slot)` = `playable && mode === 'loop'` (meaning unchanged for `plan`: "loops by itself")
  - `put` keeps the target slot's mode and position
  - `encode` writes `bb2`; slot token = old token + mode letter (`h`/`g`, none for loop) + `@x.y`, e.g. `b1mh@15.30`. `decode` reads `bb2` and `bb1` (bb1: loop, HOME positions); max length stays 200 — check a full bb2 code fits.
- Produces (`place.ts`): `placeSound(x: number, y: number): { pan: number; volume: number; room: number }`
- `PROTOCOL = 4`.

- [ ] **Step 1: Write the failing tests**

```ts
// backbeat-beat.test.ts
test('beats and chords', () => {
  const c = { start: 0, bpm: 120 }; // 0.5 s beats
  expect(beatLength(120)).toBeCloseTo(0.5);
  expect(nextBeat(c, 1)).toBe(2);
  expect(nextBeat(c, 1.01)).toBe(3);
  expect(Object.is(nextBeat(c, -0.0000001), 0)).toBe(true);
  expect(beatStart(c, 3)).toBeCloseTo(1.5);
  expect([0, 1, 2, 3, 6, 7, 8, -1].map(chordAtBeat)).toEqual([0, 0, 1, 1, 3, 3, 0, 3]);
});

// backbeat-place.test.ts
test('back left, front right, middle', () => {
  expect(placeSound(0, 0)).toEqual({ pan: -1, volume: 0.6, room: 0.5 });
  expect(placeSound(100, 100)).toEqual({ pan: 1, volume: 1, room: 0.1 });
  const m = placeSound(50, 50);
  expect(m.pan).toBeCloseTo(0);
  expect(m.volume).toBeCloseTo(0.8);
  expect(m.room).toBeCloseTo(0.3);
});

// backbeat-stage.test.ts (additions)
test('mode and move', () => {
  const s = newStage();
  expect(apply(s, { t: 'mode', slot: 1, mode: 'gate' })).toBe(true);
  expect(apply(s, { t: 'move', slot: 1, x: 0, y: 100 })).toBe(true);
  expect(s.slots[1]).toMatchObject({ mode: 'gate', x: 0, y: 100 });
  apply(s, { t: 'put', slot: 1, sound: 'v1' });
  expect(s.slots[1]).toMatchObject({ mode: 'gate', x: 0, y: 100, sound: 'v1' });
});
test.each([
  { t: 'mode', slot: 0, mode: 'drone' },
  { t: 'move', slot: 0, x: 101, y: 0 },
  { t: 'move', slot: 0, x: 5, y: -1 },
  { t: 'move', slot: 0, x: 5.5, y: 1 },
])('refuses %j', (m) => {
  const s = newStage();
  expect(apply(s, m)).toBe(false);
  expect(s).toEqual(newStage());
});
test('only loop characters are audible by themselves', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  apply(s, { t: 'mode', slot: 0, mode: 'hit' });
  expect([playable(s, 0), audible(s, 0)]).toEqual([true, false]);
});
test('bb2 round-trips a full stage; bb1 codes still load', () => {
  const s = newStage();
  ['b1', 'b2', 'l1', 'c1', 'v1', 'v2', 'c5', 'l5'].forEach((id, i) => {
    apply(s, { t: 'put', slot: i, sound: id });
    apply(s, { t: 'mode', slot: i, mode: 'gate' });
    apply(s, { t: 'move', slot: i, x: 100, y: 100 });
    apply(s, { t: 'mute', slot: i });
    apply(s, { t: 'solo', slot: i });
    apply(s, { t: 'toggle', slot: i });
  });
  expect(decode(encode(s))).toEqual(s);
  const old = decode('bb1-120-p-v3-_-_-_-_-_-_-_')!;
  expect(old.slots[0]).toMatchObject({ sound: 'v3', mode: 'loop', x: 15, y: 30 });
});
```

Existing stage tests that compare whole slots keep passing because `newStage()` supplies the new fields.

- [ ] **Step 2:** Run `npx vitest run test/backbeat-beat.test.ts test/backbeat-stage.test.ts test/backbeat-place.test.ts` — FAIL.
- [ ] **Step 3:** Implement. Update `test/backbeat-stage.test.ts`'s old "refuses" table only if a case changes meaning (none should).
- [ ] **Step 4:** Run `npm run check && npm test` — PASS.
- [ ] **Step 5:** Commit `feat(backbeat): modes, positions and bb2 save codes`.

---

### Task 2: Gate and Hit booking

**Files:**
- Modify: `src/games/backbeat/plan.ts`
- Test: `test/backbeat-plan.test.ts`

**Interfaces:**
- Consumes: `beatStart`, `nextBeat`, `chordAtBeat` (Task 1); `playable`, `audible` (Task 1).
- Produces:
  - `plan(c, s, booked, now, held: ReadonlySet<number> = new Set())` — a Gate slot books its loop segment for a bar when it is `playable` and in `held` at booking time. Loop slots as before. Hit slots never.
  - `type Presses = { held: Set<number>; tapped: Set<number>; last: Map<number, number> }` — `tapped`: pressed since its last hit was booked; `last`: beat index of the last booked hit per slot. `newPresses(): Presses`.
  - `type Hit = { slot: number; sound: string; chord: number; at: number; beat: number }`
  - `planHits(c: Clock, s: Stage, p: Presses, now: number): Hit[]` — mutates `p`. For each `playable` Hit slot that is tapped or held: book beat `b = nextBeat(c, now)` if `b > last` (a tap books its next beat at once, even when it is far ahead), then clear `tapped`; while held, also book every later beat starting before `now + AHEAD` and after `last`. Slots not in Hit mode or not playable are removed from `held`/`tapped`.
  - `gateStop(c: Clock, t: number): number` — `beatStart(c, nextBeat(c, t))`.

- [ ] **Step 1: Write the failing tests**

```ts
const c = { start: 0, bpm: 120 }; // 2 s bars, 0.5 s beats
const withMode = (mode: 'hit' | 'gate') => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'c2' });
  apply(s, { t: 'mode', slot: 0, mode });
  return s;
};
test('a gate plays its bar only while held', () => {
  const s = withMode('gate');
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
  expect(plan(c, s, -Infinity, 1.95, new Set([0])).segments.map((x) => x.bar)).toEqual([1]);
});
test('a gate stops on the next beat', () => expect(gateStop(c, 1.2)).toBeCloseTo(1.5));
test('a short tap plays one hit on the next beat, with that beat's chord', () => {
  const s = withMode('hit');
  const p = newPresses();
  p.tapped.add(0);
  expect(planHits(c, s, p, 1.1)).toEqual([{ slot: 0, sound: 'c2', chord: 1, at: 1.5, beat: 3 }]);
  expect(planHits(c, s, p, 1.2)).toEqual([]);
});
test('holding repeats once per beat', () => {
  const s = withMode('hit');
  const p = newPresses();
  p.held.add(0);
  p.tapped.add(0);
  const beats: number[] = [];
  for (let t = 1.1; t < 3.0; t += 0.025) beats.push(...planHits(c, s, p, t).map((h) => h.beat));
  expect(beats).toEqual([3, 4, 5, 6]);
});
test('a loop or muted slot books no hits and drops its presses', () => {
  const s = withMode('hit');
  apply(s, { t: 'mute', slot: 0 });
  const p = newPresses();
  p.held.add(0);
  expect(planHits(c, s, p, 1)).toEqual([]);
  expect(p.held.size).toBe(0);
});
```

- [ ] **Step 2:** Run `npx vitest run test/backbeat-plan.test.ts` — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run test/backbeat-plan.test.ts` — PASS (old plan tests included).
- [ ] **Step 5:** Commit `feat(backbeat): gate and hit booking`.

---

### Task 3: Hit sounds, the stage mix and the page

**Files:**
- Modify: `src/games/backbeat/synth.ts`, `src/games/backbeat/audio.ts`, `src/games/backbeat/view.ts`, `src/client/style.css`, `README.md`
- Test: `test/e2e/backbeat.spec.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `renderHits(sampleRate?: number): Promise<Map<string, AudioBuffer>>` — key `${soundId}:${chord}` for chords 0..3 (beats sounds may render one buffer and store it under all 4 keys). About 0.6 s each (voices up to 0.8 s). Each hit is the sound's character in one note: its drum, a bass note on the chord root, a stab of the chord, a sung syllable on a chord tone. Reuse the recipe helpers (`tone`, `hiss`, `kick`, `sing`).
  - `Player`:
    - per slot: `source → GainNode(volume) → StereoPannerNode(pan) → master`, plus `→ GainNode(room) → shared ConvolverNode → master`. The convolver's impulse is 1.8 s of decaying noise made in code. `placeSound` values applied with `setTargetAtTime(v, now, 0.05)` whenever the stage's x/y change.
    - `press(slot: number, down: boolean): void` — down: add to `held` and `tapped`; up: remove from `held`, and if the slot is in Gate mode, stop its playing/booked sources at `gateStop(clock, now)`.
    - each tick: `plan(..., held)` for loops and gates (keep each slot's gate sources so they can be stopped), `planHits` for hits (play `hits.get(sound + ':' + chord)` at `at`).
    - `booked()` returns loop/gate segments and hits, each with `kind: 'loop' | 'hit'` (gate segments are `'loop'` with their slot); also `stops(): { slot: number; at: number }[]` (last 16 gate stops) for the debug hook.
  - View:
    - Characters are absolutely placed on the stage by `x`/`y` (percent of the stage box); a small badge shows `H` or `G` for Hit/Gate.
    - Dragging a character moves it (`move` on release, clamped 0-100); dropping it outside the stage empties it, as before. Dragging a tray sound onto a character still places it.
    - Mode buttons `Loop` `Hit` `Gate` (the selected one marked) and `Tab` cycle the selected character.
    - `Q-I` on a Hit/Gate character: `keydown` (not `e.repeat`) → `press(slot, true)`, `keyup` → `press(slot, false)`. On a Loop character: toggle, as before.
    - Pointer on a Hit/Gate character: `pointerdown` presses (and selects), `pointerup`/`pointercancel` releases; moving more than 8 px turns it into a drag and releases.
    - `blur` on the window and a mode change or emptying of a held character release everything held.
    - Debug hook adds `stops()`.
  - README: the three modes, Tab, and dragging to place.

- [ ] **Step 1: Write the failing e2e tests**

```ts
async function ready(page: Page) {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
}
const booked = (page: Page) => page.evaluate(() => structuredClone((window as any).backbeat.booked()));

test('Tab makes a hit character; Q plays one hit on a beat', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b4"]').click();
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[0].mode).toBe('hit');
  await page.keyboard.press('q');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.kind === 'hit').length).toBe(1);
});

test('a gate plays while held and stops after release', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('2');
  await page.locator('[data-sound="c1"]').click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[1].mode).toBe('gate');
  await page.keyboard.down('w');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.slot === 1).length, { timeout: 8000 }).toBeGreaterThan(0);
  await page.keyboard.up('w');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stops().length)).toBe(1);
});

test('drag a character to a new place on the stage', async ({ page }) => {
  await ready(page);
  const ch = (await page.locator('[data-slot="0"]').boundingBox())!;
  const st = (await page.locator('.bb-stage').boundingBox())!;
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2);
  await page.mouse.down();
  await page.mouse.move(st.x + st.width * 0.9, st.y + st.height * 0.9, { steps: 6 });
  await page.mouse.up();
  const s = await stage(page);
  expect(s.slots[0].x).toBeGreaterThan(70);
  expect(s.slots[0].y).toBeGreaterThan(70);
});
```

The existing "a save code loads" test keeps its `bb1` code, which now also proves old codes load.

- [ ] **Step 2:** Run `npx playwright test test/e2e/backbeat.spec.ts` — the 3 new tests FAIL.
- [ ] **Step 3:** Implement synth, player, view, CSS, README.
- [ ] **Step 4:** Run `npm run check && npm test && npm run e2e` — all PASS.
- [ ] **Step 5:** Measure hit peaks like PR 1 (each 0.15-0.7) and take a screenshot of a placed band; fix what is off.
- [ ] **Step 6:** Commit `feat(backbeat): band stage, hit and gate`.

---

### Task 4: Pull request

- [ ] **Step 1:** `npm run check && npm test && npm run e2e && npm run load` — PASS.
- [ ] **Step 2:** Push `feat/backbeat-band`, open a PR to `main` naming this plan, `PROTOCOL` 4 and `bb2` codes.

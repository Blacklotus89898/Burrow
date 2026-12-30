# Backbeat Secret Combos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 12 secret combos (3 per style) that play a 4-bar bonus for the whole band on a loop line, and one arcade album of first finds kept on the server.

**Architecture:**
- A pure `combos.ts` says which combos a stage is playing.
- A pure `ComboWatch` in `combo-watch.ts` turns stage changes and loop lines into booked bonuses and finds.
- The room owns one watch for the band and one per builder in a round, and sends `bonus` in its messages.
- Pages render each style's bonus tunes like loops and play them on an extra chain.
- PR 2 adds the album: a server file, `album`/`found` messages, and the page panel.

**Tech Stack:** TypeScript, Web Audio (OfflineAudioContext renders), Node WebSocket server, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-backbeat-combos-design.md`

## Global Constraints
- **Original only.** "Original art and names only"; nothing of Incredibox.
- **Protocol.** "A changed message format needs `PROTOCOL` + 1": 8 → 9 in Task 3. PR 2 adds messages again: 9 → 10 in Task 5.
- **Tests and checks.** "Write the test first. Before a pull request: `npm run check && npm test && npm run e2e`", plus `npm run load`.
- **Logs.** "Never log the join password".
- **Combo ids.** `dusk-1`…`chip-3` are stored in the album: never rename one.
- **Bonus loudness.** Peaks 0.05-1, and 0.5-2× the loudest Dusk verse Voices peak.
- **Album file.** `backbeat-album.json` in `BURROW_DATA`, `{ v: 1, found: [{ id, by, at }] }`, written with `writeSafely`. A missing file is an empty album; a broken file is renamed aside, never overwritten; unknown ids are kept but not shown.
- **The bonus itself.** 4 bars (2 loops of `LOOP_BARS` = 2), starting on a loop line of the playing clock. One at a time.

## Review Focus
1. A combo whose characters are put while the band is stopped, then Space: it counts from the start, and the credit goes to whoever started the band.
2. A tempo change one bar before a booked bonus: the bonus is cancelled, and nothing plays off a bar line.
3. The same sound moved from one character to another (`put` removes it from the first): the combo does not stop counting, and no new bonus is booked.
4. A page that joins in the middle of a playing bonus hears the rest of it, on the same bars as the others.
5. Two builders in a round who both complete `funk-2`: one finder, by the earlier loop line, then by play order.

Each line has a test in the task that owns it (Tasks 3, 3, 1, 4, 5).

---

## PR 1: combos and the bonus

### Task 1: Which combos a stage plays

**Files:**
- Create: `src/games/backbeat/combos.ts`
- Modify: `src/games/backbeat/styles/index.ts` (add `combos` to `Style`), `styles/dusk.ts`, `lofi.ts`, `funk.ts`, `chip.ts`
- Test: `test/backbeat-combos.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // styles/index.ts
  export type ComboDef = { id: string; name: string; hint: string; sounds: SoundId[]; bonus: { verse: (k: Kit) => void; chorus: (k: Kit) => void } };
  // Style gains: combos: ComboDef[]   (exactly 3)
  // combos.ts
  export type ComboId = string;
  export const COMBOS: (ComboDef & { style: StyleId })[];          // all 12, style order then list order
  export function comboById(id: string): (ComboDef & { style: StyleId }) | undefined;
  /** Ids of the combos the stage plays now, in list order. band: online shared band (Solo ignored). */
  export function playing(s: Stage, band: boolean): ComboId[];
  ```

- [ ] **Step 1: Write the failing tests.**
  - `there are 12 combos, 3 per style, ids dusk-1..chip-3`.
  - `every combo has 3 or 4 sounds of at least 2 roles, an original name and a hint`. Names are unique across all 12.
  - `no two combos in a style share the same set`.
  - `a combo plays when all its sounds are on, unmuted Loop characters while the band plays`. Build a stage with `apply(put…)`, then check each case:
    - in the stage's style and playing → in the list;
    - one sound muted → not in the list;
    - one sound in Hit mode → not in the list;
    - `playing` false → not in the list;
    - another style → not in the list;
    - extra sounds, and the places on the stage → no effect.
  - `Solo counts in a private stage but not in the shared band`. Solo another character: `playing(s, false)` drops the combo, `playing(s, true)` keeps it.
  - `moving a sound to another character keeps the combo playing` (Review Focus 3): `put` the same sound on another slot; the combo is still in the list.

  Placeholder bonus bodies (`() => {}`) are fine until Task 2. The names, hints and sets are real content from here on.
- [ ] **Step 2:** Run `npx vitest run test/backbeat-combos.test.ts`. Expected: FAIL (no module).
- [ ] **Step 3: Write each style's `combos`, and `combos.ts`.** For `band`, use the `on && !mute && mode === 'loop'` rule (ignoring solo); otherwise use `audible()`.
  - **Content rules:** sets that sound good together, at least 2 roles each, not taken from any other game.
  - **Hints:** they name roles and the style's own sound names, e.g. "Two Voices and the deepest bass".
- [ ] **Step 4:** Run `npx vitest run test/backbeat-combos.test.ts test/backbeat-styles.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): 12 secret combos and which ones a stage plays`.

### Task 2: Bonus tunes

**Files:**
- Modify: the 4 style files (bonus bodies), `src/games/backbeat/synth.ts`
- Test: `test/e2e/backbeat.spec.ts`

**Interfaces:**
- Consumes: `ComboDef.bonus`, `kit(ctx, sampleRate, step, style, part)`.
- Produces:
  - `renderBonus(style: StyleId, bpm: number, sampleRate = 44100, part: Part = 'verse'): Promise<Map<ComboId, AudioBuffer>>` in `synth.ts`. Each buffer is one loop (`LOOP_BARS` bars) long; the player plays it twice.
  - The debug hook `bonusPeaks(style, part)` in `view.ts`, the same shape as `peaks`.

- [ ] **Step 1: Write the failing e2e test** `every combo has a bonus tune in both parts, near the Dusk Voices loudness`.
  - For each style and part, `bonusPeaks` has 3 keys, the style's combo ids.
  - Each peak is in 0.05-1, and 0.5-2× the loudest Dusk verse `v*` peak.
- [ ] **Step 2:** Run `npx playwright test test/e2e/backbeat.spec.ts -g "bonus tune"`. Expected: FAIL.
- [ ] **Step 3: Write the 24 bonus recipes** (12 combos × verse/chorus) with the kit helpers, and `renderBonus`.
  - The chorus recipe follows the chorus chords; the verse recipe follows the verse chords.
  - A tune should sound like a melody on top of its combo, not another loop.
- [ ] **Step 4:** Run it again. Expected: PASS. Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): a bonus tune for every combo`.

### Task 3: The room books the bonus

**Files:**
- Create: `src/games/backbeat/combo-watch.ts`
- Modify: `room.ts`, `online.ts` (`Online.bonus`), `src/shared/protocol.ts` (`PROTOCOL = 9`)
- Test: `test/backbeat-combo-watch.test.ts`, `test/backbeat-room.test.ts`

**Interfaces:**
- Consumes: `playing()`, `LOOP_BARS`, `barLength`, `barAt`, `barStart`, `clockAt`.
- Produces:
  ```ts
  // combo-watch.ts
  export type Bonus = { id: ComboId; at: number };              // room seconds, a loop line
  export type Completer = { by: string; load: boolean };
  export class ComboWatch {
    constructor(band: boolean);
    /** After every change to the stage (or the band starting): who made it, and whether it was a load. */
    changed(s: Stage, now: number, by: Completer): void;
    /** Called every room step with the playing clock. At each loop line L it books, for the first ready combo, a bonus at L + loop length. Returns the newly booked bonus, or null. */
    step(s: Stage, clock: Clock, now: number): Bonus | null;
    /** The booked bonus (waiting or playing), or null once its 4 bars are over. */
    bonus(now: number): Bonus | null;
    /** A tempo/style change, the band stopping, a round starting. A waiting bonus is dropped; a playing one ends at `until`. */
    cancel(now: number, until: number): void;
    /** Who completed a booked bonus's combo (for Task 5). */
    completer(id: ComboId): Completer | undefined;
  }
  // Online gains: bonus: Bonus | null; every stage message carries it (like drop).
  // RoundMsg gains: bonus?: Bonus | null  (a builder's own, during Build)
  ```
  The ready rule is the spec's:
  - A combo is **ready** when it has counted without a break since a time ≤ L − loop length, and it is not spent.
  - Booking it **spends** it.
  - It is **unspent** again at the first step where it no longer counts.
  - Among ready combos, one never booked before (this watch's memory) goes first, then list order.
  - Loop lines are counted from the playing clock's start (`barAt(c, t) % LOOP_BARS === 0`), so after a Switch they count from the new clock.
  - A booked bonus plays even if the combo breaks.
  - `cancel(now, until)` with a playing bonus keeps it, cut to end at `until` (Task 4 stops the sound there).

- [ ] **Step 1: Write the failing watch tests** (fake clock: start 100, 100 bpm, bar 2.4 s, loop 4.8 s).
  - `a combo that played a whole loop is booked on the loop line after the next`:
    - it completes at 100.5;
    - `step` at 104.8 books nothing (the loop from 100 wasn't whole);
    - `step` at 109.6 books `{id, at: 114.4}`.
  - `a booked combo is not booked again while it stays`. No new bonus at 114.4, 119.2 or 124.0.
  - `a combo that breaks and comes back is booked again`. Mute it at 115, unmute it at 116; it is booked at the loop line 2 whole loops later.
  - `one bonus at a time; a never-booked combo goes first`.
  - `a booked bonus plays even if the combo breaks`.
  - `bonus(now) is null after 4 bars`.
  - `cancel drops a waiting bonus and cuts a playing one`.
  - `moving a sound between characters does not reset the combo` (Review Focus 3).
- [ ] **Step 2: Write the failing room tests** in a `describe('combos')` block, using `setup()`. Put the combo's sounds with player A; `time.now` advances with `room.step()` in between.
  - `the room books a combo's bonus for everyone on a loop line`. Both A and B get `bonus: {id:'dusk-1', at: <loop line>}`.
  - `a joiner during a bonus gets it`.
  - `a combo put while the band is stopped counts from Space, credited to whoever started it` (Review Focus 1): `completer('dusk-1')` is `{by: 'B', load: false}`.
  - `a tempo change before the bonus starts cancels it` (Review Focus 2). `bonus` becomes null, and no bonus is later booked off a loop line.
  - `a style change cuts a playing bonus at the new clock's start`.
  - `Surprise or a code that completes a combo is marked as a load`: `completer(...)?.load === true`.
  - `during Build a builder's own combo is booked in their round message only`. The band's stage message has `bonus: null`.
  - `starting a round cancels the band's waiting bonus`.
- [ ] **Step 3:** Run `npx vitest run test/backbeat-combo-watch.test.ts test/backbeat-room.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.**
  - `ComboWatch` is pure.
  - The room calls `watch.changed(stage, now, {by, load: msg.t === 'load'})` after each applied stage input, and `watch.step(...)` in `step()`. It sends `tellAll()` when a bonus is booked or ends.
  - `setClock`, a band stop, and a round start call `cancel(now, newClock.start)`.
  - Builders' watches are created at round start and dropped at its end. Their bonus goes to the builder only, via `roundMsg`.
  - While a round runs, the band's watch is not stepped; Listen, Vote and Results book nothing.
  - Set `PROTOCOL = 9`.
- [ ] **Step 5:** Run them again. Expected: PASS. Run `npx vitest run`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(backbeat): the room books a combo's bonus on a loop line`.

### Task 4: Pages play the bonus

**Files:**
- Modify: `src/games/backbeat/audio.ts`, `view.ts`, `src/client/style.css`
- Test: `test/e2e/backbeat.spec.ts`, `test/e2e/backbeat-together.spec.ts`

**Interfaces:**
- Consumes: `renderBonus`, stage message `bonus`, `RoundMsg.bonus`, `comboById`.
- Produces:
  - `Player.bonus(b: { id: ComboId; at: number; until: number } | null)`, with audio times. It books the tune twice from `at` on a bonus chain (centre pan, room 0.2, through the drop gain like a non-Beat character), and stops it at `until`.
  - `Player.bonuses(): { id, at, until, key }[]`, for tests. `key` is the clockKey of the part it plays.
  - Debug hook `bonuses()`.
  - The CSS class `bb-move` on the combo's characters from `at` to `until`.

  The bonus tunes are made with the clock's loops (own part first, then the other), and kept and evicted with them. A Switch mid-bonus re-books the rest of the bonus from the switch bar in the new part. A tune that isn't made yet is skipped; nothing waits on it.

- [ ] **Step 1: Write the failing e2e tests.**
  - **Solo:** `a combo plays its bonus and its characters move`.
    - Put `dusk-1`'s sounds.
    - Poll `bonuses()` until there is 1 entry, with `until - at` = 4 bars (9.6 s at 100 bpm, ±0.01).
    - Its characters get `.bb-move` during the bonus; another character does not.
  - **Together (far friend):** `a combo's bonus starts on the same bar for both`. The `at` values in room time are within 0.02 s.
  - **Together:** `a page that joins during a bonus plays the rest of it` (Review Focus 4). Same `at` within 0.02 s.
  - **Solo:** `a Switch during a bonus goes on in the chorus`. The latest entry's key ends in `#chorus`, and `until` is unchanged.
- [ ] **Step 2:** Run `npx playwright test -g "bonus"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The page maps `bonus.at` to audio time in `follow()`, as it does for `drop`.
  - `until` = `at` + 4 bars of the clock playing at `at`, or the next clock's start if that comes sooner.
  - The `bb-move` animation is a short bounce-and-spin, done with CSS keyframes on `--beat`.
- [ ] **Step 4:** Run them again. Expected: PASS.
- [ ] **Step 5: Run all checks.** `npm run check && npm test && npm run e2e && npm run load`. Expected: PASS.
- [ ] **Step 6:** Add the README paragraph **Secret combos** (what a combo is, the bonus, and that it is shared on the bar), and commit `feat(backbeat): pages play a combo's bonus`.
- [ ] **Step 7:** The owner listens to all 12 bonuses. Ask before push, PR, merge and the Homelab image bump.

## PR 2: the album

### Task 5: The room records finds

**Files:**
- Create: `src/games/backbeat/album.ts`
- Modify: `room.ts`, `src/shared/protocol.ts` (`PROTOCOL = 10`), `src/server/main.ts` (pass the store)
- Test: `test/backbeat-album.test.ts`, `test/backbeat-room.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // album.ts
  export type Found = { id: ComboId; by: string; at: number };   // epoch ms
  export interface AlbumStore { found(): Found[]; add(f: Found): void }   // add saves in the background
  export function memoryAlbum(found?: Found[]): AlbumStore;
  // BackbeatRoom constructor gains a 3rd parameter: album: AlbumStore = memoryAlbum(), and a 4th: wall = () => Date.now()
  // messages: {t:'album', found: Found[]} on join (known ids only); {t:'found', id, by, at, count} to everyone
  ```
  A find is recorded when its bonus is booked:
  - only if `completer.load` is false and the id isn't in the album yet;
  - `count` is the number of known ids found.

- [ ] **Step 1: Write the failing tests.**
  - `a band's first find is recorded and told to everyone`. `found` reaches A and B with `count: 1`; `album.found()` has it.
  - `a second find of the same combo is not recorded`.
  - `a combo completed by Surprise or a code plays its bonus but is not found`. Then break it and complete it by hand → found.
  - `a joiner gets the album`, and `unknown ids are kept in the store but not sent`.
  - `a find during Build is told only when the round ends` (no `found` before `endRound`).
  - `two builders who find the same combo: the earlier loop line wins, then play order` (Review Focus 5).
- [ ] **Step 2:** Run `npx vitest run test/backbeat-album.test.ts test/backbeat-room.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Build-phase finds wait in a list of `{id, by, line, order}` and are recorded in that order at the round's end, or when it is cancelled.
- [ ] **Step 4:** Run them again. Expected: PASS. Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): the room records first finds`.

### Task 6: The album file

**Files:**
- Create: `src/server/backbeat-album.ts`
- Modify: `src/server/main.ts`
- Test: `test/backbeat-album-file.test.ts`

**Interfaces:**
- Consumes: `AlbumStore`, `writeSafely`.
- Produces: `openAlbum(dir: string): Promise<AlbumStore & { failures: number }>`.
  - It reads `backbeat-album.json`; a missing file is an empty album.
  - Each `add` writes the whole file with `writeSafely`, one write at a time. A failed write counts in `failures` and is retried on the next add.
  - `main.ts` adds `failures` to `burrow_save_failures_total`.

- [ ] **Step 1: Write the failing tests** (temp dir).
  - `a missing file is an empty album`.
  - `an add is saved and read back`.
  - `a broken file is moved aside as backbeat-album.json.broken-<ms> and the album starts empty`.
  - `unknown ids and v stay in the file`.
- [ ] **Step 2:** Run `npx vitest run test/backbeat-album-file.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, and wire `openAlbum(dir)` into `main.ts` (`new BackbeatRoom(undefined, minute, album)`).
- [ ] **Step 4:** Run it again. Expected: PASS. Run `npx vitest run`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): the album is kept on disk`.

### Task 7: The album on the page

**Files:**
- Modify: `view.ts`, `audio.ts` (sting), `src/client/style.css`, `README.md`
- Test: `test/e2e/backbeat.spec.ts`, `test/e2e/backbeat-together.spec.ts`

**Interfaces:**
- Consumes: `album` and `found` messages, `COMBOS`, `soundName(style, id)`, `surprise`-style load (`act({t:'load', code})`).
- Produces:
  - The `.bb-album` button ("Album N/12"), and a `.bb-album-panel` with a tab per style.
  - Each row has `data-combo=<id>`. A found row has `.bb-combo-load`.
  - `Player.sting()`.

- [ ] **Step 1: Write the failing e2e tests.**
  - **Together:** `a first find shows a line and fills the album for everyone`.
    - Bob sees "Ana found <name>! (1 of 12)".
    - Both buttons read "Album 1/12".
    - The row shows the recipe's sound names, "Ana" and the date.
  - **Solo:** `not-found combos show their name and hint, never the recipe`.
  - **Together:** `Load puts a found combo on free characters, in its style`.
    - It loads; `bonuses()` gets an entry later.
    - That bonus is not a find. The count stays the same.
  - **Together:** `Load with too few free characters says so and changes nothing`. "Needs 3 free characters." The stage is unchanged.
  - **Round:** `album Load is disabled during a round`.
  - **Solo:** `one sound short of an unfound combo: "Something's close…" and the Album button glows`.
    - Put all but one of `dusk-1`'s sounds: `.bb-say` reads "Something's close…" and `.bb-album` has the class `warm`.
    - Mute one of them: no `warm`.
    - No text anywhere names the missing sound or the combo.
  - **Together:** `a found combo does not hint`. After the find, three of its sounds give no `warm`.
- [ ] **Step 2:** Run `npx playwright test -g "album|find|Load puts"`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Load builds a stage from the current one: it puts the recipe on free and own empty characters, sets the style and its tempo if it differs, and sends it as a `load`.
  - The sting is a short rising arpeggio in the current style.
  - Add `near(s: Stage, band: boolean, found: Set<ComboId>): boolean` to `combos.ts`, with a unit test: true when some unfound combo of the stage's style has all but exactly one of its sounds playing. `draw()` sets `warm` from it. The line shows only when `warm` turns on, not on every redraw.
  - The README **Secret combos** paragraph gains the album, Load and the Surprise rule.
- [ ] **Step 4:** Run them again, then `npm run check && npm test && npm run e2e && npm run load`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): the album on the page`.
- [ ] **Step 6:** Final whole-branch review (opus) and one fix pass. The owner tries the album. Ask before push, PR, merge and the Homelab image bump.

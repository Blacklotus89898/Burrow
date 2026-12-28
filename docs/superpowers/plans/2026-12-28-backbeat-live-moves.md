# Backbeat live moves Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drop (everything but the Beats out for one shared bar) and Switch (the whole band to the chorus chords and back, on a shared bar).

**Architecture:** A clock gets a part (`verse`/`chorus`); Switch is a new clock on a bar through the
existing tempo/style handover. Each style gets chorus chords, roots and chorus tunes for its fixed
melodies; the player makes both parts per clock, its own part first, and falls back to the verse when
the chorus is not made yet. Drop is a room time carried in the stage message; the player dips each
non-Beat character's gain for that bar.

**Tech Stack:** TypeScript, Web Audio (OfflineAudioContext), vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-28-backbeat-live-moves-design.md

## Global Constraints
- Original sounds and names only; nothing from Incredibox.
- `PROTOCOL` 7 → 8 (once, Task 2), in `src/shared/protocol.ts`.
- Sound ids `b1`..`v5` never renamed; verse sounds of every style unchanged.
- Every chorus: exactly 4 chords of 3 notes and 4 roots (one per half bar).
- Chorus chords — Dusk F G Em Am; Lo-fi Fmaj7 Em7 Dm7 G7; Funk A9 A9 B9 E9; Chip F G E Am.
- Switch and Drop land `TEMPO_MARGIN` (1 s) ahead; a Switch with a waiting Drop lands at the drop's end.
- Keys `D` = Drop, `C` = Switch. Buttons next to Surprise; Switch label "Chorus"/"Verse".
- Test first. Before the PR: `npm run check && npm test && npm run e2e && npm run load`.
- One PR. Ask the owner before push/PR/merge and the Homelab image bump; the owner listens first.

## Review Focus
1. A Drop pressed and then a tempo change before it starts: the drop is cancelled, no bar is cut off a bar line.
2. Switch to the chorus on a page whose chorus is not made yet: it plays the verse, never silence, and joins the chorus once made.
3. A Hit or Gate character held through a Drop: silent for the bar, sounding again after it, nothing stuck.
4. Two friends press Chorus within a second: one switch, one line, the same bar on both pages.
5. A joiner during a dropped bar or during the chorus: hears what the others hear from the next bar.

---

### Task 1: Parts in styles and rendering

**Files:** Modify `src/games/backbeat/beat.ts`, `styles/index.ts`, `styles/{dusk,lofi,funk,chip}.ts`, `synth.ts`; Test `test/backbeat-beat.test.ts`, `test/backbeat-styles.test.ts`.

**Interfaces:**
- Produces: `type Part = 'verse' | 'chorus'` (beat.ts); `Clock = { start; bpm; style?; part?: Part }`;
  `clockKey(c)` = `${style}@${bpm}` for the verse, `${style}@${bpm}#chorus` for the chorus;
  `Style.chorus: { chords: number[][]; roots: number[]; loops: Partial<Record<SoundId, (k: Kit) => void>> }`;
  `renderAll(style, bpm, sampleRate?, part: Part = 'verse', beats?: Map<string, AudioBuffer>)` (reuses `b1`..`b5` from `beats` when given);
  `renderHits(style, sampleRate?, part: Part = 'verse')`; `kit(..., part)` picks the part's chords/roots.

- [ ] **Step 1:** tests (FAIL):
  - beat: `clockKey({start:0,bpm:104,style:'funk'})` is `'funk@104'`, with `part:'chorus'` is `'funk@104#chorus'`, with `part:'verse'` is `'funk@104'`.
  - styles: `every style has a chorus of 4 chords of 3 notes and 4 roots, different from its verse` (`expect(s.chorus.chords).not.toEqual(s.chords)`).
  - styles: `chorus tunes are Voices only` — every key of `s.chorus.loops` starts with `v`, and Dusk has `v1 v3 v4`, Lo-fi `v1 v4`, Funk `v4`, Chip `v1 v4 v5` (at least these).
- [ ] **Step 2:** add the types and data. Voicings: 3 notes in the register of the style's verse chords (Lo-fi/Funk: 3rd, 7th, 9th or no 5th); roots in the verse's bass octave. Chorus tunes: for each loop above, a new melody of the same shape and length over the chorus chords. Check every other loop of each style for hard-coded notes and give any such loop a chorus tune too.
- [ ] **Step 3:** `synth.ts`: the loop for a sound in the chorus is `chorus.loops[id] ?? loops[id]`; hits in the chorus use the chorus chords.
- [ ] **Step 4:** `npx vitest run` PASS; `npm run check` PASS. Commit `feat(backbeat): every style has a chorus`.

### Task 2: The room plays Switch and Drop

**Files:** Modify `online.ts`, `room.ts`, `src/shared/protocol.ts`; Test `test/backbeat-room.test.ts`, `test/backbeat-online.test.ts`.

**Interfaces:**
- Consumes: `Part`, `Clock.part` (Task 1).
- Produces: messages `{ t: 'switch'; to: Part }` and `{ t: 'drop' }` (both open to everyone, like tempo);
  `Online.drop: number | null` (room seconds, start of the dropped bar), sent in every stage message as `drop`;
  `Did` gains `'switch' | 'drop'`; `retime(c, bpm, now, margin?, style?, part = c.part)` keeps the part.

- [ ] **Step 1:** room tests (FAIL), with the existing fake clock helpers:
  - `a switch to the chorus starts a chorus clock on a bar 1 s ahead, same style and tempo, and tells everyone who did it` (`did: 'switch'`).
  - `a switch to the part already waiting or playing changes nothing` (second `to:'chorus'` → same clock object values, no second `did`).
  - `a switch does not let go of held characters`.
  - `a tempo or style change keeps the chorus`.
  - `a drop picks the first bar at least 1 s ahead; a second drop while one waits or plays does nothing`.
  - `a tempo or style change cancels a waiting drop` (`drop` becomes null).
  - `a switch while a drop waits starts at the drop's end` (`clock.start === drop + barLength(bpm)`).
  - `the drop is cleared once its bar is over` (after `step()` past the end).
  - `in a round, drop and switch are ignored and the connection stays` (input returns true, clock and drop unchanged); `starting a round cancels a waiting drop`.
  - `a switch with a bad part is refused` (`to: 'bridge'` → false).
- [ ] **Step 2:** implement. `switch` and `drop` are handled in `input` before the stage trial (like `press`); `inRound` returns true for both. `setClock` sets `drop = null`. `step()` clears a drop whose bar is over. `PROTOCOL = 8`.
- [ ] **Step 3:** `npx vitest run` PASS. Commit `feat(backbeat): the room switches to the chorus and drops on a bar`.

### Task 3: The player makes both parts and drops

**Files:** Modify `audio.ts`, `plan.ts` (only if `ready` needs it); Test `test/backbeat-plan.test.ts`, `test/e2e/backbeat.spec.ts`.

**Interfaces:**
- Consumes: Tasks 1-2.
- Produces: `Player.drop(at: number | null)` (audio seconds); `Player.chorusReady(): boolean` (the playing clock's chorus is made);
  debug hooks on `window.backbeat`: `drops()` → `{ at, until, slots: number[] }[]` (scheduled dips), `peaks(style, part?)`, `holdChorus(on: boolean)`.

- [ ] **Step 1:** tests (FAIL):
  - e2e solo `the chorus sounds are made after the verse and differ from it`: `peaks('dusk','chorus')` has 20 sounds, each > 0.05 and ≤ 1, and the level test's 0.5×-2× rule holds against the Dusk verse for every style's chorus.
  - e2e solo `a drop dips every non-Beat character for one bar`: with b1 and c1 placed and v1 in Hit mode, a drop gives `drops()` one entry whose `slots` holds c1's and v1's slots and not b1's, `until - at` = one bar.
  - e2e solo `a chorus that is not made yet plays the verse`: with the debug hook `holdChorus(true)` (the player does not start chorus renders), switch with b1 and c1 placed; once the chorus clock plays, `booked()` has c1 loops at the chorus bars played from the verse sounds (their `key` is the verse key, e.g. `dusk@100`); after `holdChorus(false)` the chorus is made and `chorusReady()` is true.
- [ ] **Step 2:** render: for each clock in use, its own part first, then the other part, reusing the Beats buffers of the part already made; prune keeps both parts of clocks in use. Hits are cached per `${style}#${part}`.
- [ ] **Step 3:** fallback: a chorus segment whose chorus is not made plays the verse buffer of the same sound and tempo (the `ready` check accepts a clock whose verse is made). Never silence.
- [ ] **Step 4:** drop: each chain gets a gain for drops; at `at` ramp to 0 over 5 ms and back to 1 over 5 ms at `until`, for slots whose sound is not a Beat at `at`. A new `drop(null)` or a changed `at` cancels scheduled ramps (cancelScheduledValues + set 1).
- [ ] **Step 5:** e2e and `npx vitest run` PASS. Commit `feat(backbeat): the player plays the chorus and the drop`.

### Task 4: Drop and Switch on the page

**Files:** Modify `view.ts`, `style.css`, README; Test `test/e2e/backbeat.spec.ts`, `test/e2e/backbeat-together.spec.ts`.

**Interfaces:** Consumes Tasks 2-3.

- [ ] **Step 1:** tests (FAIL):
  - solo `Drop and Switch buttons and keys`: `C` switches (`clock().part` becomes `'chorus'`, the button reads "Verse"), `C` again back; `D` adds a drop; Switch is disabled until `chorusReady()`.
  - together (far friend) `a switch from one friend lands on the same bar for both, with a line` ("Ana switched to the chorus."), clock starts within 0.02 s.
  - together `two friends pressing Chorus together make one switch`.
  - together `a drop from one friend dips both pages on the same bar` (`drops()[0].at` in room time within 0.02 s; line "Ana dropped it.").
  - together `a page that joins during the chorus plays the chorus`, and `a page that joins while a drop waits gets it` (`drops()` has the same `at`).
  - round: both buttons disabled during a round.
- [ ] **Step 2:** implement: buttons next to Surprise; keys `d`, `c` in the key handler (add to the `.bb-keys` help line); `act({t:'switch', to})` with `to` the opposite of the waiting-or-playing part; `follow()` keeps `part`; stage message `drop` → `player.drop(toAudio(drop))`; SAY `switch` ("… switched to the chorus." / "… went back to the verse.") and `drop` ("… dropped it."); disabled in a round like Style.
- [ ] **Step 3:** README: a **Live moves** paragraph (Drop, Switch, keys, shared on the bar).
- [ ] **Step 4:** `npm run check && npm test && npm run e2e && npm run load` PASS. Commit `feat(backbeat): Drop and Switch on the page`.
- [ ] **Step 5:** final whole-branch review (opus), one fix pass; the owner listens to every style's chorus and a Drop; ask before push/PR/merge and the Homelab bump.

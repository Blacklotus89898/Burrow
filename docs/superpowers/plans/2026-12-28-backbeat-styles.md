# Backbeat styles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 4 styles (Dusk, Lo-fi, Funk, Chip), each its own song, chosen per stage, shared in the band, remembered in save codes.

**Architecture:** A style is a module with its chords, tempo, tint, names and sound recipes. The stage
holds `style`; a switch goes through the existing tempo handover (a new clock on a bar), with the
player's sound cache keyed by style and tempo. Sound ids stay `b1`..`v5` and mean "that slot of the style".

**Tech Stack:** TypeScript, Web Audio (OfflineAudioContext), vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-28-backbeat-styles-design.md

## Global Constraints
- Original names, sounds and art only; nothing from Incredibox.
- A changed message format needs `PROTOCOL` + 1: 6 → 7 (once, in Task 3).
- Sound ids `b1`..`b5`, `l1`..`l5`, `c1`..`c5`, `v1`..`v5` are never renamed.
- Styles and tempos: `dusk` 100, `lofi` 80, `funk` 104, `chip` 128; all within `TEMPO` 70-140.
- `STYLE_MARGIN` = 2 s (tempo keeps `TEMPO_MARGIN` = 1 s).
- Every style has exactly 4 chords per 2-bar loop, one per half bar, so `chordAtBeat` and Hit mode stay as they are (Funk may repeat a chord).
- Dusk sounds unchanged.
- Test first. Before a PR: `npm run check && npm test && npm run e2e`, and `npm run load` for PR 1.
- Three PRs: PR 1 = Tasks 1-6 (plumbing + Lo-fi), PR 2 = Task 7 (Funk), PR 3 = Task 8 (Chip). Ask the owner before each push/PR/merge; the owner listens before each merge.

## Review Focus
1. A style switch while a Hit or Gate character is held: it is let go, nothing keeps sounding.
2. Two switches before the first one starts: only the last plays, nothing doubles.
3. An old `bb2` code loaded together: the band becomes Dusk at the code's tempo.
4. A page that joins between a switch and its start bar: it plays the old style, then the new one.
5. A style message during a compare round: ignored, connection kept (`input` returns true).

---

### Task 1: Style modules, Dusk moved

**Files:**
- Create: `src/games/backbeat/styles/index.ts`, `src/games/backbeat/styles/dusk.ts`
- Modify: `src/games/backbeat/synth.ts` (keep building blocks, export them and `Kit`), `src/games/backbeat/sounds.ts`
- Test: `test/backbeat-styles.test.ts`

**Interfaces:**
- Produces:
  - `type StyleId = 'dusk' | 'lofi' | 'funk' | 'chip'`; `STYLE_IDS: readonly StyleId[]` (only styles that exist so far; Task 6 adds `lofi`, 7 `funk`, 8 `chip`).
  - `type Style = { id: StyleId; name: string; tempo: number; tint: string; chords: number[][]; roots: number[]; names: Record<SoundId, string>; loops: Record<SoundId, (k: Kit) => void>; hits: Record<SoundId, (k: Kit, chord: number) => void> }` in `styles/index.ts`; `STYLES: Record<StyleId, Style>` (partial until Task 8: type it `Partial<Record<...>>` behind `styleOf(id): Style`, falling back to Dusk).
  - `soundName(style: StyleId, id: string): string`.
  - `renderAll(style: StyleId, bpm: number, sampleRate?): Promise<Map<string, AudioBuffer>>`, `renderHits(style: StyleId, sampleRate?)`.
  - `Kit` gets `chords: number[][]` and `roots: number[]` so recipes read their style's chords.

- [ ] **Step 1: failing tests** in `test/backbeat-styles.test.ts`:
  - `every style has a loop, a hit and a name for all 20 sound ids` (for each of `STYLE_IDS`).
  - `every style has 4 chords of 3 notes and 4 roots, and a tempo within TEMPO`.
  - `soundName('dusk', 'b1') is 'Thump'` (the names in `SOUNDS` today).
- [ ] **Step 2:** `npx vitest run test/backbeat-styles.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3:** move Dusk's recipes, hits, chords and roots from `synth.ts` into `styles/dusk.ts` unchanged except reading chords/roots from `k`; `renderAll`/`renderHits` take the style; `SOUNDS` keeps ids and roles, names move to the styles. Update the two callers (`audio.ts`, `view.ts`) to pass `'dusk'` for now.
- [ ] **Step 4:** tests PASS; `npm run check` clean; `npx playwright test test/e2e/backbeat.spec.ts` PASS (Dusk unchanged).
- [ ] **Step 5:** commit `refactor(backbeat): styles as modules, Dusk first`.

### Task 2: The stage has a style

**Files:** Modify `src/games/backbeat/stage.ts`; Test `test/backbeat-stage.test.ts`.

**Interfaces:**
- Consumes: `StyleId`, `STYLE_IDS`, `styleOf` (Task 1).
- Produces: `Stage.style: StyleId`; `newStage()` style `'dusk'`; `StageMsg` adds `{ t: 'style'; style: StyleId }`; `apply` on it sets `style` and `bpm = styleOf(style).tempo`, false for an unknown style. Code tag `bb3`: `bb3-<style>-<bpm>-<p|x>-<8 slots>`.

- [ ] **Step 1: failing tests:**
  - `a bb3 code keeps the style`: `decode(encode(s))` equals `s` with `style: 'dusk'` and starts with `bb3-dusk-` (Task 6 adds the same case for `'lofi'`, once it exists).
  - `bb2 and bb1 codes load as Dusk`: an existing bb2 code from the tests decodes with `style: 'dusk'` and its own bpm.
  - `a bb3 code with an unknown style is refused`: `decode('bb3-disco-100-p-...')` is null.
  - `a style message sets the style and its tempo; an unknown one is refused`.
- [ ] **Step 2:** run — Expected: FAIL.
- [ ] **Step 3:** implement; `encode` always writes `bb3`.
- [ ] **Step 4:** `npx vitest run test/backbeat-stage.test.ts` PASS, `npm test` PASS.
- [ ] **Step 5:** commit `feat(backbeat): the stage has a style; bb3 codes`.

### Task 3: The room switches styles

**Files:** Modify `src/games/backbeat/beat.ts` (`Clock`), `online.ts`, `room.ts`, `src/shared/protocol.ts`; Test `test/backbeat-room.test.ts`, `test/backbeat-online.test.ts`.

**Interfaces:**
- Produces: `Clock = { start: number; bpm: number; style?: StyleId }` (absent = `'dusk'`); `clockKey(c: Clock): string` = `` `${c.style ?? 'dusk'}@${c.bpm}` `` in `beat.ts`; `retime(c, bpm, now, margin = TEMPO_MARGIN, style = c.style)`; `STYLE_MARGIN = 2` in `online.ts`; `'style'` joins the open messages; `did` adds `'style'`; `PROTOCOL = 7`.

- [ ] **Step 1: failing tests** (room, fake clock as in the existing tests):
  - `a style switch starts on the first bar at least 2 s ahead, with the style's tempo` (clock.style, clock.bpm, start; oldClock is the playing clock).
  - `the switch is told to everyone with did 'style' and who did it`.
  - `two switches before the first starts: the second replaces it, the old clock stays the one playing` (Review Focus 2).
  - `loading a code takes its tempo and style; a bb2 code makes the band Dusk` (Review Focus 3).
  - `a style message during a compare round changes nothing and returns true` (Review Focus 5).
  - `a style switch lets go of held characters` (Review Focus 1: the room's `held` is released and a release press goes out, as when a mode changes).
- [ ] **Step 2:** run — Expected: FAIL.
- [ ] **Step 3:** `setStyle(style)` in the room next to `setTempo`, same handover with `STYLE_MARGIN`; a round's private stages take the band's style at start.
- [ ] **Step 4:** `npm test` PASS.
- [ ] **Step 5:** commit `feat(backbeat): the room switches styles on a bar`.

### Task 4: The player follows the style

**Files:** Modify `src/games/backbeat/plan.ts` (`planOn`), `audio.ts`; Test `test/backbeat-plan.test.ts`.

**Interfaces:**
- Consumes: `clockKey` (Task 3), `renderAll(style, bpm)`, `renderHits(style)` (Task 1).
- Produces: `planOn(..., ready: (c: Clock) => boolean, ...)` (was `(bpm)`); segments carry `key: string` instead of `bpm`. Player caches loops by `clockKey` and hits by style, keeps only the playing and next clock's entries, and renders the next clock's style as soon as it arrives.

- [ ] **Step 1: failing tests:**
  - `planOn: a new style that is not ready yet keeps the old clock playing until its start, then books nothing until ready`.
  - `planOn: segments carry the key of the clock they were booked on` (old `dusk@100`, new `lofi@80`).
- [ ] **Step 2:** run — Expected: FAIL.
- [ ] **Step 3:** implement; `Player.play` looks up `rendered.get(seg.key)`; hits use the style of the clock playing at the hit.
- [ ] **Step 4:** `npm test` PASS; `npx playwright test test/e2e/backbeat.spec.ts` PASS.
- [ ] **Step 5:** commit `feat(backbeat): the player renders and plays each style`.

### Task 5: Style on the page

**Files:** Modify `src/games/backbeat/view.ts`, `src/client/style.css`, `src/games/backbeat/surprise.ts`; Test `test/e2e/backbeat-together.spec.ts`, `test/e2e/backbeat.spec.ts`.

**Interfaces:**
- Consumes: `STYLE_IDS`, `styleOf`, `soundName` (Task 1); `{ t: 'style' }` (Task 2); `did: 'style'` (Task 3).
- Produces: debug hook `backbeat.peaks(style)` → `Record<SoundId, number>` (peak of each rendered loop at the style's tempo), for the level tests.

- [ ] **Step 1: failing e2e:**
  - together: `Ana switches the style: both pages play it from the same bar, the tray shows its names, Bob sees "Ana switched to <name>."` (compare booked keys and room times as the existing together tests do).
  - together: `a page that joins between a switch and its start bar plays the old style, then the new one` (Review Focus 4).
  - solo: `every style's loops are not silent and do not clip: each peak is > 0.05 and <= 1, and each role's loudest is within 0.5x-2x of Dusk's` via `peaks`.
- [ ] **Step 2:** run — Expected: FAIL.
- [ ] **Step 3:** a **Style** `<select>` above Tempo (disabled in a round, like Tempo); page background tinted with `styleOf(stage.style).tint`; tray and character names from `soundName`; `SAY.style`; Surprise keeps `base.style`.
- [ ] **Step 4:** the new e2e PASS; full `npm run e2e` PASS.
- [ ] **Step 5:** commit `feat(backbeat): pick a style on the page`.

### Task 6: Lo-fi, docs, PR 1

**Files:** Create `src/games/backbeat/styles/lofi.ts`; Modify `styles/index.ts`, README; Test `test/backbeat-stage.test.ts` (the lofi code case from Task 2).

- [ ] **Step 1:** add the `lofi` code test (Task 2's first test with `'lofi'`) — Expected: FAIL.
- [ ] **Step 2:** Lo-fi per the spec: C major 7th chords (Dm7 G7 Cmaj7 Am7 voiced as 3 notes each, e.g. without the 5th), swing (every second 16th late by a third of a step), soft dusty drums (low-passed noise snare, gentle kick, vinyl crackle on one beat sound), muted round bass, Rhodes-like keys (sine + soft bell), hummed and "doo" voices; original names. Tempo 80, own tint.
- [ ] **Step 3:** `npm run check && npm test && npm run e2e && npm run load` PASS (the level e2e covers Lo-fi).
- [ ] **Step 4:** README: a **Styles** paragraph (4 styles named as they ship; switching keeps the arrangement; shared like tempo; codes remember the style).
- [ ] **Step 5:** commit `feat(backbeat): Lo-fi style`. Final opus review of PR 1 (Tasks 1-6), one fix pass; ask the owner to listen, then ask before push/PR/merge and the Homelab image bump.

### Task 7: Funk (PR 2)

**Files:** Create `styles/funk.ts`; Modify `styles/index.ts`, README.
- [ ] Funk per the spec: E9 and A9 (e.g. E9 E9 A9 E9 over the 4 half bars), syncopated 16ths, tight kick and snare, slap-style bass (fast attack, octave pops), short brass-like stabs, "hey"/"uh" shouts; tempo 104; own tint and original names.
- [ ] Add `funk` to `STYLE_IDS`; the level e2e and code tests cover it — run them first with `funk` listed (FAIL), then add the module (PASS).
- [ ] `npm run check && npm test && npm run e2e`; commit `feat(backbeat): Funk style`; owner listens; ask before push/PR/merge and image bump.

### Task 8: Chip (PR 3)

**Files:** Create `styles/chip.ts`; Modify `styles/index.ts`, README.
- [ ] Chip per the spec: C G Am F, square/pulse waves (12.5/25/50 % duty via a PeriodicWave), noise-channel drums, fast arpeggio chords, a bleepy lead as "voices"; tempo 128; own tint and original names.
- [ ] Same test order as Task 7.
- [ ] `npm run check && npm test && npm run e2e`; commit `feat(backbeat): Chip style`; owner listens; ask before push/PR/merge and image bump.

# Backbeat styles — design

## Why
Every Backbeat mix today is the same song: all 20 sounds play over Am F C G in A minor, one 2-bar
loop. More sounds over the same chords would only give more of the same. The owner wants Backbeat
more fun with more music and sound choices. Styles give the stage whole new songs to build in.
This is the first of three steps the owner ordered: **A styles**, then **C live moves** (Drop,
Switch), then **B secret combos**.

## Goals
- 4 styles, each its own song: own chords, key, groove and 20 sounds (5 per role).
  - **Dusk**: today's sounds, unchanged (A minor, Am F C G), tempo 100.
  - **Lo-fi**: slow and warm, 7th chords (e.g. Dm7 G7 Cmaj7 Am7 in C), swung 16ths, soft dusty
    drums, muted bass, Rhodes-like keys, hummed voices. Tempo 80.
  - **Funk**: one or two chords (e.g. E9, A9), syncopated 16ths, tight kick/snare, slap-style bass,
    short stabs, shouted "hey/uh" voices. Tempo 104.
  - **Chip**: 8-bit, square and pulse waves, noise drums, fast arpeggios, major key
    (e.g. C G Am F). Tempo 128.
- A **Style** menu on the page. Switching keeps the arrangement (which character holds which slot,
  modes, places, on/mute/solo) and swaps every sound to that style's sound in the same slot, so
  the same mix can be heard as Funk or Chip. It also sets the style's own tempo; the tempo box
  can change it after.
- Save codes remember the style. Old codes (bb1, bb2) still load, as Dusk.
- Together: style is shared like tempo. Anyone may switch; it starts on a bar for everyone, the
  same handover as a tempo change; a line says "Ana switched to Funk."
- Each style tints the page background and has its own sound names in the tray.

## Non-goals
- Mixing sounds of different styles on one stage (they would clash in key and groove).
- Recorded samples: all sounds stay made in code, original.
- New roles, more than 8 characters, or per-character styles.

## Anti-goals
- Styles that sound like reskins of one song: each must differ in chords and rhythm feel.
- A switch that glitches, doubles or cuts out the band.
- Anything from Incredibox (names, characters, art, sounds, its "versions").

## Constraints
- Burrow AGENTS.md: original names only; never log the join password; a changed message format
  needs `PROTOCOL` + 1 (this is 6 → 7); test first; `npm run check && npm test && npm run e2e`.
- Sound ids go into save codes and are never renamed.
- Rendering a style's 20 loops takes time on slow devices. The switch waits a fixed time, not for
  every page (see How).

## Approaches
1. **Style as a stage setting; ids stay `b1`..`v5` and mean "that slot of the style"** (chosen).
   A switch swaps the whole band at once and keeps the arrangement; codes need only one more field.
2. All 80 sounds with their own ids, freely mixed. More choice, but sounds from different keys
   and grooves clash, the tray gets 4× longer, and a "style" would only be a filter.
3. Recorded samples per style. Sound better with less work per sound, but must be original
   recordings, add megabytes, and break the made-in-code look. Not now.

The owner handed over the how ("go ahead"); approach 1 is my call.

## How (decided)
- `Stage` gets `style: StyleId` (`'dusk' | 'lofi' | 'funk' | 'chip'`). Code tag `bb3` adds the
  style after the tag: `bb3-funk-104-p-b1@15.30-...`; `bb2`/`bb1` decode with `style: 'dusk'`.
- A style is a module `src/games/backbeat/styles/<id>.ts` exporting its name, tint, tempo,
  chord plan, swing, sound names and `RECIPES`/`HITS` for `b1`..`v5`. `synth.ts` keeps the shared
  building blocks (tone, hiss, kick, sing, filters) and renders by `(style, bpm)`.
- A style message `{ t: 'style', style }`, open to everyone like tempo. Online it goes through the
  tempo handover: the clock carries `style` as well as `bpm`, the player caches rendered sounds
  by `style@bpm`, and the old clock plays until the new one starts. *My call:* the new clock starts
  on the first bar at least `STYLE_MARGIN` = 2 s ahead (tempo uses 1 s; a style renders 20 new
  sounds). Pages do not report readiness: a page still rendering at that bar plays nothing until
  its sounds are ready, the same as a slow page after a tempo change today. Every page starts
  rendering as soon as the message arrives.
- Load: as today a load takes the code's tempo, and now its style too (solo and together alike);
  together it still fills only free characters and your own.
- Compare round: builds in the band's style; style is fixed during a round, like tempo.
  Surprise picks from the current style.
- Hit mode follows the chord plan of the style that plays.
- Bashboard gets nothing new (it reads beat, tempo and role levels).

## Build order
1. Styles plumbing (stage field, codes, menu, message, handover, tint, names) + **Lo-fi**.
2. **Funk**.
3. **Chip**.
Each pull request: unit tests for codes and recipes, a level check so no style is much louder
than Dusk, an e2e switch test with two players. The owner listens before each merge.

## Left to the builder
- Exact notes, rhythms and sound names inside each style (original, fitting the description).
- Tint colours.
- Where the Style menu sits in the side panel.

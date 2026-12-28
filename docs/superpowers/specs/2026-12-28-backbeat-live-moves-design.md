# Backbeat live moves: Drop and Switch — design

## Why

The owner wants Backbeat to be more fun, above all when jamming live with friends. Today the band
can only build up and tear down a mix. Live moves are one-press actions that the whole band does
together, on the beat, so a session feels like a performance.

## What

- **Drop.** One press: on the next shared bar, every sound except the Beats cuts out for one bar,
  then everything comes back in on the bar after it.
- **Switch.** One press: on the next shared bar, the whole band moves from the verse chords to a
  second set of chords, the chorus; pressed again, back to the verse. All characters keep their
  sounds and places; only the chords under them change.

Both are shared like a tempo change: whoever presses, every page hears it from the same bar, and a
line says who did it ("Ana dropped it." / "Ana switched to the chorus." / "… back to the verse.").

## Goals

- Both moves land exactly on a bar, the same bar on every page, with a far friend too.
- Switch is instant once the page is ready: no extra wait after the first few seconds.
- Never silence because of a move: a page that is not ready for the chorus keeps playing the verse.
- Works in Solo and together.

## Non-goals

- No new sounds for the Drop itself (no riser, no crash): the return of the band is the "crash".
- No longer drops (2 or 4 bars), no auto-switching every N bars.
- The part (verse/chorus) is not saved in save codes; a loaded code keeps the part that is playing.
- Not forwarded to Bashboard Visuals in this work.

## Anti-goals

- A move that lands on different bars for different friends.
- A move that cuts the Beats, or that leaves a sound stuck afterwards.
- A switch that goes silent while sounds are made.

## Constraints

- Original sounds and names only (Burrow AGENTS.md).
- A changed message format needs `PROTOCOL` + 1: 7 → 8.
- Test first; before a PR `npm run check && npm test && npm run e2e`, and `npm run load`.
- Every style keeps exactly 4 chords per 2-bar loop, one per half bar, so `chordAtBeat` and Hit mode
  stay as they are. A chorus has 4 chords and 4 bass roots too.
- Sound ids `b1`..`v5` are never renamed.

## Approaches (picked: 1)

1. **Chorus as part of the shared clock (picked).** `Clock` gets a part; Switch is a new clock on a
   bar through the existing tempo/style handover, so it lands on the same bar everywhere, joiners
   included. Each page makes the chorus sounds in the background right after the verse ones; the
   Switch button is greyed until they are ready. Beats do not use chords, so the chorus reuses the
   verse Beats: 15 of 20 sounds are made twice. Costs about twice the sound memory.
2. Make the chorus only on the first Switch: no up-front cost, but the first Switch of a session waits
   for every page to make it, an unknown delay. Rejected: a live move must land when expected.
3. Pitch-shift the verse sounds: no making at all, but in Web Audio a higher pitch also plays faster,
   so loops drift off the bar. Rejected.

## How (decided)

### Switch

- `Clock` gains `part?: 'verse' | 'chorus'` (absent = verse). `clockKey` includes it when it is the
  chorus (e.g. `funk@104#chorus`), so the player's sound cache keeps them apart.
- A `Style` gains `chorus: { chords: number[][]; roots: number[]; loops: Partial<Record<SoundId, (k: Kit) => void>> }`
  (4 chords of 3 notes, 4 roots). The verse is the existing `chords`/`roots`/`loops`.
- **Chorus tunes (owner's pick).** Voices loops that play a set melody and ignore the chords get a
  chorus version of their own in `chorus.loops`, written for the chorus chords: Dusk `v1` `v3` `v4`,
  Lo-fi `v1` `v4`, Funk `v4`, Chip `v1` `v4` `v5` (check each style for any other loop with fixed
  notes and add it too). Every other loop already follows `k.chords`/`k.roots` and is reused.
  Verse sounds stay exactly as they are.
- A room message `{ t: 'switch'; to: 'verse' | 'chorus' }`: the page sends the part its button
  shows (the opposite of the part playing, or of the one waiting if a switch waits). A `to` equal to
  the part already waiting (or playing, with none waiting) does nothing, so two friends pressing
  "Chorus" together agree. Otherwise the room makes a new clock with the same style and tempo and
  part `to`, starting on a bar `TEMPO_MARGIN` (1 s) ahead, through the
  same handover as a tempo change (a waiting one is replaced). It does not let go of held characters
  (the sounds stay; only chords change). `Did` gains `'switch'`; the line names the part it goes to.
- A tempo or style change keeps the part (a chorus at 120 bpm stays a chorus).
- **With a waiting Drop:** a Switch lands on the bar right after the dropped bar, so the band comes
  back in on the chorus (the beat alone for a bar, then everyone crashes into the chorus).
- The player makes, for each clock in use, the sounds of that clock's own part first and the other
  part next (in the background), so after a tempo or style change during the chorus every page makes
  the chorus first. A part's render may reuse `b1`..`b5` from the other part of the same style and
  tempo when that exists. Hits for the chorus chords
  are made with it.
- **Not ready:** if a page has no chorus sounds yet when a chorus bar comes, it plays the verse sounds
  for that bar (and keeps doing so until the chorus is made). Never silence.
- The Switch button is greyed until this page's chorus sounds for the playing clock are made. Its
  label says where it goes: "Chorus" on the verse, "Verse" on the chorus.

### Drop

- A room message `{ t: 'drop' }` (no payload). The room picks the first bar start at least
  `TEMPO_MARGIN` ahead on the clock that will be playing then, and sends it to everyone as
  `drop: number` (room seconds, the start of the dropped bar) in the stage message. A drop already
  waiting or playing makes a second press do nothing (no reply needed). A tempo or style change
  while a drop waits cancels the drop (it may no longer be on a bar line); a Switch does not (see above).
- During the dropped bar (`drop` to `drop` + one bar of the clock playing then), every character whose
  sound is not a Beat (`l`, `c`, `v` ids) is silent: loops, Hits and Gates alike. Beats play on.
- The player does it with each character's gain: down to 0 over ~5 ms at the bar, back up over ~5 ms
  at its end. Nothing is re-planned, so nothing can stick or double.
- Characters may still be changed during a drop; what they hold comes back with the band.
- A joiner during the dropped bar gets `drop` in the stage message and is silent with the others.

### Both

- **Compare round:** `drop` and `switch` messages are ignored in a round (the room returns true, the
  connection stays), and the two buttons are disabled, like Style. A round keeps the part that was
  playing when it started, like the style; starting a round cancels a waiting drop.
- **Solo:** they work the same, on the local room.
- **Page:** two buttons next to Surprise: **Drop** and **Switch** (label "Chorus"/"Verse"). Keys:
  `D` = Drop, `C` = Switch (both free today; `1`-`8`, `qwertyui`, `Tab`, `M`, `S`, space are taken).
- `PROTOCOL` 7 → 8 (new messages, new `drop` field and clock `part`).
- README: a **Live moves** paragraph.

### Chorus chords (verse → chorus)

| Style | Verse | Chorus |
|---|---|---|
| Dusk | Am F C G | F G Em Am |
| Lo-fi | Dm7 G7 Cmaj7 Am7 | Fmaj7 Em7 Dm7 G7 |
| Funk | E9 E9 A9 E9 | A9 A9 B9 E9 |
| Chip | C G Am F | F G E Am |

Each chord is voiced as 3 notes like the verse ones (Lo-fi and Funk: 3rd/7th/9th or no 5th), in the
same register as that style's verse chords; roots are the chord roots in the verse's bass octave.

## Left to the builder

- Exact voicings and roots within the table above.
- Where the chorus render and its readiness flag live in the player, and how the "not ready, play
  the verse" fallback is keyed.
- The gain ramp's exact shape; test hooks for the dropped bar and for readiness.
- How `drop` is cleared from room state once its bar is over.
- Button styling and the exact lines' wording beyond the examples above.

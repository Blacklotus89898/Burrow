# Backbeat secret combos — design

## Why
The owner asked for more music and more fun, in the order Styles, then Live moves, then **secret combos**. Combos give people a reason to keep trying new mixes. The album is **shared by the whole arcade**, the owner's pick, because the point of the online side is friends jamming together. Finding combos becomes a group hunt: "Ana found Night Shift! (4 of 12)".

## Goals
- 12 combos: 3 in each style (Dusk, Lo-fi, Funk, Chip). Each one is a set of 3 or 4 sounds of that style.
- **The bonus.** A combo that has played for one whole loop gets a bonus on the next loop line. An extra melody plays on top for 4 bars, and the combo's characters do a special move.
- **Repeats.** It plays again only after the set breaks and comes back together, not on every loop.
- **One album for the arcade**, kept on the server's disk:
  - each combo you haven't found shows its name and a hint;
  - each found one shows its recipe, who found it and when, and a Load button.
- **First find.** Everyone in Backbeat sees a line naming the finder, with the count. Not the lobby or the other games: a game never touches another game (Burrow AGENTS.md), so this is my call.

## Non-goals
- Albums for each player, and accounts.
- Scores or points. Combos don't change compare-round votes.
- New sounds for the characters. Only the bonus melodies are new.

## Anti-goals
- **Nothing copied from Incredibox:** not its bonuses, art, names or sounds. Burrow AGENTS.md: "Original art and names only".
- **Pages never disagree:**
  - the bonus never starts on different bars on different pages;
  - it never starts mid-bar;
  - two players can never both get the first find.
- **A bonus never gets tiring.** It never plays every loop while a combo stays on the stage.

## Constraints
- Burrow rules, verbatim:
  - "A changed message format needs `PROTOCOL` + 1" (8 → 9).
  - "Write the test first. Before a pull request: `npm run check && npm test && npm run e2e`", plus `npm run load`.
  - "Never log the join password".
- **Album file:** it lives in `BURROW_DATA`, next to the world save, written with `writeSafely`. A missing or broken file means an empty album and is never a crash; a broken file is kept aside, not overwritten.
- **Bonus loudness:** bonus melodies keep the level rule the styles used. Their peaks are 0.5-2× the Dusk Voices.

## Approaches
1. **The room decides (picked).** The server's Backbeat room holds the shared stage and the clock. On each loop line it checks for combos, books the bonus for everyone (like a Drop) and records first finds in the album file.
   - Good: the same bar on every page, one clear first finder, and the room knows who made each change.
   - Costs: PROTOCOL + 1, and the practice page (`?solo=1`) plays bonuses but doesn't record finds.
2. **Each page decides.** Each page checks its own stage and plays the bonus itself. It means less room code, but pages can disagree by a bar and two friends can both claim the first find. Dropped for that reason.
3. **The bonus as a hidden 21st sound.** Dropped: it doesn't fit "an extra melody on top plus a special move".

## How it works (decided)

### When a combo counts
- **Its sounds:** every sound in its set is on a character in Loop mode, and that character is playing.
  - "Playing" means on and not muted. Online, Solo belongs to each page, so the room ignores it in the shared band (my call). In a Build-phase stage, which the room holds, `audible()` counts Solo too.
  - The band is playing (`stage.playing`).
  - Places on the stage don't matter. Extra characters with other sounds don't matter.
- **The style:** the stage's style is the combo's style.
- **Loop lines:** the room checks at each loop line (every `LOOP_BARS` = 2 bars) of the playing clock.
  - The combo must have counted for the whole loop that just ended.
  - The bonus then starts at the next loop line and lasts 4 bars (2 loops).
- **Ready again:** the combo is "spent" after its bonus. It is ready again once it stops counting at some loop line.
- **One bonus at a time:**
  - if two combos are ready, the first one in the style's list plays, and the other waits for the next free loop line;
  - a combo found for the first time goes before one already found.

### The bonus
- **Booking:** the room adds `bonus: { id, at } | null` to every stage message (room seconds), as it does for `drop`. A page that joins during a bonus gets it.
- **What pages play:**
  - the bonus melody, on its own sound chain (centre, a little room), from `at`, in the playing clock's style and part (verse or chorus);
  - the combo's characters (the ones holding its sounds) do a special move, a CSS animation, for the 4 bars.
- **Each bonus has a verse tune and a chorus tune.** The style's chords change in the chorus, so a fixed tune would clash. Bonus tunes are made by the same kit recipes as the loops.
- **Booked means earned** (my call). A booked bonus plays even if the combo breaks while it waits.
- **Cancelled by:**
  - a tempo or style change: a waiting bonus is cancelled, and a playing one stops where the new clock starts (that is a bar line);
  - the band stopping, or a round starting: the same as a tempo change;
  - a Switch: the bonus keeps its 4-bar span in room time (a Switch keeps the tempo, so bars stay the same length) and plays the new part from the switch bar. The loop-line check then counts loop lines from the new clock's start (my call);
  - a Drop: dips the bonus too.
- **Rounds:**
  - **during Build**, the room checks each builder's own stage, and the bonus plays on that builder's page only. A find there counts, credited to that builder. But it is announced and added to the album only when the round ends, so it doesn't reveal the builder's mix to rivals (my call). If two builders find the same combo, the one who found it on the earlier loop line gets it; on the same loop line, the first in the round's play order (my call);
  - **in Listen**, mixes play no bonuses.

### Who found it
- The room keeps, for each character, who made its last change (put, toggle, mute, mode, or a load or Surprise that changed it). The credit for a find goes to whoever made the latest change among the combo's characters, the one who completed it. A style switch or the band starting can also complete a combo; then the credit goes to whoever switched or started it.
- **Surprise and save codes don't find** (the owner's pick). A combo whose latest change came from a load, whether Surprise, a pasted code or album Load, still plays its bonus. But it is not recorded as found, so the album stays a hunt. It can be found later, once someone completes it by hand (after it breaks and comes back).
- **A find is recorded when its bonus is booked**, not when it plays. A new combo waiting its turn is recorded when its own bonus is booked.
- In a round's Build phase, the credit goes to the builder.

### The album
- **Server file:** `backbeat-album.json` in `BURROW_DATA`, with `{ v: 1, found: [{ id, by, at }] }` (`at` = epoch ms).
  - It is written only when there is a new find.
  - Unknown ids in the file are kept, but not shown.
- **Messages** (PROTOCOL 9):
  - `{t:'album', found}` goes to a page when it joins;
  - `{t:'found', id, by, at, count}` goes to everyone when something is found for the first time. The page shows "Ana found Night Shift! (4 of 12)" and plays a short sting.
- **Page:** an **Album** button with the count ("Album 4/12") opens a panel, with tabs for each style.
  - Not found: the combo's name and its hint.
  - Found: the recipe as sound names, who found it, the date, and **Load**.
  - Load puts the recipe on free characters and your own, like Surprise, and is disabled during a round.
    - **Same style:** it keeps the tempo.
    - **Another style:** it switches style, and so takes that style's tempo, like the Style menu.
    - **Too few free characters:** Load does nothing and says "Needs N free characters." It never puts half a combo (my call).
- **Getting warmer** (asked by the owner; the details are my call):
  - **When:** the stage plays all but one sound of a combo nobody has found, in the current style. The page shows "Something's close…" and the Album button glows.
  - **What stays secret:** it never says which sound is missing or which combo it is.
  - **Found combos** don't hint.
  - **How:** each page works it out from its own stage and the album, with no new messages. In a round's Build phase, it uses the builder's own stage.
- **Solo page** (`?solo=1`): no server, so the album starts empty and isn't saved. Bonuses still play there.

### Combos (content)
- **Each combo:** an id (`dusk-1` … `chip-3`, never renamed), an original name, a hint, its 3-4 sounds, and its bonus recipes for verse and chorus.
- **Choosing the sets:** they should sound good together. Each set uses at least 2 roles, and no two combos in one style share the same set.
- **Hints:** they point at roles and sound names, for example "Two Voices and the deepest bass". They are not riddles.

## Left to the builder
- Each combo's name, hint, set and tunes, within the rules above.
- The special move's look, and the sting's sound.
- The panel's layout and CSS.
- How the loop-line check is driven: from `step()` or from the clock.
- The order of the 2 pull requests:
  1. combos, bonus tunes, and the room booking and playing them;
  2. album file, messages, panel and Load.

# Burrow and the arcade

Own games that you play in the browser with friends: one server, one address, one
password, one name. After joining you choose a game. Up to 8 people. All art is drawn
by the code.

- **Burrow:** dig and build together in one world that is saved on the server.
- **Short Fuse:** 4 players drop bombs and the last one left wins. Bots fill the free
  places. First to 3 round wins takes the match. Nothing is saved.
- **Backbeat:** drop sounds on 8 characters and they loop in time, so you can jam. All
  20 sounds are made by the code. Everyone in Backbeat plays on one shared stage; a save
  code keeps a mix. Design: `docs/superpowers/specs/2026-12-26-backbeat-design.md`, online:
  `docs/superpowers/specs/2026-12-27-backbeat-online-design.md`.

## Play

Open the page, choose a name, enter the join password. A name belongs to the
browser that used it first. `/?solo=42` plays Burrow alone, without saving;
`/?solo&game=backbeat` plays Backbeat alone.

| | Burrow | Short Fuse |
|---|---|---|
| A D | move | move, also W S |
| arrow keys | move | move |
| Space | jump | ready, then bomb |
| left, right mouse | dig, place | |
| 1-8 | choose a block | |

Backbeat: click or press a key to start the sound. Drag a sound onto a character (or
pick one with **1-8** and click a sound). Drag a character to place it on the stage:
left and right pan it, the front is louder and drier, the back softer with more room.
Drag it off the stage to empty it. Each character has a mode (**Tab** or the buttons):
**Loop** plays by itself, **Hit** plays one short note on the next beat per press
(holding repeats it), **Gate** plays the loop only while held. **Q W E R T Y U I** play
characters 1-8 (or turn Loop ones on and off), **M** mutes and **S** solos the picked
one, **Space** stops and starts. Loop changes start on the next bar.

**Surprise** puts a random band on the stage: 1 or 2 looping sounds of every role, on random
characters. Together it keeps the tempo and fills only free characters and your own.

**Styles** change the whole song: **Dusk** (the first one, 100 bpm), **Lo-fi** (slow and warm,
80 bpm), **Funk** (tight 16ths, slap bass and horns, 104 bpm) and **Chip** (pulse waves and noise drums like an old game console, 128 bpm). Each style has its own 20 sounds with their own names. Switching keeps where everyone
stands and what they hold, and sets the style's tempo. Together a switch is shared like a tempo:
everyone hears it from the same bar, about 2 s later. Save codes remember the style; older codes
load as Dusk. During a compare round the style stays as it was when the round started.

**Live moves** shape the song while it plays. **Drop** (**D**) takes everything but the Beats out
for one bar. **Chorus** (**C**) moves the whole band to the style's chorus: new chords, and new
tunes for the Voices that sing a fixed melody; press it again (it then reads **Verse**) to go
back. Together both are shared: everyone hears them on the same bar, about 1 s later, and sees who
did it. A Switch pressed during a Drop lands when the Drop ends. Both wait during a compare round.

**Secret combos** are hidden sets of 3 or 4 sounds, three in each style. Play one as loops (on,
not muted) for a whole loop and the band answers: on the next loop line a bonus tune plays over it
for 4 bars, and the combo's characters dance. It follows the chords, so a Chorus during a bonus
keeps it going in the chorus. A tempo or style change, stopping the band or starting a round ends
it. Together the bonus is shared: everyone hears it on the same bar, and a friend who joins during
it hears the rest. In a round's Build each builder hears only their own mix's bonus.
The first time anyone in the arcade plays a combo by hand, it goes in the shared **Album**
(Album N/12) with who found it and when, and everyone in Backbeat sees the line. A combo that comes
from Surprise or a save code plays its bonus but is not a find. A found combo has **Load**, which
puts it on the free characters (and switches to its style); unfound ones show only a name and a
hint. When all but one sound of an unfound combo is playing, the Album button glows and the page
says "Something's close…", without naming what is missing: the characters playing its sounds glow
and its Album row says "close!". A meter on the stage fills one pip per sound of the closest unfound
combo that plays, and flashes when it is all there. Each playing character has a ring: its arc
fills with how much of an unfound combo its sound helps play, and stays empty when its sound is in
none, so you can tell which characters are worth keeping. Finds in a round's Build are told when
the round ends. The album is kept in `backbeat-album.json` next to the world save.

**Visuals** (shown when `BURROW_VISUALS_URL` is set) opens Bashboard in a second window, and its
poster moves with the jam: Backbeat sends it the beat, the tempo and how loud each role is, about
30 times a second, to that address only. Bashboard must list the arcade's address in its
`GAME_ORIGINS`. No sound is sent.

**Mix & Bash** puts Bashboard's poster behind the stage in the same tab, moving with the jam; the
characters stay on top and playable. Bashboard must list the arcade's address in its
`FRAME_ANCESTORS` too. The poster stays hidden until Bashboard says it is there; if it does not
answer within 5 seconds (blocked, down, out of reach), Mix & Bash turns itself off with a note.

## Run

```sh
npm ci
npm run build
BURROW_PASSWORD=choose-one npm start     # http://localhost:8080
```

| Variable | Default | |
|---|---|---|
| `BURROW_PASSWORD` | none, required | join password |
| `BURROW_DATA` | `data` (`/data` in the image) | where the world and the names are saved |
| `PORT`, `BURROW_HOST` | `8080`, all addresses | where to listen |
| `BURROW_SEED` | random | only for a new world |
| `BURROW_TRUSTED_PROXY` | none | address range of the gateway, such as `10.42.0.0/16` |
| `BURROW_VISUALS_URL` | none | Bashboard's address, for Backbeat's Visuals button |
| `BURROW_BACKBEAT_MINUTE` | 60 | seconds in a minute of a Backbeat compare round (tests only) |

`/health` and `/metrics` need no login and show counts only, no names.
`burrow_players` counts everybody on the server, `arcade_people{game="..."}` the people
in one game.

**Together:** the arcade's Backbeat is one shared band. Touch a character (sound, place, mode,
press) and it is yours: it shows your name to the others and only you can change it; **Let go**
gives it back. Free characters keep looping. **Solo** is your own: it changes only what your page plays, and works on
anyone's character. Tempo, play/stop and loading a save code are open to
everyone, and a line says who did it; a code fills only free characters and your own. Tempo and
play changes start on the next bar for everyone. A lost connection keeps its characters 30 s, so a
reload gets them back. Each page measures its distance to the server's clock (5 pings at the
start, then one every 10 s) and plays a press at the time the server gave it, 0.2 s ahead, so
friends far away hear the same beat. The stage lives in the server's memory: a restart empties it.

**Compare round:** with 2 or more people in Backbeat, anyone can **Start a round** of 2, 3 or 5
minutes. Everyone builds a mix alone on an empty stage at the band's tempo, and the band waits.
Then every mix with a sound plays for 4 bars, in a shuffled order and without names, at the same
time on every page. Then 30 s to vote (not for your own mix; it ends early when all have voted),
then the results: names, votes, the winner (a tie: all win) and each mix's save code. **Back to
the band**, or 20 s, brings the band back as it was. Whoever joins during a round watches and
votes; a lost connection keeps its mix; only the starter can cancel, while building.

## What is saved

- `world.burrow`: the Burrow world. Saved every 30 s if something changed, and at a normal
  stop. `world-<time>.burrow` are hourly copies, the newest 5. A damaged world stops the
  start: copy one of those over `world.burrow`.
- `names.json`: which name belongs to which browser, for all games. A damaged file stops the
  start: move it away. Names of Burrow players come back from the world; names that were
  used only in Short Fuse are free again.
- `world-before-arcade.burrow`: the world as it was before the names moved out of it.
- Backbeat's shared stage is not saved: copy its save code to keep a mix.

A player lost their browser data? `node dist/release-name.mjs <name>` (in the
image: `/nodejs/bin/node /app/release-name.mjs <name>`) frees the name. Position
and items stay.

Going back to an image from before the arcade works, but do not release names there: after
going forward again `names.json` counts. Release the name once more then.

A fault in a game closes that game and sends its people back to the game page; in Short
Fuse only the room with the fault. The server restarts by itself when a game is closed and
nobody plays.

## Add a game

1. `src/shared/room.ts`: add its id to `GAMES`.
2. `src/games/<id>/`: a class that implements `Room` (server) and a function `OpenView`
   (page, see `src/games/view.ts`).
3. Register them in `src/server/main.ts` and in `CARDS` in `src/client/lobby.ts`.

## Test

```sh
npm run check && npm test
npm run e2e      # real browsers
npm run load     # 8 simulated players in both games for 60 s
```

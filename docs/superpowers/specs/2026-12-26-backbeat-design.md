# Backbeat: a live jam game in the arcade

Status: for the owner's approval, 2026-12-26. "Backbeat" is a working name.

## Intent

The owner wants a music game in the style of Incredibox, made from our own parts: drop a
sound on a character and it loops in time with the others. On top of that comes a **band
stage**: each character stands at a spot the owner picks, like players in a band, and can be
played by hand on demand. A character that is not played by hand keeps looping by itself.

The first use is **jamming live**. Later, friends join over the VPN through the arcade to
**jam together** on one stage and to **build their own mixes on the same beat and compare
them**. The live mix can also drive **Bashboard**, so its visuals move with the jam.

## Goals

- Solo jam in the browser, no server needed, that always sounds in time.
- Band stage: drag characters to a spot. The spot changes how they sound (left/right = pan,
  front/back = louder and drier / softer with more room).
- Per character, three modes (the owner chose "both"): **Loop** (default, like Incredibox:
  plays by itself), **Hit** (each press plays the sound's short hit on the next beat; holding
  repeats it every beat, like an instrument) and **Gate** (the full loop plays only while the
  key is held, like a DJ dropping a part in and out). Mute and solo.
- Keys for live play, and pointer/touch for the same actions.
- A link to Bashboard: its visuals follow the jam's beats, bars and active roles.
- Later, in the arcade: a shared stage (everyone plays some characters) and a compare round
  (each builds a mix on the same beat, then everyone listens and votes).

## Not in this version

- Recording or exporting audio or video (Bashboard can record its own screen with sound later).
- Recorded sound packs, the player's own samples, a microphone.
- Saving mixes on the server, ranking lists, chat.
- Bashboard for friends: it sits behind the owner's login, so only the owner sees it.

## What would make it a failure

- It drifts off the beat, or the online version sounds off because of VPN delay.
- It looks or sounds like Incredibox: their characters, art, sounds, name or look. Only the
  idea of "sounds on characters that loop" is taken.
- Adding it breaks Burrow or Short Fuse, or loses the Burrow world.

## Approaches considered

1. **A third game in the Burrow arcade, TypeScript + Web Audio (chosen by the owner).** Solo
   runs in the page; online reuses the arcade's server, login, VPN port and deploy. Cost: the
   arcade repo grows and the games share one deploy.
2. Its own repo and server. Fully separate, but rebuilds login and hosting and needs another
   port in the friends' VPN rule.
3. Godot, like the campus game. Feels more like an app, but web-export audio timing is
   weaker, friends need a download or a heavy page, and the Bashboard link is harder.

## What a player sees

```
 ┌──────────────────────────── stage (drag characters anywhere) ───────────────────────────┐
 │        [Drums A]        [Drums B]                    back row: softer, more room         │
 │   [Bass]                         [Chords]                                               │
 │            [Voice 1]       [Voice 2]       [Lead]    front row: louder, drier            │
 └──────────────────────────────────────────────────────────────────────────────────────────┘
  bar 3 of 4  ●○○○   tempo 100      [Loop|Hit|Gate] [Mute] [Solo] on the selected character
  ┌ sound tray: Beats ▸ ■ ■ ■ ■ ■   Bass ▸ ■ ■ ■ ■ ■   Chords ▸ ■ ■ ■ ■ ■   Voices ▸ ■ ■ ■ ■ ■ ┐
```

- 8 characters, each empty until a sound is dropped on it (drag from the tray, or select a
  character and tap a sound). Dropping another sound replaces it; dragging it off empties it.
- 20 sounds in 4 roles (beats, bass, chords, voices), 5 each. Each sound has a loop (2 bars
  of 4/4) and a matching hit (one short sound: drum hit, bass note, chord stab, vocal "hey").
- Changes and Gate starts take effect on the next bar (a Gate stops on the next beat after the
  key is let go, so a part can be dropped out quickly); Hits land on the next beat. A small beat light
  shows when that will be.
- Keys: `1`–`8` select a character; `Q W E R T Y U I` play the 8 characters (Hit or Gate),
  or toggle Loop ones on/off; `Tab` cycles the selected character's mode; `M` mute, `S` solo,
  `Space` stop/start all.
- A secret bonus: certain sets of sounds together unlock a short extra part (like Incredibox's
  bonuses, with our own content). Builder may defer it to a later PR.

## How it works

**Code.** A new folder `src/games/backbeat/` with a `Room` and a `View`, added to `GAMES`.
Rules shared by browser and server (no DOM, sockets or audio there): the stage state, what a
message may change, and the beat math (which bar and beat a time falls on, the next bar or
beat after a time). Audio and drawing stay in the browser part.

**Sounds.** Every sound is made in code with Web Audio when the page loads (drums, bass,
pads, plucks, voice-like formant synths), rendered once into buffers with an
`OfflineAudioContext`. All original, no files, nothing to license.

**Timing.** One clock: the session's start time and tempo. A look-ahead scheduler (a timer
every ~25 ms that books sounds ~100 ms ahead on the `AudioContext` clock) plays loops from
bar boundaries, so nothing drifts. Tempo is fixed per session (default 100, range 70–140).

**Band stage.** A character's spot is stored as x, y on the stage. x sets the pan, y sets
volume and a send to one shared reverb. Positions are part of the stage state, so they travel
online too.

**Solo.** Like Burrow's `?solo`: the room runs in the page. `soloLink` today only knows
Burrow and must learn to open any game.

**Online, shared stage (later).** One room per session, up to the arcade's 8 people. The
server owns the stage state and the clock. Browsers learn the offset to the server clock with
a few pings, then schedule on server time. A player claims a character before playing it; a
claim is freed when they leave. A Hit or Gate press goes to the server, which picks the next beat
at least 200 ms ahead and tells everyone, so every player hears it at the same beat. The
player who pressed hears it on that same beat (no instant local sound), so all sound the same.

**Online, compare round (later, after the shared stage).** The host picks a tempo and starts
a round of N minutes (default 3). Each player builds a private mix on that tempo. At the end,
the server plays each mix to everybody for 8 bars, one after another, then everyone votes for
one that is not theirs. Mixes live only in the room's memory.

**Saving.** A mix (sounds, positions, modes, tempo) fits in a short code kept in the browser,
and can be pasted to load it. No server storage.

**Bashboard link.** A "Visuals" button opens Bashboard's `/embed` in a second window or a
panel. The game sends it messages with `postMessage`: the beat and bar on each beat, the
section on change, and ~30 times a second each role's loudness. Bashboard gets a new "live
game" source that takes these instead of audio analysis, accepting messages only from the
arcade's addresses; its `FRAME_ANCESTORS` must allow the arcade host for the panel form. This
is a change in the Bashboard repo and its deployment, done in its own PR (worktree; others
have unfinished work in the Bashboard checkout).

## Rules from the arcade

`PROTOCOL` + 1 when messages change. No `crypto.subtle`, clipboard or service worker (plain
`http://` must work). Original art and names only. Tests first;
`npm run check && npm test && npm run e2e` before a PR. A fault in a Backbeat room closes that
room only.

## Build order (one PR each)

1. Solo jam: sounds, scheduler, 8 characters, tray, Loop mode, mute/solo, keys, save code.
   The owner tries it.
2. Band stage: drag to positions (pan/room), Hit and Gate modes with their hits.
3. Bashboard link (Bashboard repo PR + small Backbeat side).
4. Online shared stage in the arcade, then a test with a friend over the VPN.
5. Compare round with voting.

## How we know it works

- Beat math as unit tests: next bar/beat for times around boundaries, tempo changes between
  sessions, a Hit lands on the correct beat, a Gate starts on a bar and stops on a beat.
- The scheduler books the right sound times over a simulated 10 minutes with a jittery timer
  (no drift, no gaps, no doubles).
- e2e: solo page loads, drop a sound, it plays (audio clock moves, sound booked on a bar).
- Online: two browsers with 150 ms extra delay get the same beat number for a Hit,
  and the same stage after a reconnect.
- The arcade's load test still passes with a Backbeat room open.
- By ear: the owner jams 10 minutes solo, and later with a friend over the VPN.

## My calls, easy to change

- Name "Backbeat"; 8 characters; 20 sounds in 4 roles; 2-bar loops; tempo 100.
- Keys as above; changes and Gate starts on the next bar, Gate stops and Hits on the next beat; 200 ms online margin.
- What a spot does (pan + loudness/room); the look of the characters (simple shapes, a colour
  per role, they bob and light up when playing).
- Compare round: 3 minutes, 8 bars each, one vote, no voting for yourself.
- Bashboard gets events, not the audio itself.

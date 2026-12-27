# Backbeat compare round (step 5)

Adds to `2026-12-26-backbeat-design.md` ("Compare round") and `2026-12-27-backbeat-online-design.md`.
Draft for the owner's review.

**Intent:** friends in the arcade each build a mix in the same time, then listen to all of them
and vote for the best one. For fun: no scores kept, no ranking.

## Decided (owner)
- Approach A: everyone builds alone on a private stage, then the mixes are compared (not teams
  taking turns on the shared band).
- In the arcade, on its server and clock, like the shared stage.

## Approaches considered
- **A. Build alone, then compare** (picked): clearest "who made the best mix", fits voting, works
  with 2 players.
- B. Teams on the shared band, taking turns: more of a jam, but needs 4 players and turns mean
  waiting.

## How a round goes
1. **Start.** Anyone presses **Start a round** and picks a length: 2, 3 (default) or 5 minutes.
   It needs at least 2 people in Backbeat. Everyone sees "ana started a round".
2. **Build.** Each player gets an empty private stage at the band's tempo; the tempo is fixed for
   the round. Everything works as in solo (sounds, places, modes, mute, solo, presses), but only
   you hear your mix. A timer counts down; the last 10 s show big. The shared band pauses and
   comes back as it was after the round.
3. **Listen.** When the time is up, the mixes play one after another for everyone, at the same
   time on every page: 4 bars each, in a shuffled order, without names ("Mix 1 of 3"). Empty
   mixes are left out. Only loops play: Hit and Gate presses are not recorded.
4. **Vote.** Everyone in the round votes for one mix, not their own: 30 s, or less when all have
   voted. A button plays a mix again on your page only.
5. **Results.** Names, votes and the winner (a tie: all of them win). Every mix shows its save
   code, so a good one can be kept or loaded onto the shared band. **Back to the band** for
   everyone after 20 s or when anyone presses it.

## My calls (please check)
1. **Who is in:** the people in Backbeat when the round starts. Someone who comes in during the
   round watches: they hear the listening and can vote, but do not build.
2. **Lost connection:** the mix stays and is compared. A player back within the round keeps
   building it; one who left on purpose is out, and their mix is still played if it has a sound.
3. **Cancel:** the player who started the round can cancel it while building; everyone goes back
   to the band and the mixes are lost (each page keeps its own save code on screen).
4. **Fair play:** the server owns every private stage and only sends a mix to others at Listen,
   so nobody can peek. Votes are counted on the server; one per player.
5. **Mix & Bash and Visuals** follow what your page plays: your mix while building, the mix
   playing during Listen.
6. `PROTOCOL` 5 → 6 (messages change).

## Not in it
- Recording Hit and Gate presses for playback.
- Scores across rounds, a ranking, or saving results.
- Bots, themes or rules for a round ("only drums").
- More than one round at a time.

## Test
- Unit: the round's steps and timers on an injected clock; votes (not own, one each, ties);
  joiner watches; lost and returning builder; cancel only by the starter.
- e2e: two browsers build different mixes, both hear the same mix at the same time in Listen,
  vote, and see the same winner; the shared band is back unchanged after.

# Arcade: one home for our own games

Status: draft, 2026-12-16. The owner chose approach 1; the rest waits for approval.

## Intent

The owner wants to pick what to play in one place, instead of one service per game. Friends
on the VPN open one address, enter one password, and choose a game. The first two games are
Burrow (exists) and a bomber game (new).

## Goals

- One address, one join password, one name per player for all our own games.
- A page that shows the games, and who is playing what right now.
- A bomber game for 2 to 4 friends, playable over a VPN.
- Adding a third game later means adding one folder, not a new service.

## Not in this version

- Starting and stopping servers. Idle games cost almost nothing (Burrow: 27 MB).
- Luanti and RomM inside the arcade. The page only explains how to join Luanti. RomM is not
  shown, because friends cannot log in there.
- Bots, ranking lists, chat, phone controls.

## What would make it a failure

- The Burrow world, or a player's items or name, is lost in the change.
- A fault in one game stops the others.
- Bombs feel unfair with VPN delay.

## Approaches considered

1. **One server with all our games (chosen by the owner).** One port in the VPN rule, one
   login. Cost: an update of one game briefly disconnects everybody.
2. A page with links to separate services. Quickest, but every game keeps its own login and port.
3. Start and stop buttons. Saves about 1 GB at best, works against ArgoCD, adds waiting.

## What a player sees

1. The join form, as today.
2. The game page: one card per game, with the names of the people in it and a Play button.
3. The game. A menu button leads back to the game page without a new login.

After a reconnect, the player returns to the game they were in.

## How it works

- Same repository, server process, image, port and volume as Burrow today. Both addresses
  keep working. No new homelab service.
- Code: `src/games/burrow/`, `src/games/bomber/`, and a common part for joining, connections
  and the game page. Each game has the same small interface: join, leave, input, step.
- Burrow always runs, because it has a saved world. A bomber room exists only while somebody
  is in it.
- A fault in a bomber room closes that room with a message. Burrow goes on.
- Limit: 8 players on the server in all, as today.
- **Names move out of the Burrow world** into their own file, saved in the same careful way.
  The first start copies the existing names and keys. Before that, the server keeps an
  untouched copy of the old world file that the hourly copies never delete.
- The old page gets "Burrow was updated. Reload the page."

## The bomber game, first version

- Own name and art. Nothing from existing bomber games except the idea.
- One screen, 15 x 13 cells, fixed pillars, breakable blocks in random places.
- Move with A D W S or the arrow keys, Space drops a bomb.
- A bomb explodes after 2.5 s in a cross. It breaks blocks, sets off other bombs, and knocks
  out players.
- Power-ups from broken blocks: one more bomb, longer blast, faster walking.
- A round takes at most 2 minutes. In the last 30 s the walls close in, so that it always
  ends. First to 3 round wins takes the match.
- 2 to 4 players in a room. A round starts when everybody in the room is ready. Who comes in
  during a round watches until the next one. If a room is full, a new one opens.
- Who loses the connection during a round has 5 s to come back, standing still.

**Delay:** the server decides everything. Your own walking shows at once, as in Burrow. Your
bomb shows at once too, and the 2.5 s fuse hides the delay. An explosion hits where the
server sees you, so a player with more delay must leave slightly earlier. Nobody is knocked
out by something that their own screen did not show yet: the blast starts to hurt 150 ms
after it appears on the server.

## Build order

1. The arcade with only Burrow in it, including the move of the names. Tested on a copy of a
   real save.
2. The bomber game on this PC, with two windows. The owner tries it.
3. Live on the homelab, then with a friend over the VPN.

Before step 3 goes live, Burrow's own restart test and VPN test must be done.

## How we know it works

- A world saved by today's version loads with the same blocks, items and names, and old
  browsers keep their names.
- Two browsers: one in Burrow, one in the bomber game, and both can switch.
- A forced fault in a bomber room leaves a Burrow player connected.
- Bomber rules as unit tests: chain explosions, two players out at the same time (a draw),
  closing walls, leaving in the middle of a round.
- 8 simulated players in both games with 150 ms delay for 60 s, with the limits of today's
  load test.

## My calls, easy to change

- Working names "Arcade" and "Short Fuse".
- All the numbers in the bomber game.
- The repository keeps the name Burrow.

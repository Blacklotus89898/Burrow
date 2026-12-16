# Burrow v1: design

Status: waiting for approval (2026-12-16). "Burrow" is a working name.

## Intent

A 2D digging and building game, in the spirit of Terraria, that the owner can play
with friends. It runs in the browser, and one server on the homelab keeps the shared
world. Friends join over the VPN by opening a link. It starts small and grows one
feature at a time.

Decided by the owner:
- their own browser game with its own server, not a client for real Terraria servers
- v1 is digging, building, 2 to 4 players and a saved world
- crafting, enemies and bosses come later, one at a time
- a TypeScript web game (approach A below)

Everything else here is the author's proposal, open to correction.

## Goals for v1

1. Open the link, type a name and the join password, and be in the world in a few seconds.
2. Run, jump, dig and place blocks. It feels immediate, also over the VPN.
3. 2 to 4 people see each other move and see each other's changes.
4. The world and each player's blocks and position survive a server restart.
5. Adding a block type means adding one entry to a list and one picture.

## Not in v1

Crafting, tools, enemies, health, combat, bosses, chat, sound, day and night, flowing
water, several worlds, mods, public internet access.

Phone: the page opens and shows the world, but touch controls come in v1.1.

## What would make it a failure

- Lost or damaged world after a crash or update.
- Digging that feels slow or jumps back during normal play.
- A friend's VPN access reaching anything else in the homelab.
- Use of Terraria's name, art, sound or music.

## Approaches considered

| | Trade-off | Result |
|---|---|---|
| **A. TypeScript in browser and server** | Small download; movement and block rules written once and used on both sides; easy to test and ship like the other services. No visual editor. | **Picked by the owner** |
| B. Godot web export + Godot server | Editor the owner knows; larger download, riskier on iPhone, heavier to run and test. | Not picked |
| RomM ROM | Cannot have a shared online world. | Ruled out |

## What a player sees

```
 Burrow                         players: Steve, Alex
        ☁             ☁
   Steve       Alex
     o           o
 ▓▓▓▓▓▓__▓▓▓▓▓♣▓▓▓▓▓      grass, trees
 ▒▒▒▒▒▒  ▒▒▒▒▒▒▒▒▒▒▒      dirt
 ░░░●░░    ░░░░●●░░░      stone and ores
 ░░░░░  cave   ░░░░░
 ███████████████████      bottom, cannot be dug
 [1 dirt 42][2 stone 17][3 wood 8][4 ...]   hotbar
```

- **Move:** A/D or left/right arrows. **Jump:** Space, W or up.
- **Dig:** hold left mouse button on a block. Harder blocks take longer.
- **Place:** right mouse button, uses the selected hotbar block.
- **Select:** keys 1 to 8 or the mouse wheel.
- **Reach:** 5 blocks from the player.
- A dug block goes straight into the player's inventory (8 slots, 999 each). With a full
  inventory the block is still dug, and the item is lost.
- Blocks must touch another block or a back wall, and cannot be placed inside a player.
- Falling does no damage.
- Connection lost: a clear message, and automatic reconnect.

## The world

- 2048 blocks wide, 512 high. Generated once from a seed: hills, trees, caves, and ores
  that get rarer and better with depth.
- v1 blocks: grass, dirt, stone, sand, wood, leaves, plank, torch, coal, iron, gold,
  bedrock. Plank and torch are given to new players in a small starting set, because
  crafting does not exist yet.
- Two layers: blocks, and a back wall that cannot be changed in v1.
- Darkness underground, with light from the surface and torches. Computed in the browser.
- Sand does not fall in v1.

## How it works

**One repo, three parts:** `shared` (block list, movement, messages), `server`, `client`.

- **The server decides.** Browsers send inputs ("move right", "dig at x,y"). The server
  checks reach, dig time and inventory, applies the change and tells everyone. The server
  runs at 20 steps per second. This is what makes fighting possible later without a rewrite.
- **The browser predicts.** It runs the same movement code at once, so your own player
  reacts immediately, and corrects itself when the server disagrees. Other players are
  drawn slightly in the past so that they move smoothly.
- **Connection:** one WebSocket. The world is sent in 32x32 chunks near the player.
- **Version check:** after an update, an old page is told to reload.
- **Drawing:** HTML canvas. Original 16x16 pixel art made for this game.

## Joining and players

- A single **join password**, shared with friends, stored as a SealedSecret.
- The first time a name is used, the server gives that browser a random key, and only that
  key can use the name again. The server stores only a hash of it.
- Another browser or a cleared browser needs the owner to release the name with a small
  command on the server.
- Names: 3 to 16 letters, digits, `-` or `_`; upper and lower case count as the same name.
- The same player connecting twice: the new connection replaces the old one.
- At most 8 players at once. Wrong passwords are slowed down per address.
- All messages are checked for size, shape and rate. A bad message closes that connection
  and never stops the server.

## Saving

- The server saves every 30 seconds if something changed, and when it stops.
- It writes a new file first, then swaps it in, so a crash cannot leave half a file.
- It keeps the last 5 hourly copies on the same disk. These protect against a bad save,
  not against losing the disk.
- If the newest save cannot be read, the server refuses to start and says so. It never
  silently replaces a world with a new one.
- The save file has a version number, so that later features can upgrade old worlds.
- A crash can lose at most the last 30 seconds.

## Running it on the homelab

- Own public GitHub repo, with CI and an image tagged by commit, like Paste.
- Homelab repo: `services/burrow/` and `apps/burrow/`, one pod, one 2 GB volume, `Recreate`
  rollout, `/health` and `/metrics` (players, step time, last save). Target memory: under
  256 MB.
- **Two ways in, same game and same join password:**
  - Owner: `https://burrow.lab.home` through the gateway.
  - Friends: a separate port on the worker (192.168.0.108). Their VPN profile allows only
    this port and Luanti's, so they never reach the gateway or other services. It is plain
    HTTP, but the VPN encrypts the traffic as far as the homelab. The game must therefore
    not use browser features that need HTTPS.
- The owner sets the VPN rule on CT 109 before a friend receives a profile.

## Build order

Each step ends with something that runs.

1. **Alone, on this PC:** world, movement, dig, place.
2. **Together:** server in charge, several players, joining.
3. **Safe:** saving, restart, reconnect, message limits.
4. **Live:** image, homelab deployment, monitoring, docs.

Pushing to GitHub, opening pull requests and merging are each confirmed with the owner.

## How we know it works

- Automatic tests for movement, digging rules, inventory, world generation, and save and load.
- A test that stops the server in the middle of saving and loads the world again.
- A test with two real browsers: one digs, the other sees it; then the server restarts and
  the change is still there.
- A test with 4 simulated players and 150 ms delay: the server stays at 20 steps per second.
- Last check by people: the owner and one friend play for 15 minutes over the VPN.

## After v1, one at a time

1. Touch controls for phones (v1.1)
2. Crafting and tools
3. Health, first enemy and sword; day and night
4. Chests, more enemies, deeper areas
5. First boss

Each one gets its own short design.

## Left to the builder

Libraries for serving and testing, message encoding, save file format, exact movement
speeds and dig times, cave shapes, art details, and the port number.

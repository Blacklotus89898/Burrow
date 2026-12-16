# AGENTS.md - Burrow and the arcade

Read `README.md`, then `docs/superpowers/specs/` for the design and why.

- One server, several games. `src/shared/hub.ts` knows who is in which game and passes
  messages on; a game implements `Room` (`src/shared/room.ts`) and `View` (`src/games/view.ts`).
  A game never touches sockets, names or another game.
- `src/shared/` and the rules of a game run in the browser and on the server: no sockets,
  files or DOM there. The server is the only authority; the browser predicts with the same
  rules (`applyInput` in Burrow, `Round.act` in Short Fuse).
- Block numbers (`B` in `src/games/burrow/blocks.ts`) are saved in worlds: add at the end,
  never reorder.
- `names.json` decides who owns a name. The world still holds the key hashes, so that the
  version from before the arcade can read it. Never delete `world-before-arcade.burrow`.
- Not to be renamed, the Homelab repo uses them: `BURROW_*`, `/health`, the `burrow_*`
  metrics, `world.burrow`, `release-name.mjs`, the image name.
- A changed message format needs `PROTOCOL` + 1. A changed save format needs `VERSION` + 1
  and code that reads the old one.
- The page must work on plain `http://`: no `crypto.subtle`, clipboard or service worker.
- Never log the join password. Original art and names only.
- Write the test first. Before a pull request: `npm run check && npm test && npm run e2e`.
- The image runs read-only as user 65532 and writes only to `/data`. Deployment lives in
  the Homelab repo.

# AGENTS.md - Burrow

Read `README.md`, then `docs/superpowers/specs/` for the design and why.

- `src/shared/` runs in the browser and on the server: no sockets, files or DOM there.
  `Game` is the only authority; the browser predicts with the same `applyInput`.
- Block numbers (`B` in `blocks.ts`) are saved in worlds: add at the end, never reorder.
- A changed message format needs `PROTOCOL` + 1. A changed save format needs `VERSION` + 1
  and code that reads the old one.
- The page must work on plain `http://`: no `crypto.subtle`, clipboard or service worker.
- Never log the join password. Original art and names only.
- Write the test first. Before a pull request: `npm run check && npm test && npm run e2e`.
- The image runs read-only as user 65532 and writes only to `/data`. Deployment lives in
  the Homelab repo.

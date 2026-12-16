# Burrow

A 2D digging and building game that you play in the browser with up to 8
friends. One shared world, saved on the server. All art is drawn by the code.

## Play

Open the page, choose a name, enter the join password. A name belongs to the
browser that used it first. `/?solo=42` plays alone, without saving.

| Key | |
|---|---|
| A D | move |
| Space | jump |
| left mouse | dig |
| right mouse | place |
| 1-8 | choose a block |

## Run

```sh
npm ci
npm run build
BURROW_PASSWORD=choose-one npm start     # http://localhost:8080
```

| Variable | Default | |
|---|---|---|
| `BURROW_PASSWORD` | none, required | join password |
| `BURROW_DATA` | `data` (`/data` in the image) | where the world is saved |
| `PORT`, `BURROW_HOST` | `8080`, all addresses | where to listen |
| `BURROW_SEED` | random | only for a new world |
| `BURROW_TRUSTED_PROXY` | none | address range of the gateway, such as `10.42.0.0/16` |

`/health` and `/metrics` need no login and show counts only, no names.

## The saved world

Saved every 30 s if something changed, and at a normal stop. `world-<time>.burrow`
are hourly copies, the newest 5. A damaged world stops the start: copy one of
those over `world.burrow`.

A player lost their browser data? `node dist/release-name.mjs <name>` (in the
image: `/nodejs/bin/node /app/release-name.mjs <name>`) frees the name. Position
and items stay.

## Test

```sh
npm run check && npm test
npm run e2e      # two real browsers
npm run load     # 8 simulated players for 60 s
```

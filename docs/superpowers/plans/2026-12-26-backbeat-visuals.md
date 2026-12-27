# Backbeat → Bashboard Visuals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Visuals" button in Backbeat opens Bashboard in a second window, and Bashboard's
visuals follow the jam's beats, bars and the loudness of each role.

**Architecture:** Two PRs, one per repo:
- **Bashboard PR** (worktree `~/dev/Bashboard-live`, branch `feat/live-game`): a new "game" source
  that builds a live track from messages instead of the microphone.
- **Burrow PR** (branch `feat/backbeat-visuals`): Backbeat measures each role's loudness and posts
  one message to that window about 30 times a second.

The address of each side comes from settings, never from code: `GAME_ORIGINS` on Bashboard,
`BURROW_VISUALS_URL` on Burrow. Nothing is shown when the setting is empty.

**Ledger:** `task-start`/`task-done` run from the Burrow checkout (its `.superpowers/` is
git-ignored). In the Bashboard worktree, never `git add -A`; add named files only.

**Tech Stack:** Bashboard is plain JS with a Python stdlib server, `node --test` and Playwright
`smoke.py`. Burrow is TypeScript, Web Audio, Vitest and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-backbeat-design.md` ("Bashboard link" section,
build step 3).

## Global Constraints

- Messages are accepted **only from the arcade's addresses** (spec), checked by `event.origin`
  against `GAME_ORIGINS` (space-separated). Empty means no game source at all.
- Burrow posts with an exact target origin (the origin of `BURROW_VISUALS_URL`), never `'*'`.
- Message shape, version 1, one kind only:
  `{type:'backbeat', v:1, playing:boolean, bpm:number, beat:number, at:number, level:{beats,bass,chords,voices}}`
  - `beat` is the whole beat index since the clock start; `at` is the fraction 0-1 into that beat.
  - Levels are 0-1.
  - Bashboard derives bars itself (4 beats).
- Bashboard rules: no outside requests (its CSP and `test_nothing_comes_from_elsewhere`); the mic
  stays as it is; `app.js` is one block, so debug hooks go inside it.
- Burrow rules: `PROTOCOL` is unchanged (no server message changes); plain `http://` must work;
  `npm run check && npm test && npm run e2e` before the PR.
- Original names only. The source is called "Backbeat" on the Bashboard side.

## Rulings made while planning (the owner may overturn them)

- **Bashboard's `/embed` needs no login** (only `/login` and `/api/edit*` do, Homelab
  `authz.yaml`), so the window opens straight onto it and keeps its link to the game.
- **A second window only, no panel.** A panel would need Burrow's CSP to allow framing Bashboard,
  Bashboard's `FRAME_ANCESTORS` to allow Burrow, and Bashboard's login to work inside a frame. The
  window needs none of that. Cost if wrong: one more small PR later for the panel.
- **One message ~30/s, carrying everything.** The spec's "beat on each beat, section on change"
  becomes fields in that message: losing one message then loses nothing. Backbeat has no
  sections, so none are sent.
- **Roles become spectrum bands** so every existing Bashboard part reacts without changes:
  - beats → low thump and high hiss;
  - bass → low bins;
  - chords → middle bins;
  - voices → upper-middle bins.

  Drum hits (`T.hits`) come from beats loudness rising on a beat.

## Review Focus

1. A message from any other origin, or one that is malformed (missing fields, NaN, huge numbers,
   strings), changes nothing on Bashboard.
2. The game window closes or the game stops sending: within 3 s Bashboard says so and goes back
   to the song it had; Burrow stops posting to a closed window.
3. The owner opens Visuals before starting the sound, or twice: there is still one window, and
   messages begin when the sound starts.
4. A tempo change or stop/start in Backbeat keeps Bashboard's beat lights in step: beats come from
   the message, not from guessing.
5. With no `BURROW_VISUALS_URL` there is no button. With no `GAME_ORIGINS`, Bashboard ignores
   every message.

---

## Bashboard PR (worktree `C:\Users\songy\dev\Bashboard-live`, branch `feat/live-game`)

### Task 1: The server tells the page which origins may send

**Files:**
- Modify: `bashboard/server.py` (env near `FRAMES`, page replace in the `/` and `/embed` route)
- Test: `tests/test_server.py`

**Interfaces:**
- Produces: the served page contains `<meta name="game-origins" content="<GAME_ORIGINS>">` right
  after `<head>`. The content is HTML-escaped and each origin must match
  `^https?://[A-Za-z0-9.-]+(:\d+)?$`; invalid entries are dropped.

- [ ] **Step 1:** Add the test `test_game_origins`. With `GAME_ORIGINS="https://a.example http://b:5199 javascript:x"`:
  - `/embed` contains `content="https://a.example http://b:5199"`.
  - Without the variable, the meta tag is `content=""`.
- [ ] **Step 2:** Run `python -m unittest tests.test_server -v`. Expected: the new test FAILS.
- [ ] **Step 3:** Implement `GAME_ORIGINS` (parsed once at start) and the meta insertion for both
  pages.
- [ ] **Step 4:** Run `python -m unittest tests.test_server -v`. Expected: all PASS.
- [ ] **Step 5:** Commit `feat: GAME_ORIGINS setting tells the page who may send live game data`.

### Task 2: The game track (pure functions)

**Files:**
- Create: `web/game.js`, a classic script loaded before `app.js`, added to `STATIC` and
  `index.html`.
- Test: `tests/game.test.mjs`, loaded with `vm` like `tests/audio.test.mjs`.

**Interfaces:**
- Consumes: `frames`, `FPS`, `BINS`, `fluxAt` from `audio.js` (globals).
- Produces:
  - `readGame(d) -> {playing, bpm, beat, at, level:{beats,bass,chords,voices}} | null`
    - Returns null unless `type==='backbeat' && v===1`.
    - `bpm` must be finite, 40-240; `beat` an integer in `[-1e6, 1e7]`; `at` 0-1.
    - Levels are clamped to 0-1 (NaN becomes 0).
  - `gameTrack() -> track`: same shape as `liveTrack()` (600 s of frames), with `name:'Backbeat'`,
    `game:true`, `live:true`, `exact:false` (as the live track: no piano version).
  - `gameFrame(T, f, m, prev)` writes frame `f`: `spec` bands from the levels (bins
    `0-9` beats+bass, `10-24` bass, `25-44` chords, `45-59` voices, `60-69` beats hiss), `rms`
    = the mean of the levels, and `flux` via `fluxAt`.
    - When `m.beat !== prev?.beat`, it pushes `f` to `T.beats`, and every `beat % 4 === 0` to
      `T.bars`.
    - It pushes `f` to `T.hits.kick` when the beats level is above 0.3 on a new beat.
    - It sets `T.bpm = m.bpm`. When `!m.playing` the levels are treated as 0.
    - Like `liveTick`, it keeps beats placed up to 3 s ahead (from `bpm` and `at`, exact here)
      so parts that look ahead keep time. On a new real beat it replaces the guessed ones.
- [ ] **Step 1:** Write these tests:
  - `readGame` refuses: a wrong type, `v:2`, `bpm:NaN`, `bpm:1000`, `beat:1.5`, `at:2`, a string
    `level`. It accepts a good message and clamps `level.bass:5` to 1.
  - `gameFrame` on beats 0..8 at 100 bpm gives 9 `T.beats` and 3 `T.bars`.
  - With chords only at 1, bins 25-44 are above the others.
  - `playing:false` gives `rms` 0.
- [ ] **Step 2:** Run `node --test tests/`. Expected: game tests FAIL (no `web/game.js`).
- [ ] **Step 3:** Implement `web/game.js`, add it to `STATIC` and to `index.html` after
  `audio.js`.
- [ ] **Step 4:** Run `node --test tests/game.test.mjs tests/audio.test.mjs && python -m unittest discover -s tests`.
  Expected: PASS.
- [ ] **Step 5:** Commit `feat: game track built from Backbeat messages`.

### Task 3: The page listens, switches, and falls back

**Files:**
- Modify: `web/app.js`: next to the live mic code. Reuse `live`'s `prev` idea with a new
  `game` state, and leave `liveTick` alone.
- Modify: `tests/smoke.py`: a game pass. `docs/adr/0003-live-game-source.md` (new, short),
  README (a "Live from Backbeat" section).

**Interfaces:**
- Consumes: `readGame`, `gameTrack`, `gameFrame` (Task 2), and the meta tag (Task 1).
- **Bashboard's clock follows the mic variable, not the track.** `now()` (app.js:168) returns
  `(performance.now()-live.t0)/1000` only when `live` (the mic) is set. Every bare `live` in
  `app.js` gets a decision for `game`:
  - `now`, `halt` and the Play button get the same branch as the mic. Play/Stop stops following.
  - `useSound`, seek, MIDI and the piano are off while following, as with the mic.
  - A recording while following records the screen without sound. There is no mic track, and
    Backbeat's sound stays in its own window: a ruling.
  - The switch sets `idle=false; pos=0` as `liveReset` does.
- Produces:
  - `window.addEventListener('message', ...)` drops a message unless `e.origin` is in the meta
    list.
    - The first valid message, when not recording and the mic is off: `halt()`, keep `prev=T`,
      `T=gameTrack()`, `makeCuts()`, then say "Following Backbeat."
    - Later messages are stored as `game.last` with the time they arrived.
  - `gameTick()` is called in `loop()` beside `liveTick()`. It writes frames up to now from
    `game.last`, filling skipped frames like `liveTick`. After 600 s it starts over.
  - No message for 3 s: go back to `prev` and say "Backbeat stopped sending."
  - Starting the mic while following: the mic wins (`stopGame(false)` first).
  - A debug hook `game` (inside the block) returns `{on, name: T.name, beats: T.beats.length, t: now()}`.
- [ ] **Step 1:** Write the smoke pass (it fails first):
  - Start the server with `GAME_ORIGINS` = its own origin. Open `/embed`.
  - `window.postMessage` 2 s of messages at 30/s, 100 bpm, from the page itself.
  - Expect `T.name==='Backbeat'`, `beats>=3`, and that the time moves (two reads of the
    debug hook's `t`, 0.5 s apart, differ by more than 0.3). Evaluate needs `bypass_csp`.
  - A message posted with the origin not listed (server restarted with empty `GAME_ORIGINS`)
    leaves `T.name` unchanged.
  - Stopping the messages: after 3.5 s `name` is back.
- [ ] **Step 2:** Run `python tests/smoke.py`. Expected: the game pass FAILS. smoke.py takes no
  arguments; run it whole.
- [ ] **Step 3:** Implement it in `app.js`, then write ADR 0003 and the README section.
- [ ] **Step 4:** Run CI's commands: `python -m unittest discover -s tests -v`, `node --check` on
  each `web/*.js`, `node --test tests/audio.test.mjs tests/themes.test.mjs tests/game.test.mjs`,
  `python tests/smoke.py`, `python tests/visual.py`. Add `game.test.mjs` to `ci.yaml`.
  Expected: all PASS, and visual unchanged (no game in the visual grid).
- [ ] **Step 5:** Commit `feat: follow Backbeat live (game source, ADR 0003)`.

## Burrow PR (branch `feat/backbeat-visuals`)

### Task 4: Messages and role levels

**Files:**
- Create: `src/games/backbeat/visuals.ts` (pure).
- Modify: `src/games/backbeat/audio.ts`: an `AnalyserNode` per slot tapped after the slot's
  input gain; `levels(): Record<Role, number>`.
- Test: `test/backbeat-visuals.test.ts`.

**Interfaces:**
- Consumes: `Clock`, `beatLength` from `beat.ts`; `ROLES`/`Role` from `sounds.ts`.
- Produces:
  - `visualMsg(c: Clock | null, playing: boolean, now: number, level: Record<Role, number>): VisualMsg`.
    - With no clock or not playing, it returns `playing:false, beat:0, at:0`.
    - Otherwise `beat = floor((now - c.start)/beatLength(bpm))` and `at` = the fraction.
    - Levels are clamped to 0-1, rounded to 2 places.
  - `Player.levels()`: the RMS of the last 1024 samples per slot. The role value is the max over
    its slots, times 3, clamped to 1.
  - `Player.clock()`: the current clock or null.
- [ ] **Step 1:** Write these tests:
  - At bpm 120 and start 10, now 11.25 gives `beat 2`, `at 0.5`.
  - Before the start, the beat is negative and `at` stays within 0-1.
  - `playing:false` zeroes beat and at.
  - A level of 7 becomes 1 and NaN becomes 0.
  - `type:'backbeat', v:1`.
- [ ] **Step 2:** Run `npx vitest run test/backbeat-visuals.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `visuals.ts` and the analysers/`levels()`/`clock()` in `audio.ts`.
- [ ] **Step 4:** Run `npm run check && npx vitest run test/backbeat-visuals.test.ts`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(backbeat): visual messages and role levels`.

### Task 5: The Visuals button

**Files:**
- Modify: `src/server/http.ts`: `GET /visuals` returns `{"url": <BURROW_VISUALS_URL or null>}`
  with no-cache, and `src/server/main.ts` passes the env through. Only an `http(s)` URL counts;
  anything else is null.
- Modify: `src/games/backbeat/view.ts`: on start, `fetch('/visuals')`; any failure (vite dev
  answers 404) means no button. A `?visuals=` URL in the page address works **only when
  `import.meta.env.DEV`**, for the e2e tests on vite. Production never opens a URL taken from
  its own address.
  - The button "Visuals" is shown only with a URL.
  - A click calls `window.open(url + '/embed', 'backbeat-visuals')`; the same name means one
    window.
  - A 33 ms timer posts `visualMsg(...)` with `targetOrigin = new URL(url).origin` while the
    window is open.
  - The timer stops when the window is closed or the view ends.
- Modify: `src/client/style.css` (button), `README.md` (Visuals + the two settings).
- Test: `test/server.test.ts` (`/visuals`), `test/e2e/backbeat.spec.ts`.
- [ ] **Step 1:** Write these tests:
  - Server: `/visuals` is `{url:null}` by default, and gives the URL when set. `javascript:x`
    gives null.
  - e2e: without `?visuals` there is no Visuals button.
  - e2e: with `?visuals=http://127.0.0.1:5199/fake`, stub `window.open` in `addInitScript`
    with a fake window that records `postMessage(msg, origin)`. After start, a click gives
    messages with `origin==='http://127.0.0.1:5199'`, `type==='backbeat'` and rising `beat`. A
    second click does not open a second fake window.
  - e2e: after the fake window's `closed=true`, posting stops.
- [ ] **Step 2:** Run `npx vitest run test/server.test.ts && npx playwright test test/e2e/backbeat.spec.ts`.
  Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the server route, the button, the timer, the CSS and the README.
- [ ] **Step 4:** Run `npm run check && npm test && npm run e2e && npm run load`. Expected: all PASS.
- [ ] **Step 5:** Commit `feat(backbeat): Visuals button sends the jam to Bashboard`.

### Task 6: PRs and deploy notes

- [ ] **Stop and ask the owner** (pushing to two repos is outside the step 3 "yup"). Then push
  both branches and open two PRs: Bashboard first, then Burrow, which links the Bashboard PR.
- [ ] After both merge (owner says), one Homelab PR:
  - Bump both images.
  - Add `GAME_ORIGINS=https://burrow.lab.blacklotus89898.ca http://burrow.lab.home` to Bashboard.
    The old name is listed in case it still serves the page rather than redirecting.
  - Add `BURROW_VISUALS_URL=https://bashboard.lab.blacklotus89898.ca` to Burrow.
- [ ] The owner tries it live (the login in the second window, then messages flowing). This
  cannot be tested locally because the login sits in front of Bashboard.

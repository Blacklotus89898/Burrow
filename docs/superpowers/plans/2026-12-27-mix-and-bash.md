# Mix & Bash Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Bashboard's poster as the moving background of Backbeat's stage, in one tab.

**Spec:** `docs/superpowers/specs/2026-12-27-mix-and-bash-design.md`

## Global Constraints

- Messages go only to Bashboard's exact origin.
- The frame never takes the pointer.
- `PROTOCOL` is unchanged.
- In the Bashboard repo there are no new files to serve and no outside requests.
- Bashboard work happens in a worktree, because others have unfinished work in its checkout.

## Review Focus

1. Dragging or pressing a character over the poster still works, and so does a drop inside the stage.
2. Toggling Mix & Bash many times leaves one frame and one sender, and no messages to a removed frame.
3. Visuals and Mix & Bash both on: both get messages; closing one leaves the other.
4. Without `BURROW_VISUALS_URL`: no button, and the CSP is unchanged.
5. `?bare` hides only the controls; the poster still fills the frame.

### Task 1: Bashboard `/embed?bare` (worktree `~/dev/Bashboard-live`, branch `feat/bare-embed`)

**Files:** `web/library.js` (adds class `bare` to `<html>` when `?bare`), `web/index.html` CSS,
`tests/smoke.py`, `README.md`.

- [ ] **Step 1 (test first):** in the smoke Backbeat pass, open `/embed?bare` and expect:
  - `.bar` and `#st` are not displayed;
  - the canvas is at least 90% of the window height.
- [ ] **Step 2:** run the smoke test. Expected: FAIL.
- [ ] **Step 3:** implement the class and the CSS.
- [ ] **Step 4:** run the CI commands. Expected: PASS.
- [ ] **Step 5:** commit `feat: /embed?bare shows only the poster`.

### Task 2: Arcade CSP allows framing Bashboard

**Files:** `src/server/http.ts`, `test/server.test.ts`.

- [ ] **Step 1:** test that:
  - without `visualsUrl` the CSP has no `frame-src`;
  - with `https://bash.example/x` it has `frame-src https://bash.example` and still
    `frame-ancestors 'none'`.
- [ ] **Step 2:** run the test. Expected: FAIL.
- [ ] **Step 3:** build the CSP from the origin.
- [ ] **Step 4:** run the test. Expected: PASS.
- [ ] **Step 5:** commit.

### Task 3: Mix & Bash button and frame

**Files:** `src/games/backbeat/view.ts`, `src/client/style.css`, `README.md`,
`test/e2e/backbeat.spec.ts`.

**Interfaces:**
- One sender timer posts to every live target: the popup while it is open, and the frame while
  it is in the page.
- The button has `aria-pressed`.
- The frame is `<iframe class="bb-poster" src="<url>/embed?bare" tabindex="-1" aria-hidden="true">`,
  the first child of `.bb-stage`.

- [ ] **Step 1:** e2e tests, with dev `?visuals=http://127.0.0.1:5199/fake`:
  - The button toggles one `.bb-poster` with that src and `pointer-events: none`.
  - A listener added in the frame (same origin under vite) receives `type:'backbeat'` messages.
  - Toggling 3 times leaves 0 or 1 frames.
  - A character drag over the poster still moves it.
  - Without `?visuals` there is no button.
- [ ] **Step 2:** run the e2e tests. Expected: the new ones FAIL.
- [ ] **Step 3:** implement it.
- [ ] **Step 4:** run `npm run check && npm test && npm run e2e && npm run load`. Expected: PASS.
- [ ] **Step 5:** commit.

### Task 4: PRs and deploy

- [ ] Push both, open both PRs, and merge after CI (the owner said "merge when you can").
- [ ] Homelab PR: bump both images, and add `https://burrow.lab.blacklotus89898.ca` to Bashboard's
  `FRAME_ANCESTORS`. Merge after CI.
- [ ] Check the live headers.

# Mix & Bash: the Bashboard poster behind Backbeat's stage

Approved by the owner 2026-12-27 ("One screen", then "yup" to this design).

**Intent:** play and watch in one tab. Visuals (a popup) stays for a second screen.

**Approaches:**
- **Poster behind the stage (chosen):** keeps the layout; reads as one thing.
- **Poster beside the stage:** smaller characters, cramped on a laptop.
- **Full-screen party view:** not picked.

**Design:**
- A **Mix & Bash** button, shown only when `BURROW_VISUALS_URL` is set, turns the stage background
  into Bashboard's `/embed?bare` in an iframe. Characters stay on top, draggable and playable.
  Clicking it again removes the frame.
- The frame ignores the pointer (`pointer-events: none`) and is hidden from screen readers.
- The same messages as Visuals go to the frame's window, at Bashboard's exact origin.
- **Bashboard `?bare`:** `/embed` without the song picker, status and buttons: only the poster.
- **Arcade CSP:** `frame-src` allows only the Bashboard origin, and only when it is set.
- **Homelab:** Bashboard's `FRAME_ANCESTORS` adds the arcade's https address.

**Not in it:** choosing a Bashboard style from Backbeat (the saved `glance` look shows); sound in
the frame.

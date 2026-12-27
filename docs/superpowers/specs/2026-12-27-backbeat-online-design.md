# Backbeat online: the shared stage (step 4)

Adds to `2026-12-26-backbeat-design.md` ("Online, shared stage"). Draft for the owner's review.

**Intent:** friends on the arcade jam on one stage and hear the same thing at the same beat.

## Decided earlier (owner)
- In the arcade, using its server, login, VPN port and deploy.
- The server owns the stage and the clock; browsers schedule on server time.
- A player claims a character before playing it; a claim is freed when they leave.
- A Hit or Gate press goes to the server, which picks a beat at least 200 ms ahead and tells
  everyone; the presser hears it on that beat too.
- Test: two browsers with 150 ms extra delay get the same beat; same stage after a reconnect.

## My calls (please check)
1. **One shared stage** for everyone in Backbeat online (the arcade holds 8 people; there are 8
   characters). The private online stage goes away. Solo (`?solo`) stays for jamming alone.
2. **Claim by touching.** The first change to a free character claims it: a sound, a mode, a
   move, mute, solo, a press. A character shows its player's name. Others cannot change it.
   **Let go** frees it. No limit per player. Free characters keep looping as they are.
3. **Shared controls for anyone:** tempo, play/stop, load a code. The status line says who did
   it ("ana set tempo 110"). Load replaces only free characters and your own.
4. **Lost connection:** claims are kept for 30 s, then freed. A returning player gets them back.
5. **Tempo or play changes** start on the next bar at least 200 ms ahead, for everyone.
6. **Clock sync:** 5 pings when joining, then one every 10 s. The ping with the shortest round
   trip sets the offset.
7. **Limits:** at most 20 presses per second per player. Extra presses are dropped.
8. `PROTOCOL` 4 → 5 (messages change).

## Not in it
- Compare round and voting (step 5).
- Hearing others with no delay.
- Voice chat.
- More than one stage.

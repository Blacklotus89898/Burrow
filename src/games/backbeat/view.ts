import type { OpenView } from '../view.ts';
import { Player } from './audio.ts';
import { barAt, barLength, BEATS, type Clock, LOOP_BARS, TEMPO } from './beat.ts';
import { type Claims, slotOf } from './online.ts';
import type { BackbeatMsg } from './room.ts';
import { ROLES, type Role, SOUNDS, soundById } from './sounds.ts';
import { audible, decode, encode, MODES, newStage, SLOTS, type Stage, type StageMsg } from './stage.ts';
import { renderAll, renderHits } from './synth.ts';
import { audioTime, offset, type Sample } from './sync.ts';
import { visualMsg } from './visuals.ts';

const PLAY_KEYS = 'qwertyui';
const COLOURS: Record<Role, string> = { beats: '#ef6f4c', bass: '#5aa7e8', chords: '#f2c14e', voices: '#b77ce8' };
const ROLE_NAMES: Record<Role, string> = { beats: 'Beats', bass: 'Bass', chords: 'Chords', voices: 'Voices' };
/** A hat per role, so the band reads at a glance. */
const HATS: Record<Role, string> = {
  beats: '<path d="M18 22 Q40 4 62 22 Z" />',
  bass: '<rect x="24" y="6" width="32" height="16" rx="2" />',
  chords: '<path d="M22 22 L28 6 L36 16 L40 4 L44 16 L52 6 L58 22 Z" />',
  voices: '<circle cx="40" cy="12" r="10" />',
};

const PAGE = `
  <div class="backbeat">
    <div class="bb-stage"></div>
    <div class="bb-side">
      <p class="bb-bar" aria-live="off"></p>
      <div class="bb-modes" role="group" aria-label="Mode">
        <button type="button" data-mode="loop">Loop</button>
        <button type="button" data-mode="hit">Hit</button>
        <button type="button" data-mode="gate">Gate</button>
      </div>
      <div class="bb-buttons">
        <button type="button" data-act="toggle">On / off</button>
        <button type="button" data-act="mute">Mute</button>
        <button type="button" data-act="solo">Solo</button>
        <button type="button" data-act="playing">Stop</button>
      </div>
      <label>Tempo <input type="number" class="bb-tempo" min="${TEMPO.min}" max="${TEMPO.max}" step="1" /></label>
      <label>Save code <input class="bb-code" spellcheck="false" maxlength="200" /></label>
      <button type="button" class="bb-load">Load</button>
      <button type="button" class="bb-letgo" hidden title="Free this character for somebody else">Let go</button>
      <button type="button" class="bb-visuals" hidden title="Bashboard in a second window, moving with the jam">Visuals</button>
      <button type="button" class="bb-mixbash" hidden aria-pressed="false" title="Bashboard's poster behind the stage, moving with the jam">Mix &amp; Bash</button>
      <p class="bb-say" role="status"></p>
      <p class="bb-keys"><b>1-8</b> pick &nbsp; <b>Q-I</b> play &nbsp; <b>Tab</b> mode &nbsp; <b>M</b> mute &nbsp; <b>S</b> solo &nbsp; <b>Space</b> stop/start</p>
    </div>
    <div class="bb-tray"></div>
    <div class="bb-start">Click or press a key to start</div>
  </div>`;

function character(): string {
  return `<svg viewBox="0 0 80 110" aria-hidden="true">
    <g class="bb-hat"></g>
    <rect class="bb-body" x="14" y="22" width="52" height="78" rx="24" />
    <circle cx="31" cy="48" r="5" class="bb-eye" /><circle cx="49" cy="48" r="5" class="bb-eye" />
    <path class="bb-mouth" d="M30 66 Q40 74 50 66" />
  </svg><span class="bb-name"></span><span class="bb-key"></span><span class="bb-mode"></span><span class="bb-owner"></span>`;
}

/** The jam page: a stage of 8 characters and a tray of sounds. */
export const openBackbeat: OpenView = (root, me) => {
  root.innerHTML = PAGE;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector(q) as T;
  const ended = new AbortController();
  const on = { signal: ended.signal };
  let send: ((m: object) => void) | null = null;
  let stage: Stage = newStage();
  let selected = 0;
  let ctx: AudioContext | null = null;
  let player: Player | null = null;
  let frame = 0;
  // Online, everyone plays one stage on the room's clock. Solo runs the same room in the page,
  // but presses play here at once, as before.
  const online = !new URLSearchParams(location.search).has('solo');
  let claims: Claims = Array(SLOTS).fill(null);
  let roomClock: Clock | null = null;
  let roomOld: Clock | null = null;
  let playFrom = -Infinity; // server time from which stage.playing holds
  let samples: Sample[] = [];
  let off = 0;
  const mine = (slot: number) => !online || claims[slot] === null || claims[slot] === me;

  const chars = Array.from({ length: SLOTS }, (_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bb-char';
    b.dataset.slot = String(i);
    b.innerHTML = character();
    b.querySelector('.bb-key')!.textContent = PLAY_KEYS[i].toUpperCase();
    $('.bb-stage').append(b);
    return b;
  });
  for (const role of ROLES) {
    const group = document.createElement('section');
    group.innerHTML = `<h3></h3><div></div>`;
    group.querySelector('h3')!.textContent = ROLE_NAMES[role];
    group.style.setProperty('--c', COLOURS[role]);
    for (const s of SOUNDS.filter((x) => x.role === role)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.sound = s.id;
      b.textContent = s.name;
      group.querySelector('div')!.append(b);
    }
    $('.bb-tray').append(group);
  }

  const say = (text: string) => ($('.bb-say').textContent = text);
  /** Online, Solo is this page's own: which characters it soloes, over the shared stage. */
  const mySolo = new Set<number>();
  const withMySolo = (s: Stage): Stage => ({ ...s, slots: s.slots.map((x, i) => ({ ...x, solo: mySolo.has(i) })) });
  const act = (m: StageMsg) => {
    if (online && m.t === 'solo') {
      if (!mySolo.delete(m.slot)) mySolo.add(m.slot);
      stage = withMySolo(stage);
      return draw();
    }
    const slot = slotOf(m);
    if (slot !== null && !mine(slot)) return say(`That one is ${claims[slot]}'s.`);
    send?.(m);
  };
  /** The room's clocks on this page's audio clock. */
  const toAudio = (t: number) => audioTime(t, off, performance.now() / 1000, ctx!.currentTime);
  function follow(): void {
    if (!player || !ctx || !roomClock || !samples.length) return;
    const a = (c: Clock): Clock => ({ start: toAudio(c.start), bpm: c.bpm });
    player.follow(roomOld && a(roomOld), a(roomClock), toAudio(playFrom));
  }
  const down = new Set<number>(); // characters this page holds down
  /** A press on a Hit or Gate character: played here in solo, sent to the room online. */
  function press(slot: number, isDown: boolean): void {
    if (!mine(slot) || (!isDown && !down.has(slot))) return;
    if (isDown) down.add(slot);
    else down.delete(slot);
    if (online) send?.({ t: 'press', slot, down: isDown });
    else player?.press(slot, isDown);
  }

  function draw(): void {
    chars.forEach((b, i) => {
      const slot = stage.slots[i];
      const sound = slot.sound ? soundById(slot.sound) : undefined;
      b.classList.toggle('empty', !sound);
      b.classList.toggle('picked', i === selected);
      b.classList.toggle('off', !!sound && !slot.on);
      b.classList.toggle('muted', slot.mute);
      b.classList.toggle('solo', slot.solo);
      b.classList.toggle('playing', audible(stage, i));
      b.style.setProperty('--c', sound ? COLOURS[sound.role] : '#3a3f55');
      b.querySelector('.bb-hat')!.innerHTML = sound ? HATS[sound.role] : '';
      b.querySelector('.bb-name')!.textContent = sound?.name ?? 'empty';
      b.setAttribute('aria-label', `Character ${i + 1}: ${sound?.name ?? 'empty'}`);
      b.querySelector('.bb-mode')!.textContent = slot.mode === 'loop' ? '' : slot.mode === 'hit' ? 'H' : 'G';
      const owner = online ? claims[i] : null;
      b.querySelector('.bb-owner')!.textContent = owner === null ? '' : owner === me ? 'you' : owner;
      b.classList.toggle('theirs', !mine(i));
      if (dragging?.slot !== i) {
        b.style.left = `${slot.x}%`;
        b.style.top = `${slot.y}%`;
      }
    });
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.classList.toggle('chosen', stage.slots[selected].mode === b.dataset.mode);
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-sound]')) b.classList.toggle('used', stage.slots.some((s) => s.sound === b.dataset.sound));
    $('[data-act="playing"]').textContent = stage.playing ? 'Stop' : 'Start';
    $('.bb-letgo').hidden = !online || claims[selected] !== me;
    const tempo = $<HTMLInputElement>('.bb-tempo');
    if (document.activeElement !== tempo) tempo.value = String(stage.bpm);
    const code = $<HTMLInputElement>('.bb-code');
    if (document.activeElement !== code) code.value = encode(stage);
    root.style.setProperty('--beat', `${barLength(stage.bpm) / BEATS}s`);
  }

  function showBar(): void {
    frame = requestAnimationFrame(showBar);
    const c = player?.now();
    if (!c || !ctx) return;
    const pos = (ctx.currentTime - c.start) / barLength(c.bpm);
    const bar = ((barAt(c, ctx.currentTime) % LOOP_BARS) + LOOP_BARS) % LOOP_BARS;
    const beat = Math.floor((pos - Math.floor(pos)) * BEATS);
    $('.bb-bar').textContent = `bar ${bar + 1} of ${LOOP_BARS}  ` + Array.from({ length: BEATS }, (_, i) => (i === beat ? '●' : '○')).join('');
  }

  let begun = false;
  /** Every gesture tries again: a key like Escape does not unlock audio, so resume may wait forever. */
  async function start(): Promise<void> {
    if (begun) return;
    ctx ??= new AudioContext();
    const c = ctx;
    await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    if (begun || ended.signal.aborted || c.state !== 'running') return;
    begun = true;
    const cover = $('.bb-start');
    cover.textContent = 'Making sounds...';
    try {
      const bpm = roomClock?.bpm ?? stage.bpm;
      const [buffers, hits] = await Promise.all([renderAll(bpm, c.sampleRate), renderHits(c.sampleRate)]);
      if (ended.signal.aborted) return;
      player = new Player(c, buffers, hits, bpm);
      player.run(() => stage);
      follow();
      cover.hidden = true;
      showBar();
    } catch {
      if (!ended.signal.aborted) cover.textContent = "The sounds couldn't be made. Reload the page.";
    }
  }
  for (const type of ['pointerdown', 'click']) $('.bb-start').addEventListener(type, () => void start(), on);
  window.addEventListener('keydown', () => void start(), { ...on, capture: true });

  /** A pointer on the stage, in percent of it, clamped to 0-100. null when outside the stage. */
  function stagePoint(x: number, y: number): { x: number; y: number; inside: boolean } {
    const r = $('.bb-stage').getBoundingClientRect();
    const px = ((x - r.left) / r.width) * 100;
    const py = ((y - r.top) / r.height) * 100;
    const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, Number.isFinite(n) ? n : 0)));
    return { x: clamp(px), y: clamp(py), inside: px >= 0 && px <= 100 && py >= 0 && py <= 100 };
  }

  // Drag a sound onto a character; drag a character to move it, or off the stage to empty it.
  // A plain click picks. On a Hit or Gate character, pressing plays it until a drag starts.
  // One entry per finger or mouse, so two fingers on two characters each let go of their own.
  type Held = { sound?: string; slot?: number; x: number; y: number; pressing: boolean };
  const holds = new Map<number, Held>();
  let dragging: { slot: number } | null = null;
  const letGo = (h: Held | undefined) => {
    if (h?.pressing && h.slot !== undefined) press(h.slot, false);
    if (h) h.pressing = false;
  };
  root.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as HTMLElement;
      const sound = t.closest<HTMLElement>('[data-sound]')?.dataset.sound;
      const slotText = t.closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (!sound && slotText === undefined) return;
      const slot = slotText === undefined ? undefined : Number(slotText);
      const playsByHand = slot !== undefined && !!stage.slots[slot].sound && stage.slots[slot].mode !== 'loop';
      const held: Held = { sound, slot, x: e.clientX, y: e.clientY, pressing: playsByHand && !!player && mine(slot!) };
      holds.set(e.pointerId, held);
      if (held.pressing) press(slot!, true);
      if (slot !== undefined) {
        selected = slot;
        draw();
      }
    },
    on,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      const held = holds.get(e.pointerId);
      if (!held || held.slot === undefined || !mine(held.slot) || Math.hypot(e.clientX - held.x, e.clientY - held.y) <= 8) return;
      letGo(held);
      dragging = { slot: held.slot };
      const p = stagePoint(e.clientX, e.clientY);
      chars[held.slot].style.left = `${p.x}%`;
      chars[held.slot].style.top = `${p.y}%`;
      chars[held.slot].classList.toggle('leaving', !p.inside);
    },
    on,
  );
  window.addEventListener(
    'pointercancel',
    (e) => {
      letGo(holds.get(e.pointerId));
      holds.delete(e.pointerId);
      dragging = null;
      draw();
    },
    on,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      const h = holds.get(e.pointerId);
      letGo(h);
      holds.delete(e.pointerId);
      if (!h) return;
      if (dragging?.slot === h.slot) dragging = null;
      // A mouse click should not keep focus on a button: Tab then means "next mode", not "next button".
      const focused = document.activeElement as HTMLElement | null;
      if (focused && root.contains(focused) && focused.tagName === 'BUTTON') focused.blur();
      const moved = Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8;
      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const to = under?.closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (h.sound) {
        if (!moved) act({ t: 'put', slot: selected, sound: h.sound });
        else if (to !== undefined) act({ t: 'put', slot: Number(to), sound: h.sound });
      } else if (h.slot !== undefined && moved) {
        chars[h.slot].classList.remove('leaving');
        const p = stagePoint(e.clientX, e.clientY);
        if (p.inside) act({ t: 'move', slot: h.slot, x: p.x, y: p.y });
        else act({ t: 'put', slot: h.slot, sound: null });
      }
      draw();
    },
    on,
  );
  window.addEventListener(
    'blur',
    () => {
      for (const slot of [...down]) press(slot, false);
      player?.releaseAll();
    },
    on,
  );

  // Enter or Space on a focused button: the keyboard way to pick a character and place a sound.
  root.addEventListener(
    'click',
    (e) => {
      if (e.detail !== 0) return; // a pointer click: pointerup already handled it
      const t = e.target as HTMLElement;
      const sound = t.closest<HTMLElement>('[data-sound]')?.dataset.sound;
      const slot = t.closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (sound) act({ t: 'put', slot: selected, sound });
      if (slot !== undefined) selected = Number(slot);
      draw();
    },
    on,
  );

  const cycleMode = () => act({ t: 'mode', slot: selected, mode: MODES[(MODES.indexOf(stage.slots[selected].mode) + 1) % MODES.length] });
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mode]'))
    b.addEventListener('click', () => act({ t: 'mode', slot: selected, mode: b.dataset.mode as (typeof MODES)[number] }), on);

  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-act]'))
    b.addEventListener(
      'click',
      () => {
        const a = b.dataset.act!;
        if (a === 'playing') act({ t: 'playing', on: !stage.playing });
        else act({ t: a as 'toggle' | 'mute' | 'solo', slot: selected });
      },
      on,
    );
  $('.bb-tempo').addEventListener(
    'change',
    () => {
      const bpm = Number($<HTMLInputElement>('.bb-tempo').value);
      if (Number.isInteger(bpm) && bpm >= TEMPO.min && bpm <= TEMPO.max) act({ t: 'tempo', bpm });
      else say(`Tempo goes from ${TEMPO.min} to ${TEMPO.max}.`);
    },
    on,
  );
  $('.bb-letgo').addEventListener('click', () => send?.({ t: 'letgo', slot: selected }), on);
  $('.bb-load').addEventListener(
    'click',
    () => {
      const code = $<HTMLInputElement>('.bb-code').value.trim();
      if (!decode(code)) return say("That code doesn't work.");
      say('');
      act({ t: 'load', code });
    },
    on,
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (!player || (e.target as HTMLElement).closest('input') || e.ctrlKey || e.metaKey || e.altKey) return;
      // Tab changes the mode only when no control has focus, so keyboard users can still move around.
      if (e.key === 'Tab' && (e.shiftKey || ((e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('.bb-char')))) return;
      if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) return; // the button's click does it
      const k = e.key.toLowerCase();
      const play = k.length === 1 ? PLAY_KEYS.indexOf(k) : -1;
      if (e.repeat) {
        if (k === 'tab' || k === ' ' || play >= 0) e.preventDefault(); // a held key acts once
        return;
      }
      if (k >= '1' && k <= '8') selected = Number(k) - 1;
      else if (play >= 0 && stage.slots[play].mode !== 'loop') press(play, true);
      else if (play >= 0) act({ t: 'toggle', slot: play });
      else if (k === 'tab') cycleMode();
      else if (k === 'm') act({ t: 'mute', slot: selected });
      else if (k === 's') act({ t: 'solo', slot: selected });
      else if (k === ' ') act({ t: 'playing', on: !stage.playing });
      else return;
      e.preventDefault();
      draw();
    },
    on,
  );

  // Visuals: Bashboard in a second window follows the jam (Bashboard ADR 0003). Mix & Bash: its bare
  // poster in a frame behind the stage. The address comes from the server's BURROW_VISUALS_URL; in
  // development only, from ?visuals= for the tests. One timer sends to whichever is showing.
  let visuals: { url: string; origin: string } | null = null;
  let shown: Window | null = null;
  let framed: HTMLIFrameElement | null = null;
  let framedReady = false; // Bashboard said it is there: a blocked or missing poster stays hidden and is sent nothing
  let framedWait = 0;
  let sending = 0;
  const useVisuals = (text: unknown) => {
    try {
      const u = new URL(String(text));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      visuals = { url: (u.origin + u.pathname).replace(/\/+$/, ''), origin: u.origin };
      $('.bb-visuals').hidden = false;
      $('.bb-mixbash').hidden = false;
    } catch {
      // not an address: no button
    }
  };
  const devVisuals = import.meta.env.DEV ? new URLSearchParams(location.search).get('visuals') : null;
  if (devVisuals) useVisuals(devVisuals);
  else
    fetch('/visuals', { signal: ended.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.url && !ended.signal.aborted && useVisuals(j.url))
      .catch(() => {});
  const stopSending = () => {
    clearInterval(sending);
    sending = 0;
  };
  ended.signal.addEventListener('abort', stopSending);
  const targets = (): Window[] =>
    [shown && !shown.closed ? shown : null, framedReady ? (framed?.contentWindow ?? null) : null].filter(
      (w): w is Window => !!w,
    );
  const unframe = () => {
    clearTimeout(framedWait);
    framed?.remove();
    framed = null;
    framedReady = false;
    $('.bb-mixbash').setAttribute('aria-pressed', 'false');
  };
  window.addEventListener(
    'message',
    (e) => {
      if (!framed || !visuals || e.source !== framed.contentWindow || e.origin !== visuals.origin) return;
      if ((e.data as { type?: unknown } | null)?.type !== 'bashboard-ready') return;
      clearTimeout(framedWait);
      framedReady = true;
      framed.classList.add('ready');
      startSending();
    },
    on,
  );
  ended.signal.addEventListener('abort', () => clearTimeout(framedWait));
  const startSending = () => {
    if (sending || !visuals) return;
    const to = visuals.origin;
    sending = window.setInterval(() => {
      const all = targets();
      if (!all.length) return stopSending();
      if (!player || !ctx) return; // nothing to follow until the sound starts
      const m = visualMsg(player.now(), stage.playing, ctx.currentTime, player.levels());
      for (const w of all) w.postMessage(m, to);
    }, 33);
  };
  $('.bb-visuals').addEventListener(
    'click',
    () => {
      if (!visuals) return;
      if (shown && !shown.closed) return void shown.focus(); // opening again would reload it
      shown = window.open(visuals.url + '/embed', 'backbeat-visuals', 'popup,width=960,height=640'); // a window, not a tab: both stay in view
      if (shown) startSending();
    },
    on,
  );
  $('.bb-mixbash').addEventListener(
    'click',
    () => {
      if (!visuals) return;
      if (framed) return unframe();
      framed = document.createElement('iframe');
      framed.className = 'bb-poster';
      framed.src = visuals.url + '/embed?bare';
      framed.title = 'Bashboard poster';
      framed.inert = true; // never takes focus, the pointer or a screen reader's attention
      $('.bb-stage').prepend(framed);
      $('.bb-mixbash').setAttribute('aria-pressed', 'true');
      framedWait = window.setTimeout(() => {
        unframe();
        say('Bashboard did not answer: Mix & Bash is off.');
      }, 5000);
    },
    on,
  );

  window.addEventListener(
    'keyup',
    (e) => {
      const play = e.key.length === 1 ? PLAY_KEYS.indexOf(e.key.toLowerCase()) : -1;
      if (play >= 0) press(play, false);
    },
    on,
  );

  draw();
  if (new URLSearchParams(location.search).has('debug'))
    (window as any).backbeat = {
      stage: () => stage,
      booked: () => player?.booked() ?? [],
      stops: () => player?.stops() ?? [],
      time: () => ctx?.currentTime ?? 0,
      claims: () => claims,
      offset: () => off,
      clock: () => player?.now() ?? null,
      /** An audio time on the room's clock, to compare two pages. */
      roomTime: (t: number) => (ctx ? t - ctx.currentTime + performance.now() / 1000 + off : NaN),
    };

  // Clock sync: a few pings when connected, then one every 10 s; the shortest round trip wins.
  let pings = 0;
  const ping = () => !ended.signal.aborted && send?.({ t: 'ping', c: performance.now() / 1000 });
  ended.signal.addEventListener('abort', () => clearInterval(pings));
  const SAY: Record<string, (by: string) => string> = {
    tempo: (by) => `${by} set the tempo to ${stage.bpm}.`,
    playing: (by) => `${by} ${stage.playing ? 'started' : 'stopped'} the band.`,
    load: (by) => `${by} loaded a code.`,
  };

  return {
    receive(m: BackbeatMsg) {
      if (m.t === 'pong') {
        samples = [...samples, { sent: m.c, got: performance.now() / 1000, server: m.s }].slice(-10);
        off = offset(samples);
        return follow();
      }
      if (m.t === 'press') {
        if (player && ctx && samples.length) player.remotePress(m.slot, m.down, toAudio(m.at));
        return;
      }
      if (m.t !== 'stage') return; // tick: only says the connection is alive
      // A character that changes mode or sound while held is let go, so nothing keeps playing.
      m.stage.slots.forEach((x, i) => {
        if (x.mode !== stage.slots[i].mode || x.sound !== stage.slots[i].sound) player?.press(i, false);
      });
      stage = online ? withMySolo(m.stage) : m.stage;
      claims = m.claims;
      roomClock = m.clock;
      roomOld = m.oldClock;
      playFrom = m.playFrom;
      for (const slot of [...down]) if (!mine(slot)) down.delete(slot);
      if (online && m.by && m.did && m.by !== me) say(SAY[m.did](m.by));
      follow();
      draw();
    },
    connect(s) {
      send = s;
      clearInterval(pings);
      if (!s) return;
      samples = []; // a new connection may take another path
      for (let i = 0; i < 5; i++) setTimeout(ping, i * 150);
      pings = window.setInterval(ping, 10_000);
    },
    stop() {
      ended.abort();
      cancelAnimationFrame(frame);
      player?.stop();
      void ctx?.close();
      delete (window as any).backbeat;
      root.replaceChildren();
    },
  };
};

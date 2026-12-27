import type { OpenView } from '../view.ts';
import { Player } from './audio.ts';
import { barAt, barLength, BEATS, LOOP_BARS, TEMPO } from './beat.ts';
import type { BackbeatMsg } from './room.ts';
import { ROLES, type Role, SOUNDS, soundById } from './sounds.ts';
import { audible, decode, encode, newStage, SLOTS, type Stage, type StageMsg } from './stage.ts';
import { renderAll } from './synth.ts';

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
      <div class="bb-buttons">
        <button type="button" data-act="toggle">On / off</button>
        <button type="button" data-act="mute">Mute</button>
        <button type="button" data-act="solo">Solo</button>
        <button type="button" data-act="playing">Stop</button>
      </div>
      <label>Tempo <input type="number" class="bb-tempo" min="${TEMPO.min}" max="${TEMPO.max}" step="1" /></label>
      <label>Save code <input class="bb-code" spellcheck="false" maxlength="200" /></label>
      <button type="button" class="bb-load">Load</button>
      <p class="bb-say" role="status"></p>
      <p class="bb-keys"><b>1-8</b> pick &nbsp; <b>Q-I</b> on/off &nbsp; <b>M</b> mute &nbsp; <b>S</b> solo &nbsp; <b>Space</b> stop/start</p>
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
  </svg><span class="bb-name"></span><span class="bb-key"></span>`;
}

/** The jam page: a stage of 8 characters and a tray of sounds. */
export const openBackbeat: OpenView = (root) => {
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
  const act = (m: StageMsg) => send?.(m);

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
    });
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-sound]')) b.classList.toggle('used', stage.slots.some((s) => s.sound === b.dataset.sound));
    $('[data-act="playing"]').textContent = stage.playing ? 'Stop' : 'Start';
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
      const buffers = await renderAll(stage.bpm, c.sampleRate);
      if (ended.signal.aborted) return;
      player = new Player(c, buffers);
      player.run(() => stage, { start: Math.ceil((c.currentTime + 0.05) * 10) / 10, bpm: stage.bpm });
      cover.hidden = true;
      showBar();
    } catch {
      if (!ended.signal.aborted) cover.textContent = "The sounds couldn't be made. Reload the page.";
    }
  }
  for (const type of ['pointerdown', 'click']) $('.bb-start').addEventListener(type, () => void start(), on);
  window.addEventListener('keydown', () => void start(), { ...on, capture: true });

  // Drag a sound onto a character, or a character's sound off the stage. A plain click picks.
  let held: { sound?: string; slot?: number; x: number; y: number } | null = null;
  root.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target as HTMLElement;
      const sound = t.closest<HTMLElement>('[data-sound]')?.dataset.sound;
      const slot = t.closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (sound || slot) held = { sound, slot: slot === undefined ? undefined : Number(slot), x: e.clientX, y: e.clientY };
    },
    on,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      const h = held;
      held = null;
      if (!h) return;
      const moved = Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8;
      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const to = under?.closest<HTMLElement>('[data-slot]')?.dataset.slot;
      if (h.sound) {
        if (!moved) act({ t: 'put', slot: selected, sound: h.sound });
        else if (to !== undefined) act({ t: 'put', slot: Number(to), sound: h.sound });
      } else if (h.slot !== undefined) {
        const sound = stage.slots[h.slot].sound;
        if (!moved) selected = h.slot;
        else if (to !== undefined && sound) act({ t: 'put', slot: Number(to), sound });
        else if (!under?.closest('.bb-stage')) act({ t: 'put', slot: h.slot, sound: null });
        draw();
      }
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
      if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest('button')) return; // the button's click does it
      const k = e.key.toLowerCase();
      if (k >= '1' && k <= '8') selected = Number(k) - 1;
      else if (PLAY_KEYS.includes(k) && k.length === 1) act({ t: 'toggle', slot: PLAY_KEYS.indexOf(k) });
      else if (k === 'm') act({ t: 'mute', slot: selected });
      else if (k === 's') act({ t: 'solo', slot: selected });
      else if (k === ' ') act({ t: 'playing', on: !stage.playing });
      else return;
      e.preventDefault();
      draw();
    },
    on,
  );

  draw();
  if (new URLSearchParams(location.search).has('debug'))
    (window as any).backbeat = { stage: () => stage, booked: () => player?.booked() ?? [], time: () => ctx?.currentTime ?? 0 };

  return {
    receive(m: BackbeatMsg) {
      if (m.t !== 'stage') return;
      stage = m.stage;
      draw();
    },
    connect(s) {
      send = s;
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

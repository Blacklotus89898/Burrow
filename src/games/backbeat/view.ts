import type { OpenView } from '../view.ts';
import { Player } from './audio.ts';
import { barAt, barLength, barStart, BEATS, type Clock, LOOP_BARS, type Part, nextBar, TEMPO } from './beat.ts';
import type { Found } from './album.ts';
import { comboById, COMBOS, type ComboId, rings, warmth } from './combos.ts';
import { type Claims, slotOf } from './online.ts';
import { listenStage } from './plan.ts';
import type { BackbeatMsg, RoundMsg } from './room.ts';
import { MIX_BARS } from './round.ts';
import { ROLES, type Role, SOUNDS, soundById } from './sounds.ts';
import { audible, decode, encode, MODES, newStage, SLOTS, type Stage, type StageMsg } from './stage.ts';
import { soundName, STYLE_IDS, type StyleId, styleOf } from './styles/index.ts';
import { surprise } from './surprise.ts';
import { renderAll, renderBonus, renderHits } from './synth.ts';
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
    <div class="bb-stage"><p class="bb-heat" hidden title="How close the band is to a combo nobody has found"><span>Combo</span> <b></b></p></div>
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
      <label>Style <select class="bb-style">${STYLE_IDS.map((id) => `<option value="${id}">${styleOf(id).name}</option>`).join('')}</select></label>
      <label>Tempo <input type="number" class="bb-tempo" min="${TEMPO.min}" max="${TEMPO.max}" step="1" /></label>
      <label>Save code <input class="bb-code" spellcheck="false" maxlength="200" /></label>
      <div class="bb-buttons">
        <button type="button" class="bb-load">Load</button>
        <button type="button" class="bb-surprise" title="A random band on the free characters and your own">Surprise</button>
        <button type="button" class="bb-drop" title="Everything but the Beats drops out for one bar, for everyone (D)">Drop</button>
        <button type="button" class="bb-switch" disabled title="The whole band moves to the other part on the next bar, for everyone (C)">Chorus</button>
      </div>
      <button type="button" class="bb-album" aria-expanded="false" title="The combos found in this arcade">Album 0/${COMBOS.length}</button>
      <div class="bb-album-panel" hidden>
        <div class="bb-album-tabs" role="group" aria-label="Album style">${STYLE_IDS.map((id) => `<button type="button" data-tab="${id}">${styleOf(id).name}</button>`).join('')}</div>
        <ul class="bb-album-list"></ul>
      </div>
      <button type="button" class="bb-letgo" hidden title="Free this character for somebody else">Let go</button>
      <button type="button" class="bb-visuals" hidden title="Bashboard in a second window, moving with the jam">Visuals</button>
      <button type="button" class="bb-mixbash" hidden aria-pressed="false" title="Bashboard's poster behind the stage, moving with the jam">Mix &amp; Bash</button>
      <div class="bb-round">
        <p class="bb-round-state" aria-live="polite"></p>
        <div class="bb-round-start">
          <select class="bb-minutes" aria-label="Round length"><option value="2">2 min</option><option value="3" selected>3 min</option><option value="5">5 min</option></select>
          <button type="button" class="bb-go" title="Everyone builds a mix alone, then all listen and vote">Start a round</button>
        </div>
        <div class="bb-votes"></div>
        <ol class="bb-results"></ol>
        <button type="button" class="bb-cancel" hidden>Cancel</button>
        <button type="button" class="bb-band" hidden>Back to the band</button>
      </div>
      <p class="bb-say" role="status"></p>
      <p class="bb-keys"><b>1-8</b> pick &nbsp; <b>Q-I</b> play &nbsp; <b>Tab</b> mode &nbsp; <b>M</b> mute &nbsp; <b>S</b> solo &nbsp; <b>Space</b> stop/start &nbsp; <b>D</b> drop &nbsp; <b>C</b> chorus/verse</p>
    </div>
    <div class="bb-tray"></div>
    <div class="bb-start">Click or press a key to start</div>
  </div>`;

function character(): string {
  return `<svg viewBox="0 0 80 110" aria-hidden="true">
    <path class="bb-ring-track" d="M40 13 A38 48 0 1 1 40 109 A38 48 0 1 1 40 13" />
    <path class="bb-ring" d="M40 13 A38 48 0 1 1 40 109 A38 48 0 1 1 40 13" pathLength="100" />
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
  let roomDrop: number | null = null; // server time of a dropped bar's start
  let roomBonus: { id: string; at: number } | null = null; // the band's combo bonus, server time
  let samples: Sample[] = [];
  let off = 0;
  // A compare round: while building, the controls act on this player's private stage; the band waits.
  type OnRound = Exclude<RoundMsg, { phase: null }>;
  let band: Stage = stage; // the shared band
  let round: OnRound | null = null;
  let mixStages: Stage[] = [];
  let replay: { stage: Stage; from: number } | null = null; // Play again, on this page only (audio time)
  const silent = newStage();
  const WATCHING = "You're watching this round: build in the next one.";
  const building = () => round?.phase === 'build';
  // A watcher (joined during Build, or left it on purpose) has no stage of their own: they see silence.
  const current = () => (building() ? (round!.mine ?? silent) : band);
  const mine = (slot: number) => (building() ? !!round!.mine : !online || claims[slot] === null || claims[slot] === me);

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
      b.textContent = soundName(stage.style, s.id);
      group.querySelector('div')!.append(b);
    }
    $('.bb-tray').append(group);
  }

  const say = (text: string) => ($('.bb-say').textContent = text);
  let album: Found[] = []; // the arcade's finds, known combos only
  let albumTab: StyleId = 'dusk';
  let warm = false; // one sound short of an unfound combo
  /** Online, Solo is this page's own: which characters it soloes, over the shared stage. */
  const mySolo = new Set<number>();
  const withMySolo = (s: Stage): Stage => ({ ...s, slots: s.slots.map((x, i) => ({ ...x, solo: mySolo.has(i) })) });
  const act = (m: StageMsg) => {
    if (online && m.t === 'solo' && !building()) {
      if (!mySolo.delete(m.slot)) mySolo.add(m.slot);
      band = withMySolo(band);
      stage = current();
      return draw();
    }
    const slot = slotOf(m);
    if (building() && !round!.mine) return say(WATCHING);
    if (slot !== null && !mine(slot)) return say(`That one is ${claims[slot]}'s.`);
    send?.(m);
  };
  /** The part the band plays or is going to: a Switch goes to the other one. */
  const part = (): Part => roomClock?.part ?? 'verse';
  /** Drop and Switch move the whole band; in a round they wait for its end. */
  const move = (m: { t: 'drop' } | { t: 'switch'; to: Part }) => {
    if (round) return;
    send?.(m);
  };
  const switchPart = () => {
    if (!player?.chorusReady()) return; // the other part is still being made
    move({ t: 'switch', to: part() === 'verse' ? 'chorus' : 'verse' });
  };
  /** The room's clocks on this page's audio clock. */
  const toAudio = (t: number) => audioTime(t, off, performance.now() / 1000, ctx!.currentTime);
  function follow(): void {
    if (!player || !ctx || !roomClock || !samples.length) return;
    const a = (c: Clock): Clock => ({ ...c, start: toAudio(c.start) });
    player.follow(roomOld && a(roomOld), a(roomClock), toAudio(playFrom));
    player.drop(roomDrop === null ? null : toAudio(roomDrop));
    // In Build a builder hears their own mix's bonus; Listen, Vote and Results play none.
    const b = round ? (round.phase === 'build' && round.mine ? (round.bonus ?? null) : null) : roomBonus;
    player.bonus(b && { id: b.id, at: toAudio(b.at) });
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
      b.querySelector('.bb-name')!.textContent = sound ? soundName(stage.style, sound.id) : 'empty';
      b.setAttribute('aria-label', `Character ${i + 1}: ${sound ? soundName(stage.style, sound.id) : 'empty'}`);
      b.querySelector('.bb-mode')!.textContent = slot.mode === 'loop' ? '' : slot.mode === 'hit' ? 'H' : 'G';
      const owner = online && !round ? claims[i] : null;
      b.querySelector('.bb-owner')!.textContent = owner === null ? '' : owner === me ? 'you' : owner;
      b.classList.toggle('theirs', !mine(i));
      if (dragging?.slot !== i) {
        b.style.left = `${slot.x}%`;
        b.style.top = `${slot.y}%`;
      }
    });
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.classList.toggle('chosen', stage.slots[selected].mode === b.dataset.mode);
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-sound]')) {
      b.classList.toggle('used', stage.slots.some((s) => s.sound === b.dataset.sound));
      b.textContent = soundName(stage.style, b.dataset.sound!);
    }
    $('[data-act="playing"]').textContent = stage.playing ? 'Stop' : 'Start';
    $('.bb-letgo').hidden = !online || !!round || claims[selected] !== me;
    drawRound();
    const tempo = $<HTMLInputElement>('.bb-tempo');
    if (document.activeElement !== tempo) tempo.value = String(stage.bpm);
    const style = $<HTMLSelectElement>('.bb-style');
    if (document.activeElement !== style) style.value = stage.style;
    root.style.setProperty('--tint', styleOf(stage.style).tint);
    const code = $<HTMLInputElement>('.bb-code');
    if (document.activeElement !== code) code.value = encode(stage);
    root.style.setProperty('--beat', `${barLength(stage.bpm) / BEATS}s`);
  }

  function showMoves(): void {
    const sw = $<HTMLButtonElement>('.bb-switch');
    sw.disabled = !!round || !player?.chorusReady();
    sw.textContent = part() === 'verse' ? 'Chorus' : 'Verse';
  }

  function showBar(): void {
    frame = requestAnimationFrame(showBar);
    showMoves();
    const dancing = player?.bonusNow();
    const sounds: string[] = dancing ? (comboById(dancing)?.sounds ?? []) : [];
    chars.forEach((b, i) => b.classList.toggle('bb-move', !!stage.slots[i].sound && sounds.includes(stage.slots[i].sound!)));
    const c = player?.now();
    if (!c || !ctx) return;
    const pos = (ctx.currentTime - c.start) / barLength(c.bpm);
    const bar = ((barAt(c, ctx.currentTime) % LOOP_BARS) + LOOP_BARS) % LOOP_BARS;
    const beat = Math.floor((pos - Math.floor(pos)) * BEATS);
    $('.bb-bar').textContent = `bar ${bar + 1} of ${LOOP_BARS}  ` + Array.from({ length: BEATS }, (_, i) => (i === beat ? '●' : '○')).join('');
    showRoundState();
    // After Build, the stage shows what plays this bar: a mix, or nothing.
    if (round && round.phase !== 'build') {
      const shown = playStage(barStart(c, barAt(c, ctx.currentTime)));
      if (shown !== stage) {
        stage = shown;
        draw();
      }
    }
  }

  /** What each bar plays: the band, or during a round your mix, the mix being listened to, or silence. */
  function playStage(t?: number): Stage {
    if (t === undefined || !round) return stage;
    if (round.phase === 'build') return round.mine ?? silent;
    const bpm = roomClock?.bpm ?? band.bpm;
    if (replay) {
      const s = listenStage([replay.stage], replay.from, { start: 0, bpm }, t);
      if (s) return s;
    }
    if (ctx && round.listenFrom !== undefined) return listenStage(mixStages, toAudio(round.listenFrom), { start: 0, bpm }, t) ?? silent;
    return silent;
  }

  const mmss = (s: number) => {
    const n = Math.max(0, Math.ceil(s));
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  };
  /** The round's line: time left, or which mix plays. */
  function showRoundState(): void {
    const el = $('.bb-round-state');
    const now = performance.now() / 1000 + off; // server time
    let text = '';
    if (round?.phase === 'build') text = `Building: ${mmss(round.ends - now)} left`;
    else if (round?.phase === 'listen') {
      const i = Math.floor((now - round.listenFrom!) / (MIX_BARS * barLength(roomClock?.bpm ?? band.bpm)));
      text = i < 0 ? 'Listening soon' : `Listening: Mix ${Math.min(i + 1, mixStages.length)} of ${mixStages.length}`;
    } else if (round?.phase === 'vote') text = `Vote: ${mmss(round.ends - now)} left`;
    else if (round?.phase === 'results') text = round.results!.length < 2 ? 'Results: not enough mixes to vote' : 'Results';
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('big', (round?.phase === 'build' || round?.phase === 'vote') && round.ends - now <= 10);
  }

  /** Shows and hides the round's controls (cheap: called on every draw). */
  function drawRound(): void {
    $('.bb-round-start').hidden = !online || !!round;
    $('.bb-cancel').hidden = !(round?.phase === 'build' && round.starter === me);
    $('.bb-band').hidden = round?.phase !== 'results';
    $('.backbeat').dataset.round = round?.phase ?? '';
    for (const q of ['.bb-style', '.bb-tempo', '.bb-load', '.bb-surprise', '.bb-drop', '[data-act="playing"]']) $<HTMLInputElement>(q).disabled = !!round;
    showWarm();
  }

  /** Getting warmer: lights the Album button, and says so once when it lights. Names nothing. */
  function showWarm(): void {
    const look = !round || (building() && !!round.mine);
    const w = look ? warmth(stage, online && !building(), new Set(album.map((f) => f.id))) : null;
    const close = !!w?.combo && w.of - w.have === 1;
    const full = !!w?.combo && w.have === w.of;
    if (close && !warm) say("Something's close…");
    warm = close;
    $('.bb-album').classList.toggle('warm', warm);
    const heat = $('.bb-heat');
    heat.hidden = !w?.combo;
    heat.classList.toggle('warm', close);
    heat.classList.toggle('full', full);
    const pips = heat.querySelector('b')!;
    const key = w?.combo ? `${w.have}/${w.of}` : '';
    if (pips.dataset.key !== key) {
      pips.dataset.key = key;
      pips.replaceChildren(
        ...Array.from({ length: w?.of ?? 0 }, (_, i) => {
          const pip = document.createElement('i');
          if (i < w!.have) pip.className = 'lit';
          return pip;
        }),
      );
    }
    const hot = new Set(close || full ? w!.slots : []);
    const r = look ? rings(stage, online && !building(), new Set(album.map((f) => f.id))) : [];
    chars.forEach((b, i) => {
      b.classList.toggle('hot', hot.has(i));
      const share = r[i] ?? null;
      b.classList.toggle('ringed', share !== null);
      b.classList.toggle('full', share === 1);
      const pct = share === null ? '' : String(Math.round(share * 100));
      if (b.dataset.ring !== pct) {
        b.dataset.ring = pct;
        b.querySelector<SVGElement>('.bb-ring')!.style.strokeDasharray = `${pct || 0} 100`;
      }
    });
    for (const li of root.querySelectorAll<HTMLElement>('.bb-album-list li')) {
      const mark = li.querySelector<HTMLElement>('.bb-close');
      if (mark) mark.hidden = !(close && li.dataset.combo === w!.combo);
    }
  }

  /** The album panel: found combos with their recipe, who and when, and Load; the rest name and hint. */
  function renderAlbum(): void {
    $('.bb-album').textContent = `Album ${album.length}/${COMBOS.length}`;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.classList.toggle('chosen', b.dataset.tab === albumTab);
    const list = $('.bb-album-list');
    list.replaceChildren(
      ...COMBOS.map((c) => {
        const li = document.createElement('li');
        li.dataset.combo = c.id;
        li.hidden = c.style !== albumTab;
        const f = album.find((x) => x.id === c.id);
        const name = document.createElement('b');
        name.textContent = c.name;
        const what = document.createElement('span');
        what.textContent = f ? c.sounds.map((x) => soundName(c.style, x)).join(' + ') : c.hint;
        li.append(name, what);
        li.classList.toggle('found', !!f);
        if (!f) {
          const mark = document.createElement('em');
          mark.className = 'bb-close';
          mark.textContent = 'close!';
          mark.hidden = true;
          li.append(mark);
        }
        if (f) {
          const who = document.createElement('small');
          who.textContent = `${f.by} · ${new Date(f.at).toLocaleDateString()}`;
          const load = document.createElement('button');
          load.type = 'button';
          load.className = 'bb-combo-load';
          load.textContent = 'Load';
          load.disabled = !!round;
          load.addEventListener('click', () => loadCombo(c.id));
          li.append(who, load);
        }
        return li;
      }),
    );
    showWarm(); // the close mark on the new rows
  }

  /** Puts a found combo on the band: its sounds on free and own empty characters, in its style. */
  function loadCombo(id: ComboId): void {
    const c = comboById(id);
    if (!c || round) return;
    const st: Stage = structuredClone(band);
    if (st.style !== c.style) {
      st.style = c.style;
      st.bpm = styleOf(c.style).tempo;
    }
    const need: string[] = [];
    for (const x of c.sounds) {
      const i = st.slots.findIndex((y) => y.sound === x);
      const y = st.slots[i];
      if (i >= 0 && mine(i)) Object.assign(y, { on: true, mute: false, mode: 'loop' });
      else if (!(i >= 0 && y.on && !y.mute && y.mode === 'loop')) need.push(x);
    }
    const free = st.slots.flatMap((y, i) => (!y.sound && mine(i) ? [i] : []));
    if (need.length > free.length) return void say(`Needs ${need.length} free character${need.length === 1 ? '' : 's'}.`);
    need.forEach((x, k) => Object.assign(st.slots[free[k]], { sound: x, on: true, mute: false, solo: false, mode: 'loop' }));
    act({ t: 'load', code: encode(st) });
  }

  /** Builds the vote buttons and the results, once per round message (never during a click). */
  function renderRound(): void {
    const votes = $('.bb-votes');
    votes.replaceChildren();
    if (round?.phase === 'vote')
      mixStages.forEach((_, i) => {
        const row = document.createElement('div');
        row.innerHTML = `<button type="button" class="bb-vote"></button><button type="button" class="bb-again">Play again</button>`;
        const b = row.querySelector<HTMLButtonElement>('.bb-vote')!;
        b.textContent = i === round!.own ? `Mix ${i + 1} (yours)` : `Vote for Mix ${i + 1}`;
        b.dataset.mix = String(i);
        b.disabled = i === round!.own || round!.voted !== null;
        b.classList.toggle('chosen', round!.voted === i);
        row.querySelector<HTMLButtonElement>('.bb-again')!.dataset.mix = String(i);
        votes.append(row);
      });
    const list = $('.bb-results');
    list.replaceChildren();
    for (const r of round?.phase === 'results' ? round.results! : []) {
      const li = document.createElement('li');
      li.innerHTML = `<b></b> <span></span> <code></code>`;
      li.querySelector('b')!.textContent = r.name === me ? `${r.name} (you)` : r.name;
      li.querySelector('span')!.textContent = `${r.votes} vote${r.votes === 1 ? '' : 's'}${r.won ? ', won' : ''}`;
      li.querySelector('code')!.textContent = r.code;
      li.classList.toggle('won', r.won);
      list.append(li);
    }
    showRoundState();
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
      // The clock playing now is made first (the old one while a switch waits); the player makes the next on its own.
      const roomNow = performance.now() / 1000 + off;
      const first = (roomOld && roomClock && roomNow < roomClock.start ? roomOld : roomClock) ?? { start: 0, bpm: stage.bpm, style: stage.style };
      const style = first.style ?? 'dusk';
      const [buffers, hits] = await Promise.all([renderAll(style, first.bpm, c.sampleRate, first.part ?? 'verse'), renderHits(style, c.sampleRate, first.part ?? 'verse')]);
      if (ended.signal.aborted) return;
      player = new Player(c, buffers, hits, first);
      player.run(playStage);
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
  $('.bb-style').addEventListener('change', () => act({ t: 'style', style: $<HTMLSelectElement>('.bb-style').value as StyleId }), on);
  $('.bb-letgo').addEventListener('click', () => send?.({ t: 'letgo', slot: selected }), on);
  // Online the room keeps the tempo, fills only free characters and your own, and skips sounds a friend has.
  $('.bb-drop').addEventListener('click', () => move({ t: 'drop' }), on);
  $('.bb-switch').addEventListener('click', switchPart, on);
  $('.bb-album').addEventListener(
    'click',
    () => {
      const panel = $('.bb-album-panel');
      panel.hidden = !panel.hidden;
      $('.bb-album').setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) albumTab = stage.style;
      renderAlbum();
    },
    on,
  );
  for (const b of root.querySelectorAll<HTMLButtonElement>('[data-tab]'))
    b.addEventListener(
      'click',
      () => {
        albumTab = b.dataset.tab as StyleId;
        renderAlbum();
      },
      on,
    );
  $('.bb-surprise').addEventListener('click', () => act({ t: 'load', code: encode(surprise(stage)) }), on);
  $('.bb-go').addEventListener('click', () => send?.({ t: 'round', minutes: Number($<HTMLSelectElement>('.bb-minutes').value) }), on);
  $('.bb-cancel').addEventListener('click', () => send?.({ t: 'cancel' }), on);
  $('.bb-band').addEventListener('click', () => send?.({ t: 'band' }), on);
  $('.bb-votes').addEventListener(
    'click',
    (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b || b.dataset.mix === undefined) return;
      const i = Number(b.dataset.mix);
      if (b.classList.contains('bb-vote')) return void send?.({ t: 'vote', mix: i });
      const c = player?.now();
      if (!c || !ctx || !mixStages[i]) return;
      replay = { stage: mixStages[i], from: barStart(c, nextBar(c, ctx.currentTime + 0.15)) }; // from the next bar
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
      else if (k === 'd') move({ t: 'drop' });
      else if (k === 'c') switchPart();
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
      band: () => band,
      round: () => round,
      booked: () => player?.booked() ?? [],
      stops: () => player?.stops() ?? [],
      time: () => ctx?.currentTime ?? 0,
      claims: () => claims,
      offset: () => off,
      clock: () => player?.now() ?? null,
      styles: () => STYLE_IDS,
      drops: () => player?.drops() ?? [],
      bonuses: () => player?.bonuses() ?? [],
      chorusReady: () => player?.chorusReady() ?? false,
      /** The loudest sample of each loop this page made for a clock key, for the tests. */
      madePeaks: (key: string) => player?.madePeaks(key) ?? null,
      holdChorus: (on: boolean) => player?.holdChorus(on),
      /** Sends a message to the room as this page. */
      move: (m: unknown) => send?.(m as never),
      /** The loudest sample of each loop of a style at its own tempo, for the level tests. */
      peaks: async (id: StyleId, part: Part = 'verse') => {
        const loops = await renderAll(id, styleOf(id).tempo, 44100, part);
        const out: Record<string, number> = {};
        for (const [sound, b] of loops) {
          let peak = 0;
          for (let ch = 0; ch < b.numberOfChannels; ch++) for (const v of b.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
          out[sound] = peak;
        }
        return out;
      },
      /** The loudest sample of each combo's bonus tune of a style at its own tempo, for the level tests. */
      bonusPeaks: async (id: StyleId, part: Part = 'verse') => {
        const tunes = await renderBonus(id, styleOf(id).tempo, 44100, part);
        const out: Record<string, number> = {};
        for (const [combo, b] of tunes) {
          let peak = 0;
          for (let ch = 0; ch < b.numberOfChannels; ch++) for (const v of b.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
          out[combo] = peak;
        }
        return out;
      },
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
    style: (by) => `${by} switched to ${styleOf(band.style).name}.`,
    switch: (by) => (part() === 'chorus' ? `${by} switched to the chorus.` : `${by} went back to the verse.`),
    drop: (by) => `${by} dropped it.`,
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
      if (m.t === 'round') {
        const was = round?.phase ?? null;
        round = m.phase === null ? null : m;
        if (m.phase === null && m.why) say(m.why);
        if (round && !was && round.starter !== me) say(`${round.starter} started a round.`);
        if (round?.phase === 'build' && !round.mine) say(WATCHING);
        // A cancelled round: the mix's code stays readable, so the work is not lost.
        const lost = was === 'build' && !round && stage !== silent ? stage : null;
        if (lost && lost.slots.some((x) => x.sound)) say(`Round cancelled. Your mix: ${encode(lost)}`);
        mixStages = round?.mixes?.map((c) => decode(c) ?? newStage()) ?? [];
        if (!round || round.phase !== 'vote') replay = null;
        if (was !== (round?.phase ?? null)) {
          player?.releaseAll(); // nothing held carries over to another stage
          down.clear();
        }
        stage = current();
        renderRound();
        renderAlbum(); // Load waits during a round
        follow(); // a builder's own bonus comes with round messages
        draw();
        return;
      }
      if (m.t === 'album') {
        album = m.found;
        renderAlbum();
        showWarm();
        return;
      }
      if (m.t === 'found') {
        if (!album.some((f) => f.id === m.id)) album = [...album, { id: m.id, by: m.by, at: m.at }];
        say(`${m.by === me ? 'You' : m.by} found ${comboById(m.id)?.name ?? m.id}! (${m.count} of ${COMBOS.length})`);
        player?.sting();
        renderAlbum();
        showWarm();
        return;
      }
      if (m.t !== 'stage') return; // tick: only says the connection is alive
      // A character that changes mode or sound while held is let go, so nothing keeps playing.
      m.stage.slots.forEach((x, i) => {
        if (x.mode !== band.slots[i].mode || x.sound !== band.slots[i].sound) player?.press(i, false);
      });
      if (m.stage.style !== band.style) {
        player?.releaseAll(); // a held sound of the old style stops
        down.clear();
      }
      band = online ? withMySolo(m.stage) : m.stage;
      stage = current();
      claims = m.claims;
      roomClock = m.clock;
      roomOld = m.oldClock;
      playFrom = m.playFrom;
      roomDrop = m.drop;
      roomBonus = m.bonus;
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

import { STEP, stepsDue } from '../../shared/loop.ts';
import { between, SHOW_LATE, type Track } from '../track.ts';
import type { OpenView } from '../view.ts';
import { COLORS, type Figure, NOTHING, Painter, type Scene } from './draw.ts';
import { Keys } from './input.ts';
import type { FuseMsg } from './messages.ts';
import { Guess } from './predict.ts';
import { CLOSE_EVERY, CLOSE_FROM, closingOrder, type Dir, ROUND, W } from './rules.ts';

const WARN = 40; // steps that a cell blinks before it closes
const NO_BOMB = 10; // steps: a second press of Space for "ready" is not a bomb
const HATS = ['cap', 'pointed hat', 'crown', 'leaves'];

const PAGE = `
  <div class="fuse">
    <aside></aside>
    <div class="clock"></div>
    <div class="field"><canvas></canvas></div>
    <section class="board" hidden>
      <h2></h2>
      <ul></ul>
      <button type="button" tabindex="-1"></button>
      <label><input type="checkbox" tabindex="-1" /> Fill with bots</label>
      <p></p>
      <p class="keys"><b>W A S D</b> or arrows: walk &nbsp; <b>Space</b>: bomb</p>
    </section>
    <p class="note" hidden></p>
  </div>`;

/** Draws a room of the bomber game and sends the controls. */
export const openFuse: OpenView = (root, name) => {
  root.innerHTML = PAGE;
  const $ = <T extends HTMLElement>(q: string) => root.querySelector(q) as T;
  const ended = new AbortController();
  const painter = new Painter($<HTMLCanvasElement>('canvas'));
  const board = $('.board');
  const button = $<HTMLButtonElement>('.board button');
  const fill = $<HTMLInputElement>('.board input');
  const guess = new Guess();
  let send: ((m: object) => void) | null = null;
  let last: FuseMsg | null = null;
  let seq = 0;
  let bomb = false;
  /** After a lost connection this can be another round, with other people. */
  let back = false;
  let from = { x: 0, y: 0 };
  // After a correction by the server, slide to the right place instead of jumping.
  let off = { x: 0, y: 0 };
  let tracks: Track[] = [];
  let figures: Figure[] = [];

  const ready = () => last?.people.find((p) => p.name === name)?.ready ?? false;
  const toggle = () => send?.({ t: 'ready', on: !ready() });
  const keys = new Keys(() => {
    if (last?.phase === 'wait') toggle();
    else if (send && last?.phase === 'round' && last.round!.tick > NO_BOMB) bomb = true;
  }, ended.signal);
  button.addEventListener('click', () => {
    button.blur();
    toggle();
  });
  fill.addEventListener('change', () => {
    fill.blur();
    send?.({ t: 'bots', on: fill.checked });
  });

  const receive = (m: FuseMsg) => {
    const fresh = back || !m.round || m.round.tick < (last?.round?.tick ?? 0);
    back = false;
    if (fresh) {
      tracks = [];
      figures = [];
      off = { x: 0, y: 0 };
      bomb = false;
    }
    const old = fresh || !guess.me ? null : { x: guess.me.x, y: guess.me.y };
    guess.server(m);
    last = m;
    const me = guess.me;
    if (me && !old) from = { x: me.x, y: me.y };
    if (me && old) {
      const dx = old.x - me.x;
      const dy = old.y - me.y;
      from = { x: from.x - dx, y: from.y - dy };
      off = Math.hypot(dx, dy) < 2 ? { x: off.x + dx, y: off.y + dy } : { x: 0, y: 0 };
    }
    const at = performance.now();
    m.round?.fighters.forEach((f, i) => (tracks[i] = [...(tracks[i] ?? []).slice(-20), { at, x: f.x, y: f.y }]));
    page(m);
  };

  // The page parts change rarely, but a message comes 20 times per second.
  const texts = new Map<string, string>();
  const changed = (what: string, value: unknown) => {
    const text = JSON.stringify(value);
    if (texts.get(what) === text) return false;
    texts.set(what, text);
    return true;
  };

  const page = (m: FuseMsg) => {
    if (changed('seats', [m.seats, m.you, m.round?.fighters.map((f) => f.out)])) seats(m);
    const left = Math.max(0, Math.ceil((ROUND - (m.round?.tick ?? 0)) * STEP));
    const closing = (m.round?.tick ?? 0) >= CLOSE_FROM;
    const watching = m.phase === 'round' && m.you < 0;
    const clock = m.round ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}${closing ? '  The walls close in!' : watching ? '  You play in the next round' : ''}` : 'Short Fuse';
    if (changed('clock', clock)) {
      $('.clock').textContent = clock;
      $('.clock').classList.toggle('late', closing);
    }
    const note =
      m.phase === 'end'
        ? m.match ? `${m.match} wins the match!` : m.winner ? `${m.winner} wins the round` : 'A draw: nobody is left'
        : '';
    if (changed('note', note)) {
      $('.note').textContent = note;
      $('.note').hidden = !note;
    }
    if (changed('board', [m.phase === 'wait', m.people, m.bots])) lobby(m);
  };

  const seats = (m: FuseMsg) => {
    $('aside').replaceChildren(
      ...m.seats.map((s, i) => {
        const row = document.createElement('div');
        row.className = 'seat';
        row.classList.toggle('out', m.round?.fighters[i].out ?? false);
        row.style.borderColor = COLORS[i];
        const who = document.createElement('b');
        who.textContent = s.name;
        const wins = document.createElement('span');
        wins.textContent = '★'.repeat(s.wins) + '☆'.repeat(Math.max(0, 3 - s.wins));
        wins.setAttribute('aria-label', `${s.wins} wins`);
        const hat = document.createElement('small');
        hat.textContent = (i === m.you ? 'you, ' : '') + HATS[i];
        row.append(who, wins, hat);
        return row;
      }),
    );
  };

  const lobby = (m: FuseMsg) => {
    board.hidden = m.phase !== 'wait';
    board.querySelector('h2')!.textContent = 'Next round';
    board.querySelector('ul')!.replaceChildren(
      ...m.people.map((p) => {
        const row = document.createElement('li');
        row.textContent = `${p.ready ? '✔' : '…'} ${p.name}${p.away ? ' (connection lost)' : ''}`;
        row.classList.toggle('ready', p.ready);
        return row;
      }),
    );
    const on = m.people.find((p) => p.name === name)?.ready ?? false;
    button.textContent = on ? 'Not ready (Space)' : 'Ready (Space)';
    button.classList.toggle('on', on);
    fill.checked = m.bots;
    const here = m.people.filter((p) => !p.away);
    const wait = here.filter((p) => !p.ready).map((p) => p.name);
    board.querySelector('p')!.textContent =
      !m.bots && here.length < 2 ? 'Without bots a round needs 2 people.' : on ? `Waiting for ${wait.join(', ')}` : 'A round starts when everybody is ready.';
  };

  const step = () => {
    const me = guess.me;
    if (!send || back || !me || me.out) return; // back: the round on the screen may be over
    from = { x: me.x, y: me.y };
    const a = { seq: ++seq, dir: keys.dir, bomb };
    bomb = false;
    guess.local(a);
    send({ t: 'act', a });
  };

  const figure = (i: number, x: number, y: number, dir: Dir, out: boolean, dt: number): Figure => {
    const f = (figures[i] ??= { seat: i, name: last!.seats[i].name, x, y, dir: 3, walk: 0, out: null });
    const way = Math.abs(x - f.x) + Math.abs(y - f.y);
    f.walk = way > 0.003 ? f.walk + way : 0;
    if (dir) f.dir = dir;
    if (out) f.out = (f.out ?? -dt) + dt;
    else [f.x, f.y] = [x, y];
    return f;
  };

  const scene = (now: number, part: number, dt: number): Scene => {
    const r = last?.round;
    if (!r) return NOTHING;
    const n = Math.ceil((r.tick - CLOSE_FROM) / CLOSE_EVERY);
    const soon = closingOrder.slice(Math.max(0, n), Math.max(0, n + WARN / CLOSE_EVERY));
    return {
      cells: r.cells,
      closing: new Set(soon.map(([x, y]) => y * W + x)),
      bombs: guess.bombs(),
      flames: r.flames,
      gifts: r.gifts,
      figures: r.fighters.map((f, i) => {
        const me = i === last!.you ? guess.me : null;
        if (me) return figure(i, from.x + (me.x - from.x) * part + off.x, from.y + (me.y - from.y) * part + off.y, me.dir, f.out, dt);
        const p = i === last!.you ? f : between(tracks[i], now - SHOW_LATE);
        return figure(i, p.x, p.y, f.dir, f.out, dt);
      }),
    };
  };

  const due = stepsDue(performance.now());
  let lastStep = performance.now();
  let lastFrame = performance.now();
  const frame = () => {
    if (ended.signal.aborted) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(100, now - lastFrame);
    lastFrame = now;
    for (let n = due(now); n > 0; n--) {
      step();
      lastStep = now;
    }
    const fade = 0.88 ** (dt / 16);
    off = { x: off.x * fade, y: off.y * fade };
    painter.draw(scene(now, Math.min(1, (now - lastStep) / (STEP * 1000)), dt), now);
  };
  requestAnimationFrame(frame);

  if (new URLSearchParams(location.search).has('debug')) {
    (window as any).fuse = { state: () => last, me: () => guess.me, bombs: () => guess.bombs(), figures: () => figures };
  }
  return {
    receive,
    connect(s) {
      send = s;
      bomb = false;
      back = true;
      guess.forget(); // the server starts to count again
    },
    stop() {
      ended.abort();
      delete (window as any).fuse;
      root.replaceChildren();
    },
  };
};

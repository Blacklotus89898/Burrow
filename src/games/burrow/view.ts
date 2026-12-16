import { STEP, stepsDue } from '../../shared/loop.ts';
import type { OpenView } from '../view.ts';
import { Hud } from './hud.ts';
import { Controls } from './input.ts';
import type { BurrowMsg } from './messages.ts';
import { Predictor } from './predict.ts';
import { type Figure, Renderer } from './render.ts';
import type { Input } from './rules.ts';

const SHOW_LATE = 100; // ms: others are drawn slightly in the past, so that they move smoothly

type Track = { at: number; x: number; y: number }[];

const PAGE = `
  <canvas id="view"></canvas>
  <div id="players"></div>
  <div id="help">
    <b>A D</b> move &nbsp; <b>Space</b> jump &nbsp; <b>left mouse</b> dig &nbsp; <b>right mouse</b> place &nbsp;
    <b>1-8</b> choose &nbsp; <b>H</b> hide
  </div>
  <div id="item"></div>
  <div id="hotbar"></div>`;

/** Draws the game and sends the controls. */
export const openBurrow: OpenView = (root, name) => {
  root.innerHTML = PAGE;
  const ended = new AbortController();
  const view = new Renderer(root.querySelector('canvas')!);
  const controls = new Controls(root.querySelector('canvas')!, () => hud.toggleHelp(), ended.signal);
  const hud = new Hud(view.atlas, (slot) => (controls.slot = slot));
  let send: ((m: object) => void) | null = null;
  let game: Predictor | null = null;
  let seq = 0;
  const due = stepsDue(performance.now());
  let lastStep = performance.now();
  let from = { x: 0, y: 0 };
  // After a correction by the server, slide to the right place instead of jumping.
  let off = { x: 0, y: 0 };
  const tracks = new Map<string, Track>();
  const figures = new Map<string, Figure>();

  const receive = (m: BurrowMsg) => {
    if (m.t === 'world') {
      game = new Predictor(m.w, m.h, name);
      seq = 0;
      off = { x: 0, y: 0 };
      tracks.clear();
      return;
    }
    if (!game) return;
    const old = game.me && { ...game.me.body };
    game.server(m);
    const body = game.me?.body;
    if (body && !old) from = { x: body.x, y: body.y };
    if (body && old) {
      const dx = old.x - body.x;
      const dy = old.y - body.y;
      from = { x: from.x - dx, y: from.y - dy };
      off = Math.hypot(dx, dy) < 4 ? { x: off.x + dx, y: off.y + dy } : { x: 0, y: 0 };
    }
    if (m.t !== 'step') return;
    const at = performance.now();
    for (const o of m.others) {
      const t = tracks.get(o.name) ?? [];
      tracks.set(o.name, [...t.slice(-20), { at, x: o.x, y: o.y }]);
    }
    for (const n of tracks.keys()) if (!m.others.some((o) => o.name === n)) tracks.delete(n);
  };

  const target = () => {
    if (!controls.mouse) return null;
    const p = view.toWorld(controls.mouse.x, controls.mouse.y);
    return { x: Math.floor(p.x), y: Math.floor(p.y) };
  };

  const step = () => {
    if (!send || !game?.me) return;
    const t = target();
    const at: [number, number] | null = t && game.world.inside(t.x, t.y) ? [t.x, t.y] : null;
    const { left, right, jump, slot } = controls;
    const i: Input = {
      seq: ++seq, left, right, jump, slot,
      dig: controls.dig ? at : null,
      place: controls.place && !controls.dig ? at : null,
    };
    from = { x: game.me.body.x, y: game.me.body.y };
    game.local(i);
    send({ i });
  };

  const figure = (n: string, x: number, y: number, dt: number, dig: number | null): Figure => {
    const f = figures.get(n) ?? { name: n, x, y, flip: false, walk: 0, air: false, swing: 0 };
    figures.set(n, f);
    const dx = x - f.x;
    f.air = Math.abs(y - f.y) > 0.02 * (dt / 16);
    if (Math.abs(dx) > 0.003) {
      f.flip = dx < 0;
      f.walk += Math.abs(dx) * 2.6;
    } else f.walk = 0;
    if (dig !== null) {
      f.flip = dig < x;
      f.swing = (f.swing + dt * 0.018) % Math.PI || 0.01;
    } else f.swing = 0;
    f.x = x;
    f.y = y;
    return f;
  };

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
    if (!game?.me) return;
    const part = Math.min(1, (now - lastStep) / (STEP * 1000));
    const fade = 0.88 ** (dt / 16);
    off = { x: off.x * fade, y: off.y * fade };
    const { body, dig, slots } = game.me;
    const me = figure(
      name,
      from.x + (body.x - from.x) * part + off.x,
      from.y + (body.y - from.y) * part + off.y,
      dt,
      dig && dig.x + 0.5,
    );
    const others = [...tracks].map(([n, t]) => {
      const p = between(t, now - SHOW_LATE);
      return figure(n, p.x, p.y, dt, null);
    });
    view.draw(game, me, others, target());
    hud.update(slots, controls.slot, [name, ...tracks.keys()]);
  };

  requestAnimationFrame(frame);

  if (new URLSearchParams(location.search).has('debug')) {
    (window as any).burrow = {
      me: () => game?.me,
      block: (x: number, y: number) => game?.world.get(x, y),
      online: () => [name, ...tracks.keys()],
      screen: (x: number, y: number) => view.toScreen(x + 0.5, y + 0.5),
    };
  }
  return {
    receive,
    connect: (s) => void (send = s),
    stop() {
      ended.abort();
      delete (window as any).burrow;
      root.replaceChildren();
    },
  };
};

function between(t: Track, at: number): { x: number; y: number } {
  const i = t.findIndex((p) => p.at >= at);
  if (i <= 0) return i === 0 ? t[0] : t[t.length - 1];
  const a = t[i - 1];
  const b = t[i];
  const k = (at - a.at) / (b.at - a.at || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

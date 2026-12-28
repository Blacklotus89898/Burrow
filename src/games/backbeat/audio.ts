import { type Clock, clockAt, clockKey, nextBar } from './beat.ts';
import { placeSound } from './place.ts';
import { gateCatchUp, gateHeld, gateStop, type Hit, newPresses, planHits, planOn, type Remote, remoteHits, sameClock, type Segment } from './plan.ts';
import { ROLES, type Role, soundById } from './sounds.ts';
import { SLOTS, type Stage } from './stage.ts';
import { renderAll, renderHits } from './synth.ts';
import type { StyleId } from './styles/index.ts';

const TICK = 25; // ms
const KEEP = 64;
const ROOM_SECONDS = 1.8;
const GLIDE = 0.05; // s: how fast a moved character's sound follows
const SLACK = 0.05; // s: as in planOn, a clock moved this little is the same clock

export type Booked = (Segment & { kind: 'loop' }) | (Hit & { kind: 'hit' });

interface Chain {
  input: GainNode;
  pan: StereoPannerNode;
  room: GainNode;
  meter: AnalyserNode;
  placed: string;
}

/**
 * Books the stage's loops ahead on the AudioContext clock, and plays Hit and Gate presses. The
 * clocks come from outside (the room's, mapped to audio time): the old one plays until the new
 * one starts, while sounds for the new tempo are made.
 */
export class Player {
  private master: GainNode;
  private reverb: ConvolverNode;
  private chains: Chain[];
  private timer = 0;
  private bookedUntil = -Infinity; // start of the last bar booked, audio seconds
  private recent: Booked[] = [];
  private stopped: { slot: number; at: number }[] = [];
  private clock: Clock | null = null;
  private oldClock: Clock | null = null; // heard until the new tempo's first bar
  private rendered = new Map<string, Map<string, AudioBuffer>>(); // loop sounds by clockKey (style@bpm)
  private rendering = new Set<string>();
  private hits = new Map<StyleId, Map<string, AudioBuffer>>(); // hit sounds by style
  private renderingHits = new Set<StyleId>();
  private hitClock: Clock | null = null;
  private presses = newPresses();
  private remote = new Map<number, Remote>();
  private remoteGates = new Map<number, Remote>(); // online Gate presses, on the times the room gave
  private playFrom = -Infinity; // audio time from which stage.playing holds
  private gates = new Set<number>();
  private gateSources = new Map<number, AudioBufferSourceNode[]>();
  /** The stage to play: at a time on the audio clock, or now for presses and controls. */
  private getStage: (t?: number) => Stage = () => {
    throw new Error('not running');
  };

  constructor(
    private ctx: AudioContext,
    buffers: Map<string, AudioBuffer>,
    hits: Map<string, AudioBuffer>,
    first: Clock,
  ) {
    this.rendered.set(clockKey(first), buffers);
    this.hits.set(first.style ?? 'dusk', hits);
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -14;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(squash).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.room();
    this.reverb.connect(this.master);
    this.chains = Array.from({ length: SLOTS }, () => {
      const input = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const room = ctx.createGain();
      input.connect(pan).connect(this.master);
      pan.connect(room).connect(this.reverb);
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      input.connect(meter); // a tap only: the meter goes nowhere
      return { input, pan, room, meter, placed: '' };
    });
  }

  run(getStage: (t?: number) => Stage): void {
    this.getStage = getStage;
    this.timer = window.setInterval(() => this.tick(getStage()), TICK);
  }

  /** The clocks to play on, in audio seconds: old until cur starts (null when there is none), and
   *  when the last start or stop takes effect. */
  follow(old: Clock | null, cur: Clock, playFrom = -Infinity): void {
    this.oldClock = old;
    this.clock = cur;
    this.playFrom = playFrom;
  }

  private samples = new Float32Array(1024);
  /** How loud each role is now, 0-1: the loudest of its characters (for Bashboard). */
  levels(): Record<Role, number> {
    const out = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
    let stage: Stage;
    try {
      stage = this.getStage(this.ctx.currentTime);
    } catch {
      return out;
    }
    this.chains.forEach((chain, i) => {
      const role = soundById(stage.slots[i]?.sound ?? '')?.role;
      if (!role) return;
      chain.meter.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (const v of this.samples) sum += v * v;
      out[role] = Math.max(out[role], Math.min(1, Math.sqrt(sum / this.samples.length) * 3));
    });
    return out;
  }

  /** The clock bars are counted on, for drawing. */
  now(): Clock | null {
    return this.clock && clockAt(this.oldClock, this.clock, this.ctx.currentTime);
  }

  booked(): Booked[] {
    return this.recent;
  }

  /** Recent gate stops, for tests. */
  stops(): { slot: number; at: number }[] {
    return this.stopped;
  }

  /** A key or pointer went down or up on a Hit or Gate character. */
  press(slot: number, down: boolean): void {
    const mode = this.getStage().slots[slot]?.mode;
    if (down) {
      if (mode === 'hit') {
        this.presses.held.add(slot);
        this.presses.tapped.add(slot);
      }
      if (mode === 'gate' && !this.gates.has(slot)) {
        this.gates.add(slot);
        const c = this.playing();
        const booked = c ? nextBar(c, this.bookedUntil + SLACK) - 1 : -Infinity;
        const late = c && this.rendered.has(clockKey(c)) ? gateCatchUp(c, this.getStage(), slot, booked, this.ctx.currentTime, this.playFrom) : null;
        if (late) this.playGate({ ...late, key: clockKey(c!) });
      }
      return;
    }
    this.presses.held.delete(slot);
    if (this.gates.delete(slot)) this.stopGate(slot);
  }

  /** A press by somebody online, at a time on the audio clock that the room chose. */
  remotePress(slot: number, down: boolean, at: number): void {
    const mode = this.getStage().slots[slot]?.mode;
    if (mode === 'hit') {
      if (down) this.remote.set(slot, { from: at, until: null });
      else if (this.remote.has(slot)) this.remote.get(slot)!.until = at;
    } else if (mode === 'gate') {
      if (!down) {
        const r = this.remoteGates.get(slot);
        if (r && r.until === null) r.until = at;
        return this.stopGate(slot, at);
      }
      this.remoteGates.set(slot, { from: at, until: null });
      // Its first bar may be booked already (the message came late): add the piece if it is still ahead.
      if (!this.clock) return;
      const c = clockAt(this.oldClock, this.clock, at);
      const booked = nextBar(c, this.bookedUntil + SLACK) - 1;
      const late = this.rendered.has(clockKey(c)) ? gateCatchUp(c, this.getStage(), slot, booked, at, this.playFrom) : null;
      if (late && late.at >= this.ctx.currentTime) this.playGate({ ...late, key: clockKey(c) });
    }
  }

  /** Lets go of everything held: the window lost focus, or a held character changed. */
  releaseAll(): void {
    for (const slot of [...this.presses.held, ...this.gates]) this.press(slot, false);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private playing(): Clock | null {
    return this.clock && clockAt(this.oldClock, this.clock, this.ctx.currentTime);
  }

  private stopGate(slot: number, when?: number): void {
    const c = this.playing();
    if (!c) return;
    const at = when ?? gateStop(c, this.ctx.currentTime);
    for (const src of this.gateSources.get(slot) ?? []) src.stop(at); // one not yet started never plays
    this.gateSources.delete(slot);
    this.stopped = [...this.stopped, { slot, at }].slice(-16);
  }

  private tick(stage: Stage): void {
    const cur = this.clock;
    if (!cur) return;
    const playingNow = clockAt(this.oldClock, cur, this.ctx.currentTime);
    this.render(playingNow); // the one playing first: a page that comes in while a switch waits
    if (playingNow !== cur) this.render(cur);
    const now = this.ctx.currentTime;
    this.place(this.getStage(now));
    for (const [slot, g] of this.remoteGates)
      if (stage.slots[slot]?.mode !== 'gate' || (g.until !== null && g.until < now)) this.remoteGates.delete(slot);
    const held = (slot: number, at: number) => this.gates.has(slot) || gateHeld(this.remoteGates.get(slot), at);
    const r = planOn(this.oldClock, cur, (t) => this.getStage(t), this.bookedUntil, now, held, (k) => this.rendered.has(clockKey(k)), this.playFrom);
    this.bookedUntil = r.bookedUntil;
    for (const seg of r.segments) {
      if (stage.slots[seg.slot].mode === 'gate') this.playGate(seg);
      else this.play(this.rendered.get(seg.key)?.get(seg.sound), seg.slot, seg.at, seg.offset, seg.length);
    }
    const c = clockAt(this.oldClock, cur, now);
    if (!sameClock(this.hitClock, c)) this.presses.last.clear(); // beat numbers start again on another clock
    this.hitClock = c;
    const hits = [...planHits(c, stage, this.presses, now), ...remoteHits(this.oldClock, cur, stage, this.remote, now)];
    // A hit sounds in the style playing when it lands; none until that style's hits are made.
    for (const h of hits) this.play(this.hits.get(clockAt(this.oldClock, cur, h.at + SLACK).style ?? 'dusk')?.get(`${h.sound}:${h.chord}`), h.slot, h.at);
    const added: Booked[] = [...r.segments.map((s) => ({ ...s, kind: 'loop' as const })), ...hits.map((h) => ({ ...h, kind: 'hit' as const }))];
    if (added.length) this.recent = [...this.recent, ...added].slice(-KEEP);
  }

  /** Plays a Gate's piece and keeps its source, so a release can stop it. */
  private playGate(seg: Segment & { key: string }): void {
    const src = this.play(this.rendered.get(seg.key)?.get(seg.sound), seg.slot, seg.at, seg.offset, seg.length);
    if (!src) return;
    const list = this.gateSources.get(seg.slot) ?? [];
    list.push(src);
    src.onended = () => list.splice(list.indexOf(src), 1);
    this.gateSources.set(seg.slot, list);
  }

  private play(buffer: AudioBuffer | undefined, slot: number, at: number, offset = 0, length?: number): AudioBufferSourceNode | null {
    if (!buffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.chains[slot].input);
    if (length === undefined) src.start(at, offset);
    else src.start(at, offset, length);
    return src;
  }

  /** Moves each character's sound to where it stands. */
  private place(stage: Stage): void {
    const now = this.ctx.currentTime;
    stage.slots.forEach((slot, i) => {
      const chain = this.chains[i];
      const key = `${slot.x},${slot.y}`;
      if (chain.placed === key) return;
      chain.placed = key;
      const p = placeSound(slot.x, slot.y);
      chain.input.gain.setTargetAtTime(p.volume, now, GLIDE);
      chain.pan.pan.setTargetAtTime(p.pan, now, GLIDE);
      chain.room.gain.setTargetAtTime(p.room, now, GLIDE);
    });
  }

  /** A room made in code: decaying noise, a little longer on the right for width. */
  private room(): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const b = this.ctx.createBuffer(2, Math.ceil(ROOM_SECONDS * rate), rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** (ch ? 2.6 : 3);
    }
    return b;
  }

  /** Makes a clock's loop sounds (its style at its tempo) and its style's hits once; keeps only
   *  those of the clocks in use. */
  private render(c: Clock): void {
    const style = c.style ?? 'dusk';
    const inUse = () => [this.clock, this.oldClock].filter((x): x is Clock => !!x);
    if (!this.hits.has(style) && !this.renderingHits.has(style)) {
      this.renderingHits.add(style);
      renderHits(style, this.ctx.sampleRate)
        .then((b) => {
          this.hits.set(style, b);
          const styles = new Set(inUse().map((x) => x.style ?? 'dusk'));
          for (const k of this.hits.keys()) if (!styles.has(k)) this.hits.delete(k);
        })
        .catch(() => {}) // tried again on the next tick
        .finally(() => this.renderingHits.delete(style));
    }
    const key = clockKey(c);
    if (this.rendered.has(key) || this.rendering.has(key)) return;
    this.rendering.add(key);
    renderAll(style, c.bpm, this.ctx.sampleRate)
      .then((b) => {
        this.rendered.set(key, b);
        const keys = new Set(inUse().map(clockKey));
        for (const k of this.rendered.keys()) if (!keys.has(k)) this.rendered.delete(k);
      })
      .catch(() => {}) // tried again on the next tick
      .finally(() => this.rendering.delete(key));
  }
}

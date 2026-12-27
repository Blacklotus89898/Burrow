import { barStart, type Clock, clockAt, nextBar } from './beat.ts';
import { placeSound } from './place.ts';
import { AHEAD, gateCatchUp, gateStop, type Hit, newPresses, plan, planHits, type Segment } from './plan.ts';
import { ROLES, type Role, soundById } from './sounds.ts';
import { SLOTS, type Stage } from './stage.ts';
import { renderAll } from './synth.ts';

const TICK = 25; // ms
const KEEP = 64;
const ROOM_SECONDS = 1.8;
const GLIDE = 0.05; // s: how fast a moved character's sound follows

export type Booked = (Segment & { kind: 'loop' }) | (Hit & { kind: 'hit' });

interface Chain {
  input: GainNode;
  pan: StereoPannerNode;
  room: GainNode;
  meter: AnalyserNode;
  placed: string;
}

/** Books the stage's loops ahead on the AudioContext clock, and plays Hit and Gate presses. */
export class Player {
  private master: GainNode;
  private reverb: ConvolverNode;
  private chains: Chain[];
  private timer = 0;
  private bookedBar = -Infinity;
  private recent: Booked[] = [];
  private stopped: { slot: number; at: number }[] = [];
  private clock: Clock | null = null;
  private oldClock: Clock | null = null; // heard until the new tempo's first bar
  private rendering = false;
  private presses = newPresses();
  private gates = new Set<number>();
  private gateSources = new Map<number, AudioBufferSourceNode[]>();
  private getStage: () => Stage = () => {
    throw new Error('not running');
  };

  constructor(
    private ctx: AudioContext,
    private buffers: Map<string, AudioBuffer>,
    private hits: Map<string, AudioBuffer>,
  ) {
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

  run(getStage: () => Stage, clock: Clock): void {
    this.getStage = getStage;
    this.clock = clock;
    this.timer = window.setInterval(() => this.tick(getStage()), TICK);
  }

  private samples = new Float32Array(1024);
  /** How loud each role is now, 0-1: the loudest of its characters (for Bashboard). */
  levels(): Record<Role, number> {
    const out = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
    let stage: Stage;
    try {
      stage = this.getStage();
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
        const late = this.clock && !this.rendering ? gateCatchUp(this.clock, this.getStage(), slot, this.bookedBar, this.ctx.currentTime) : null;
        if (late) this.playGate(late);
      }
      return;
    }
    this.presses.held.delete(slot);
    if (this.gates.delete(slot)) this.stopGate(slot);
  }

  /** Lets go of everything held: the window lost focus, or a held character changed. */
  releaseAll(): void {
    for (const slot of [...this.presses.held, ...this.gates]) this.press(slot, false);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private stopGate(slot: number): void {
    if (!this.clock) return;
    const at = gateStop(this.clock, this.ctx.currentTime);
    for (const src of this.gateSources.get(slot) ?? []) src.stop(at); // one not yet started never plays
    this.gateSources.delete(slot);
    this.stopped = [...this.stopped, { slot, at }].slice(-16);
  }

  private tick(stage: Stage): void {
    const c = this.clock;
    if (!c || this.rendering) return;
    if (stage.bpm !== c.bpm) return void this.retempo(stage.bpm);
    this.place(stage);
    const now = this.ctx.currentTime;
    const r = plan(c, stage, this.bookedBar, now, this.gates);
    this.bookedBar = r.booked;
    for (const seg of r.segments) {
      if (stage.slots[seg.slot].mode === 'gate') this.playGate(seg);
      else this.play(this.buffers.get(seg.sound), seg.slot, seg.at, seg.offset, seg.length);
    }
    const hits = planHits(c, stage, this.presses, now);
    for (const h of hits) this.play(this.hits.get(`${h.sound}:${h.chord}`), h.slot, h.at);
    const added: Booked[] = [...r.segments.map((s) => ({ ...s, kind: 'loop' as const })), ...hits.map((h) => ({ ...h, kind: 'hit' as const }))];
    if (added.length) this.recent = [...this.recent, ...added].slice(-KEEP);
  }

  /** Plays a Gate's piece and keeps its source, so a release can stop it. */
  private playGate(seg: Segment): void {
    const src = this.play(this.buffers.get(seg.sound), seg.slot, seg.at, seg.offset, seg.length);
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

  /** New sounds for the new tempo; the new clock starts on the bar after they are ready. */
  private async retempo(bpm: number): Promise<void> {
    this.rendering = true;
    try {
      this.buffers = await renderAll(bpm, this.ctx.sampleRate);
      const old = this.clock!;
      const start = barStart(old, nextBar(old, this.ctx.currentTime + AHEAD));
      this.oldClock = clockAt(this.oldClock, old, this.ctx.currentTime);
      this.clock = { start, bpm };
      this.bookedBar = -Infinity;
      this.presses.last.clear(); // beat numbers start again on the new clock
    } finally {
      this.rendering = false;
    }
  }
}

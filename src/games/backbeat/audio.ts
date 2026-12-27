import { barStart, type Clock, nextBar } from './beat.ts';
import { AHEAD, plan, type Segment } from './plan.ts';
import type { Stage } from './stage.ts';
import { renderAll } from './synth.ts';

const TICK = 25; // ms
const KEEP = 64;

/** Books the stage's loops ahead on the AudioContext clock, one bar at a time. */
export class Player {
  private master: GainNode;
  private timer = 0;
  private bookedBar = -Infinity;
  private recent: Segment[] = [];
  private clock: Clock | null = null;
  private rendering = false;

  constructor(
    private ctx: AudioContext,
    private buffers: Map<string, AudioBuffer>,
  ) {
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -14;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(squash).connect(ctx.destination);
  }

  run(getStage: () => Stage, clock: Clock): void {
    this.clock = clock;
    this.timer = window.setInterval(() => this.tick(getStage()), TICK);
  }

  /** The clock bars are counted on, for drawing. */
  now(): Clock | null {
    return this.clock;
  }

  booked(): Segment[] {
    return this.recent;
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private tick(stage: Stage): void {
    const c = this.clock;
    if (!c || this.rendering) return;
    if (stage.bpm !== c.bpm) return void this.retempo(stage.bpm);
    const r = plan(c, stage, this.bookedBar, this.ctx.currentTime);
    this.bookedBar = r.booked;
    for (const seg of r.segments) {
      const buffer = this.buffers.get(seg.sound);
      if (!buffer) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.master);
      src.start(seg.at, seg.offset, seg.length);
    }
    this.recent = [...this.recent, ...r.segments].slice(-KEEP);
  }

  /** New sounds for the new tempo; the new clock starts on the bar after they are ready. */
  private async retempo(bpm: number): Promise<void> {
    this.rendering = true;
    try {
      this.buffers = await renderAll(bpm, this.ctx.sampleRate);
      const old = this.clock!;
      const start = barStart(old, nextBar(old, this.ctx.currentTime + AHEAD));
      this.clock = { start, bpm };
      this.bookedBar = -Infinity;
    } finally {
      this.rendering = false;
    }
  }
}

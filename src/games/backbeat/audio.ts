import { barAt, barLength, barStart, type Clock, clockAt, clockKey, LOOP_BARS, nextBar, type Part } from './beat.ts';
import { placeSound } from './place.ts';
import { gateCatchUp, gateHeld, gateStop, type Hit, newPresses, planHits, planOn, type Remote, remoteHits, sameClock, type Segment } from './plan.ts';
import { ROLES, type Role, soundById } from './sounds.ts';
import { SLOTS, type Stage } from './stage.ts';
import { styleOf } from './styles/index.ts';
import { renderAll, renderBonus, renderHits } from './synth.ts';
import { AHEAD } from './plan.ts';

const TICK = 25; // ms
const KEEP = 64;
const ROOM_SECONDS = 1.8;
const GLIDE = 0.05; // s: how fast a moved character's sound follows
const SLACK = 0.05; // s: as in planOn, a clock moved this little is the same clock

/** The same bonus: a re-sync moves its start a little, but a bonus starts on a bar line. */
export const sameBonus = (a: { id: string; at: number } | null, b: { id: string; at: number }): boolean => !!a && a.id === b.id && Math.abs(a.at - b.at) < SLACK;

/** A combo's bonus as this page plays it: audio times, and the clock key of each bar booked. */
export type PlayedBonus = { id: string; at: number; until: number; keys: string[] };

export type Booked = (Segment & { kind: 'loop' }) | (Hit & { kind: 'hit' });

interface Chain {
  input: GainNode;
  drop: GainNode; // dips for a Drop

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
  private hits = new Map<string, Map<string, AudioBuffer>>(); // hit sounds by style and part (hitKey)
  private renderingHits = new Set<string>();
  private chorusHeld = false; // tests: chorus sounds are not made while this holds
  private dropped: { at: number; until: number; slots: number[] }[] = [];
  private dropAt: number | null = null;
  private bonusTunes = new Map<string, Map<string, AudioBuffer>>(); // bonus tunes by clockKey
  private renderingBonus = new Set<string>();
  private bonusChain: { input: GainNode; drop: GainNode };
  private bonusAt: { id: string; at: number } | null = null;
  private played: PlayedBonus[] = [];
  private bonusBar = -Infinity; // start of the last bonus bar booked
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
    this.hits.set(hitKey(first), hits);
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
      const drop = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const room = ctx.createGain();
      input.connect(drop).connect(pan).connect(this.master);
      pan.connect(room).connect(this.reverb);
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      drop.connect(meter); // a tap only: the meter goes nowhere
      return { input, drop, pan, room, meter, placed: '' };
    });
    // The bonus tune plays over the band, in the middle, with a little room.
    const bIn = ctx.createGain();
    const bDrop = ctx.createGain();
    const bRoom = ctx.createGain();
    bRoom.gain.value = 0.2;
    bIn.connect(bDrop).connect(this.master);
    bDrop.connect(bRoom).connect(this.reverb);
    this.bonusChain = { input: bIn, drop: bDrop };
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

  /** A Drop: from `at` (audio seconds, a bar line) for one bar, every character that does not hold
   *  a Beat is silent. null: none. A changed drop undoes the dips booked for the last one. */
  drop(at: number | null): void {
    // The page's map from room time to audio time moves a little with each clock ping: the same drop.
    if (at === this.dropAt || (at !== null && this.dropAt !== null && Math.abs(at - this.dropAt) < 0.01)) return;
    this.dropAt = at;
    const now = this.ctx.currentTime;
    for (const c of this.chains) {
      c.drop.gain.cancelScheduledValues(0);
      c.drop.gain.setValueAtTime(1, now);
    }
    if (at === null || !this.clock) return void (this.dropped = []);
    const until = at + barLength(clockAt(this.oldClock, this.clock, at + SLACK).bpm);
    if (until <= now) return void (this.dropped = []);
    const slots = this.getStage(at).slots.flatMap((x, i) => (soundById(x.sound ?? '')?.role === 'beats' ? [] : [i]));
    const ramp = 0.005;
    for (const i of slots) {
      const g = this.chains[i].drop.gain;
      if (at - ramp > now) {
        g.setValueAtTime(1, at - ramp);
        g.linearRampToValueAtTime(0, at);
      } else g.setValueAtTime(0, now); // joined during the dropped bar
      g.setValueAtTime(0, until - ramp);
      g.linearRampToValueAtTime(1, until);
    }
    this.dropped = [{ at, until, slots }];
    const g = this.bonusChain.drop.gain; // the bonus is not a beat: it dips too
    if (at - ramp > now) {
      g.setValueAtTime(1, at - ramp);
      g.linearRampToValueAtTime(0, at);
    } else g.setValueAtTime(0, now);
    g.setValueAtTime(0, until - ramp);
    g.linearRampToValueAtTime(1, until);
  }

  /** The room's bonus on the audio clock, or null. Its 4 bars play from `at`, each in the part
   *  playing then; bars of another style or tempo, or after the band stops, are not played. */
  bonus(b: { id: string; at: number } | null): void {
    if (b && sameBonus(this.bonusAt, b)) return;
    if (!b) {
      if (this.bonusAt) this.cutBonus();
      this.bonusAt = null;
      return;
    }
    if (this.bonusAt) this.cutBonus();
    this.bonusAt = b;
    this.bonusBar = -Infinity;
    const c = this.clock && clockAt(this.oldClock, this.clock, b.at + SLACK);
    const until = c ? b.at + 2 * LOOP_BARS * barLength(c.bpm) : b.at;
    this.played = [...this.played, { id: b.id, at: b.at, until, keys: [] }].slice(-4);
  }

  /** A find: a short rising arpeggio on the style's first chord, over the band. */
  sting(): void {
    const style = styleOf(this.clock?.style ?? 'dusk');
    const notes = [...style.chords[0]].sort((x, y) => x - y);
    const t0 = this.ctx.currentTime + 0.02;
    [...notes, notes[0] + 12].forEach((n, i) => {
      const at = t0 + i * 0.07;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = 440 * 2 ** ((n + 12 - 69) / 12);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.18, at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.35);
      o.connect(g).connect(this.master);
      o.start(at);
      o.stop(at + 0.4);
    });
    this.stings++;
  }

  /** How many stings played, for tests. */
  stings = 0;

  /** The bonuses this page booked, for tests. */
  bonuses(): PlayedBonus[] {
    return this.played;
  }

  /** The combo whose bonus is sounding now, for drawing. */
  bonusNow(): string | null {
    const p = this.played.at(-1);
    const t = this.ctx.currentTime;
    return p && this.bonusAt && t >= p.at && t < p.until ? p.id : null;
  }

  private bonusSources: { src: AudioBufferSourceNode; at: number }[] = [];
  /** A bonus taken back: bars not started yet are let go; the one playing ends now. */
  private cutBonus(): void {
    const now = this.ctx.currentTime;
    for (const { src, at } of this.bonusSources) {
      try {
        src.stop(Math.max(now, at));
      } catch {
        // already ended
      }
    }
    this.bonusSources = [];
    const p = this.played.at(-1);
    if (p && p.until > now) p.until = Math.max(p.at, now);
  }

  /** The start of the bar after the one starting at t: the new clock's start if it comes first. */
  private barAfter(t: number): number {
    const c = clockAt(this.oldClock, this.clock!, t + SLACK);
    const next = barStart(c, barAt(c, t + SLACK) + 1);
    const start = this.clock!.start;
    return start > t + SLACK && start < next - SLACK ? start : next;
  }

  private tickBonus(): void {
    const b = this.bonusAt;
    const p = this.played.at(-1);
    if (!b || !p || !this.clock) return;
    const first = clockAt(this.oldClock, this.clock, b.at + SLACK);
    const now = this.ctx.currentTime;
    for (;;) {
      const at = this.bonusBar === -Infinity ? b.at : this.barAfter(this.bonusBar);
      if (at >= p.until - SLACK || at >= now + AHEAD) return;
      this.bonusBar = at;
      const cc = clockAt(this.oldClock, this.clock, at + SLACK);
      if ((cc.style ?? 'dusk') !== (first.style ?? 'dusk') || cc.bpm !== first.bpm || !this.getStage(at).playing) {
        p.until = Math.min(p.until, at); // another style or tempo, or the band stopped: the bonus ends
        return;
      }
      if (at < now - 0.01) continue; // a bar that already started is skipped (a page that joined late)
      const key = clockKey(cc);
      const made = this.bonusTunes.has(key) ? key : key.replace('#chorus', '');
      const buffer = this.bonusTunes.get(made)?.get(b.id);
      if (!buffer) continue;
      const len = barLength(cc.bpm);
      const inLoop = ((barAt(cc, at + SLACK) % LOOP_BARS) + LOOP_BARS) % LOOP_BARS;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.bonusChain.input);
      src.start(at, inLoop * len, len);
      this.bonusSources = [...this.bonusSources.filter((x) => x.at > now - 2 * len), { src, at }];
      p.keys.push(made);
    }
  }

  /** The dips booked for the drop, for tests. */
  drops(): { at: number; until: number; slots: number[] }[] {
    return this.dropped;
  }

  /** Both parts of the latest clock are made: a Switch will be heard at once. */
  chorusReady(): boolean {
    if (!this.clock) return false;
    return (['verse', 'chorus'] as Part[]).every((part) => this.rendered.has(clockKey({ ...this.clock!, part })));
  }

  /** The loudest sample of each loop made for a clock key, for tests. */
  madePeaks(key: string): Record<string, number> | null {
    const made = this.rendered.get(key);
    if (!made) return null;
    const out: Record<string, number> = {};
    for (const [sound, b] of made) {
      let peak = 0;
      for (let ch = 0; ch < b.numberOfChannels; ch++) for (const v of b.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
      out[sound] = peak;
    }
    return out;
  }

  /** Tests: while on, chorus sounds are not made, so a page plays the verse in their place. */
  holdChorus(on: boolean): void {
    this.chorusHeld = on;
  }

  /** The key of the loop sounds to play for a clock key: its own, else the same clock's verse. */
  private made(key: string): string | undefined {
    if (this.rendered.has(key)) return key;
    const verse = key.replace('#chorus', '');
    return this.rendered.has(verse) ? verse : undefined;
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
        const key = c && this.made(clockKey(c));
        const late = c && key ? gateCatchUp(c, this.getStage(), slot, booked, this.ctx.currentTime, this.playFrom) : null;
        if (late) this.playGate({ ...late, key: key! });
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
      const key = this.made(clockKey(c));
      const late = key ? gateCatchUp(c, this.getStage(), slot, booked, at, this.playFrom) : null;
      if (late && late.at >= this.ctx.currentTime) this.playGate({ ...late, key: key! });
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
    const r = planOn(this.oldClock, cur, (t) => this.getStage(t), this.bookedUntil, now, held, (k) => !!this.made(clockKey(k)), this.playFrom);
    this.bookedUntil = r.bookedUntil;
    for (const seg of r.segments) seg.key = this.made(seg.key)!; // a chorus not made yet plays the verse
    for (const seg of r.segments) {
      if (stage.slots[seg.slot].mode === 'gate') this.playGate(seg);
      else this.play(this.rendered.get(seg.key)?.get(seg.sound), seg.slot, seg.at, seg.offset, seg.length);
    }
    const c = clockAt(this.oldClock, cur, now);
    if (!sameClock(this.hitClock, c)) this.presses.last.clear(); // beat numbers start again on another clock
    this.hitClock = c;
    const hits = [...planHits(c, stage, this.presses, now), ...remoteHits(this.oldClock, cur, stage, this.remote, now)];
    // A hit sounds in the style playing when it lands; none until that style's hits are made.
    for (const h of hits) {
      const at = clockAt(this.oldClock, cur, h.at + SLACK);
      const set = this.hits.get(hitKey(at)) ?? this.hits.get(hitKey({ ...at, part: 'verse' }));
      this.play(set?.get(`${h.sound}:${h.chord}`), h.slot, h.at);
    }
    const added: Booked[] = [...r.segments.map((s) => ({ ...s, kind: 'loop' as const })), ...hits.map((h) => ({ ...h, kind: 'hit' as const }))];
    if (added.length) this.recent = [...this.recent, ...added].slice(-KEEP);
    this.tickBonus();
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

  /** Makes a clock's loop sounds (its style at its tempo, in its own part first, then the other
   *  part) and their hits once; keeps only those of the clocks in use, in both parts. */
  private render(c: Clock): void {
    const own: Part = c.part ?? 'verse';
    this.renderPart(c, own);
    if (this.rendered.has(clockKey(c))) this.renderPart(c, own === 'verse' ? 'chorus' : 'verse');
  }

  private renderPart(c: Clock, part: Part): void {
    if (part === 'chorus' && this.chorusHeld) return;
    const style = c.style ?? 'dusk';
    const at = { ...c, part };
    const inUse = () => [this.clock, this.oldClock].filter((x): x is Clock => !!x).flatMap((x) => (['verse', 'chorus'] as Part[]).map((p) => ({ ...x, part: p })));
    const hk = hitKey(at);
    if (!this.hits.has(hk) && !this.renderingHits.has(hk)) {
      this.renderingHits.add(hk);
      renderHits(style, this.ctx.sampleRate, part)
        .then((b) => {
          this.hits.set(hk, b);
          const keys = new Set(inUse().map(hitKey));
          for (const k of this.hits.keys()) if (!keys.has(k)) this.hits.delete(k);
        })
        .catch(() => {}) // tried again on the next tick
        .finally(() => this.renderingHits.delete(hk));
    }
    const key = clockKey(at);
    if (!this.bonusTunes.has(key) && !this.renderingBonus.has(key)) {
      this.renderingBonus.add(key);
      renderBonus(style, c.bpm, this.ctx.sampleRate, part)
        .then((b) => {
          this.bonusTunes.set(key, b);
          const keys = new Set(inUse().map(clockKey));
          for (const k of this.bonusTunes.keys()) if (!keys.has(k)) this.bonusTunes.delete(k);
        })
        .catch(() => {}) // tried again on the next tick
        .finally(() => this.renderingBonus.delete(key));
    }
    if (this.rendered.has(key) || this.rendering.has(key)) return;
    this.rendering.add(key);
    const other = this.rendered.get(clockKey({ ...c, part: part === 'verse' ? 'chorus' : 'verse' }));
    renderAll(style, c.bpm, this.ctx.sampleRate, part, other)
      .then((b) => {
        this.rendered.set(key, b);
        const keys = new Set(inUse().map(clockKey));
        for (const k of this.rendered.keys()) if (!keys.has(k)) this.rendered.delete(k);
      })
      .catch(() => {}) // tried again on the next tick
      .finally(() => this.rendering.delete(key));
  }
}

/** Hit sounds differ by style and part. */
const hitKey = (c: Clock): string => `${c.style ?? 'dusk'}${c.part === 'chorus' ? '#chorus' : ''}`;

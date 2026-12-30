import { barLength, LOOP_BARS, type Part } from './beat.ts';
import { type Kit, STEPS } from './kit.ts';
import { SOUNDS } from './sounds.ts';
import { type StyleId, styleOf } from './styles/index.ts';

/** Our own sounds, made in code: each style's recipes, rendered for a tempo. */

function kit(ctx: OfflineAudioContext, sampleRate: number, step: number, style: StyleId, part: Part): Kit {
  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = styleOf(style);
  const c = part === 'chorus' ? s.chorus : s;
  return { ctx, out: ctx.destination, step, noise, chords: c.chords, roots: c.roots };
}

/** Renders every loop of a style for this tempo, in a part. Beats do not use chords: given the
 *  other part's sounds, its b1..b5 are reused instead of made again. */
export async function renderAll(style: StyleId, bpm: number, sampleRate = 44100, part: Part = 'verse', beats?: Map<string, AudioBuffer>): Promise<Map<string, AudioBuffer>> {
  const length = Math.ceil(LOOP_BARS * barLength(bpm) * sampleRate);
  const step = barLength(bpm) / STEPS;
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    SOUNDS.map(async (s) => {
      const reuse = s.role === 'beats' ? beats?.get(s.id) : undefined;
      if (reuse) return void out.set(s.id, reuse);
      const ctx = new OfflineAudioContext(2, length, sampleRate);
      const st = styleOf(style);
      const loop = (part === 'chorus' && st.chorus.loops[s.id]) || st.loops[s.id];
      loop(kit(ctx, sampleRate, step, style, part));
      out.set(s.id, await ctx.startRendering());
    }),
  );
  return out;
}

/** Renders each combo's bonus tune of a style, one loop long (the player plays it twice). Key: combo id. */
export async function renderBonus(style: StyleId, bpm: number, sampleRate = 44100, part: Part = 'verse'): Promise<Map<string, AudioBuffer>> {
  const length = Math.ceil(LOOP_BARS * barLength(bpm) * sampleRate);
  const step = barLength(bpm) / STEPS;
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    styleOf(style).combos.map(async (c) => {
      const ctx = new OfflineAudioContext(2, length, sampleRate);
      c.bonus[part](kit(ctx, sampleRate, step, style, part));
      out.set(c.id, await ctx.startRendering());
    }),
  );
  return out;
}

const HIT_LENGTH = 0.8; // s

/** Renders each sound's hit of a style on each of its 4 chords. Key: `${soundId}:${chord}`. */
export async function renderHits(style: StyleId, sampleRate = 44100, part: Part = 'verse'): Promise<Map<string, AudioBuffer>> {
  const CHORDS = styleOf(style).chords;
  const out = new Map<string, AudioBuffer>();
  const jobs: Promise<void>[] = [];
  for (const s of SOUNDS)
    for (let chord = 0; chord < CHORDS.length; chord++) {
      // Drums sound the same on every chord: render once, store under all 4 keys.
      if (s.role === 'beats' && chord > 0) continue;
      jobs.push(
        (async () => {
          const ctx = new OfflineAudioContext(2, Math.ceil(HIT_LENGTH * sampleRate), sampleRate);
          styleOf(style).hits[s.id](kit(ctx, sampleRate, 0, style, part), chord);
          const buffer = await ctx.startRendering();
          for (let c = chord; c < (s.role === 'beats' ? CHORDS.length : chord + 1); c++) out.set(`${s.id}:${c}`, buffer);
        })(),
      );
    }
  await Promise.all(jobs);
  return out;
}

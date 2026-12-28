import { barLength, LOOP_BARS } from './beat.ts';
import { type Kit, STEPS } from './kit.ts';
import { SOUNDS } from './sounds.ts';
import { type StyleId, styleOf } from './styles/index.ts';

/** Our own sounds, made in code: each style's recipes, rendered for a tempo. */

function kit(ctx: OfflineAudioContext, sampleRate: number, step: number, style: StyleId): Kit {
  const noise = ctx.createBuffer(1, sampleRate, sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = styleOf(style);
  return { ctx, out: ctx.destination, step, noise, chords: s.chords, roots: s.roots };
}

/** Renders every loop of a style for this tempo. */
export async function renderAll(style: StyleId, bpm: number, sampleRate = 44100): Promise<Map<string, AudioBuffer>> {
  const length = Math.ceil(LOOP_BARS * barLength(bpm) * sampleRate);
  const step = barLength(bpm) / STEPS;
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    SOUNDS.map(async (s) => {
      const ctx = new OfflineAudioContext(2, length, sampleRate);
      styleOf(style).loops[s.id](kit(ctx, sampleRate, step, style));
      out.set(s.id, await ctx.startRendering());
    }),
  );
  return out;
}

const HIT_LENGTH = 0.8; // s

/** Renders each sound's hit of a style on each of its 4 chords. Key: `${soundId}:${chord}`. */
export async function renderHits(style: StyleId, sampleRate = 44100): Promise<Map<string, AudioBuffer>> {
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
          styleOf(style).hits[s.id](kit(ctx, sampleRate, 0, style), chord);
          const buffer = await ctx.startRendering();
          for (let c = chord; c < (s.role === 'beats' ? CHORDS.length : chord + 1); c++) out.set(`${s.id}:${c}`, buffer);
        })(),
      );
    }
  await Promise.all(jobs);
  return out;
}

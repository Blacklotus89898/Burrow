import { dusk } from './dusk.ts';
import type { Style } from './index.ts';

/** Lo-fi: slow and warm, over Dm7 G7 Cmaj7 Am7 (3 notes each, no 5th). */
export const lofi: Style = {
  id: 'lofi',
  name: 'Lo-fi',
  tempo: 80,
  tint: '#3a2e2a',
  chords: [
    [62, 65, 72], // Dm7: D F C
    [55, 59, 65], // G7: G B F
    [60, 64, 71], // Cmaj7: C E B
    [57, 60, 67], // Am7: A C G
  ],
  roots: [38, 43, 36, 45],
  names: {
    b1: 'Pillow', b2: 'Dust', b3: 'Brush', b4: 'Snap', b5: 'Crackle',
    l1: 'Round', l2: 'Nod', l3: 'Stroll', l4: 'Murmur', l5: 'Throb',
    c1: 'Keys', c2: 'Drip', c3: 'Haze', c4: 'Bell', c5: 'Tape',
    v1: 'Doo', v2: 'Mmm', v3: 'Yeah', v4: 'Lull', v5: 'Sigh',
  },
  // Dusk's recipes on Lo-fi's chords until Lo-fi's own sounds land (Task 6).
  loops: dusk.loops,
  hits: dusk.hits,
};

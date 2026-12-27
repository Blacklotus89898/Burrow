import { expect, test } from 'vitest';
import { BackbeatRoom } from '../src/games/backbeat/room.ts';

test('each player has an own stage, kept over a lost connection', () => {
  const room = new BackbeatRoom();
  const got: Record<string, any[]> = { A: [], B: [] };
  room.join('A', (m) => got.A.push(structuredClone(m)));
  room.join('B', (m) => got.B.push(structuredClone(m)));
  expect(room.input('A', { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
  expect(got.A.at(-1).stage.slots[0].sound).toBe('b1');
  expect(got.B.at(-1).stage.slots[0].sound).toBeNull();
  room.leave('A', true);
  room.join('A', (m) => got.A.push(structuredClone(m)));
  expect(got.A.at(-1).stage.slots[0].sound).toBe('b1');
  room.leave('A', false);
  room.join('A', (m) => got.A.push(structuredClone(m)));
  expect(got.A.at(-1).stage.slots[0].sound).toBeNull();
});

test('a bad input is refused and answered with nothing', () => {
  const room = new BackbeatRoom();
  const got: any[] = [];
  room.join('A', (m) => got.push(m));
  expect(room.input('A', { t: 'put', slot: 99, sound: 'b1' })).toBe(false);
  expect(got).toHaveLength(1);
  expect(got[0].t).toBe('stage');
});

test('input from somebody who is not in the room is refused', () => {
  expect(new BackbeatRoom().input('Ghost', { t: 'toggle', slot: 0 })).toBe(false);
});

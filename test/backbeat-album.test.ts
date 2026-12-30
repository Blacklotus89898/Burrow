import { expect, test } from 'vitest';
import { memoryAlbum } from '../src/games/backbeat/album.ts';
import { BackbeatRoom } from '../src/games/backbeat/room.ts';
import { apply, encode, newStage } from '../src/games/backbeat/stage.ts';

const NIGHT = ['b1', 'l3', 'v4']; // dusk-1

function setup(found = memoryAlbum()) {
  const time = { now: 100 };
  const room = new BackbeatRoom(() => time.now, 60, found, () => 5000);
  const got: Record<string, any[]> = { A: [], B: [] };
  const join = (n: 'A' | 'B') => room.join(n, (m) => got[n].push(structuredClone(m)));
  join('A');
  join('B');
  room.step();
  const go = (to: number) => {
    while (time.now < to - 1e-9) {
      time.now = Math.round((time.now + 0.1) * 10) / 10;
      room.step();
    }
  };
  const put = (who: 'A' | 'B', sounds: string[], from = 0) => sounds.forEach((sound, i) => room.input(who, { t: 'put', slot: from + i, sound }));
  const finds = (n: 'A' | 'B') => got[n].filter((m) => m.t === 'found');
  return { time, room, got, join, go, put, finds, album: found };
}

test("a band's first find is recorded and told to everyone", () => {
  const s = setup();
  s.put('A', NIGHT);
  s.go(106);
  for (const n of ['A', 'B'] as const) expect(s.finds(n)).toEqual([{ t: 'found', id: 'dusk-1', by: 'A', at: 5000, count: 1 }]);
  expect(s.album.found()).toEqual([{ id: 'dusk-1', by: 'A', at: 5000 }]);
});

test('a second find of the same combo is not recorded', () => {
  const s = setup();
  s.put('A', NIGHT);
  s.go(106);
  s.room.input('A', { t: 'mute', slot: 0 });
  s.room.input('B', { t: 'mute', slot: 0 });
  s.go(130);
  expect(s.finds('A')).toHaveLength(1);
  expect(s.album.found()).toHaveLength(1);
});

test('the one who starts the band gets the find', () => {
  const s = setup();
  s.room.input('A', { t: 'playing', on: false });
  s.put('A', NIGHT);
  s.go(102);
  s.room.input('B', { t: 'playing', on: true });
  s.go(120);
  expect(s.finds('A')[0]).toMatchObject({ id: 'dusk-1', by: 'B' });
});

test('a combo completed by Surprise or a code plays its bonus but is not found', () => {
  const s = setup();
  const st = newStage();
  NIGHT.forEach((sound: string, slot: number) => apply(st, { t: 'put', slot, sound }));
  expect(s.room.input('A', { t: 'load', code: encode(st) })).toBe(true);
  s.go(106);
  expect(s.got.A.filter((m) => m.t === 'stage').some((m) => m.bonus?.id === 'dusk-1')).toBe(true);
  expect(s.finds('A')).toEqual([]);
  s.room.input('B', { t: 'mute', slot: 1 });
  s.go(108);
  s.room.input('B', { t: 'mute', slot: 1 });
  s.go(130);
  expect(s.finds('A')).toEqual([expect.objectContaining({ id: 'dusk-1', by: 'B' })]);
});

test('a joiner gets the album; unknown ids are kept in the store but not sent', () => {
  const album = memoryAlbum([
    { id: 'gone-9', by: 'Old', at: 1 },
    { id: 'chip-2', by: 'Ana', at: 2 },
  ]);
  const s = setup(album);
  expect(s.got.A.find((m) => m.t === 'album')).toEqual({ t: 'album', found: [{ id: 'chip-2', by: 'Ana', at: 2 }] });
  s.put('A', NIGHT);
  s.go(106);
  expect(s.finds('A')[0].count).toBe(2);
  expect(album.found().map((f) => f.id)).toEqual(['gone-9', 'chip-2', 'dusk-1']);
});

test('a find during Build is told only when the round ends', () => {
  const s = setup();
  s.room.input('A', { t: 'round', minutes: 2 });
  s.put('B', NIGHT);
  s.go(110);
  expect(s.finds('A')).toEqual([]);
  s.room.input('A', { t: 'cancel' });
  expect(s.finds('A')).toEqual([expect.objectContaining({ id: 'dusk-1', by: 'B' })]);
});

test('two builders who find the same combo: the earlier loop line wins', () => {
  const s = setup();
  s.room.input('A', { t: 'round', minutes: 2 });
  s.put('B', NIGHT);
  s.go(105.5);
  s.put('A', NIGHT); // a loop later than B
  s.go(118);
  s.room.input('A', { t: 'cancel' });
  expect(s.finds('A')).toEqual([expect.objectContaining({ id: 'dusk-1', by: 'B' })]);
});

test('two builders who find the same combo on the same loop line: play order wins', () => {
  const s = setup();
  s.room.input('A', { t: 'round', minutes: 2 });
  const order: string[] = (s.room as any).round.order;
  s.put('B', NIGHT);
  s.put('A', NIGHT);
  s.go(110);
  s.room.input('A', { t: 'cancel' });
  expect(s.finds('A')).toEqual([expect.objectContaining({ id: 'dusk-1', by: order[0] })]);
});

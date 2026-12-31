import { expect, type Page, test } from '@playwright/test';
import { freshServer, join_, visit } from './server.ts';

freshServer();

const bb = (p: Page, f: string, ...args: unknown[]) => p.evaluate(([f, args]) => structuredClone((window as any).backbeat[f as string](...(args as unknown[]))), [f, args] as const);

/** Joins, opens Backbeat and starts its sound. */
async function inBackbeat(p: Page, name: string) {
  await join_(p, name);
  await p.getByRole('button', { name: 'Play Backbeat' }).click();
  await p.locator('.bb-start').click();
  await expect(p.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  await expect.poll(() => bb(p, 'offset')).not.toBe(0); // synced with the room's clock
}

/** Every message from the server reaches this page 150 ms late, like a far friend on the VPN. */
async function far(p: Page) {
  await p.routeWebSocket(/.*/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => setTimeout(() => ws.send(m), 150));
    ws.onMessage((m) => setTimeout(() => server.send(m), 150));
  });
}

test("a friend's character shows their name and cannot be changed by others", async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await ana.keyboard.press('1');
  await ana.locator('[data-sound="b1"]').click();
  await expect(bo.locator('[data-slot="0"] .bb-owner')).toHaveText('Ana');
  await expect(ana.locator('[data-slot="0"] .bb-owner')).toHaveText('you');
  await bo.keyboard.press('1');
  await bo.locator('[data-sound="b2"]').click();
  await expect(bo.locator('.bb-say')).toContainText("That one is Ana's.");
  expect((await bb(bo, 'stage')).slots[0].sound).toBe('b1');
  await expect(bo.locator('.bb-letgo')).toBeHidden();
  await ana.getByRole('button', { name: 'Let go' }).click();
  await expect(bo.locator('[data-slot="0"] .bb-owner')).toHaveText('');
  await bo.locator('[data-sound="b2"]').click();
  await expect(ana.locator('[data-slot="0"] .bb-owner')).toHaveText('Bob');
});

test('a Hit pressed by one is heard by both on the same beat, with a far friend', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await ana.keyboard.press('3');
  await ana.locator('[data-sound="b1"]').click();
  await ana.keyboard.press('Tab'); // Hit
  await expect.poll(async () => (await bb(bo, 'stage')).slots[2].mode).toBe('hit');
  await ana.keyboard.press('e');
  const hits = async (p: Page) => {
    const b = (await bb(p, 'booked')) as { kind: string; slot: number; at: number }[];
    return Promise.all(b.filter((x) => x.kind === 'hit' && x.slot === 2).map((x) => bb(p, 'roomTime', x.at) as Promise<number>));
  };
  await expect.poll(async () => (await hits(bo)).length, { timeout: 5000 }).toBe(1);
  await expect.poll(async () => (await hits(ana)).length).toBe(1);
  const [a] = await hits(ana);
  const [b] = await hits(bo);
  expect(Math.abs(a - b)).toBeLessThan(0.02);
});

test('a new tempo from one friend switches both on the same bar', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await bo.locator('.bb-tempo').fill('120');
  await bo.locator('.bb-tempo').press('Enter');
  await expect(ana.locator('.bb-say')).toContainText('Bob set the tempo to 120.');
  const start = async (p: Page) => {
    await expect.poll(async () => (await bb(p, 'clock'))?.bpm, { timeout: 5000 }).toBe(120);
    return bb(p, 'roomTime', ((await bb(p, 'clock')) as { start: number }).start) as Promise<number>;
  };
  expect(Math.abs((await start(ana)) - (await start(bo)))).toBeLessThan(0.02);
});

test('back within 30 s after a reload: the same stage, and the characters are still yours', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await ana.keyboard.press('2');
  await ana.locator('[data-sound="v1"]').click();
  await expect(bo.locator('[data-slot="1"] .bb-owner')).toHaveText('Ana');
  await ana.reload();
  await expect(bo.locator('[data-slot="1"] .bb-owner')).toHaveText('Ana'); // kept while away
  await inBackbeat(ana, 'Ana');
  expect((await bb(ana, 'stage')).slots[1].sound).toBe('v1');
  await expect(ana.locator('[data-slot="1"] .bb-owner')).toHaveText('you');
});

test("Solo is your own: it silences the others on your page only, and works on a friend's character", async ({ browser }) => {
  const ana = await visit(browser);
  const bob = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bob, 'Bob');
  await bob.keyboard.press('1');
  await bob.locator('[data-sound="b1"]').click();
  await bob.keyboard.press('2');
  await bob.locator('[data-sound="v1"]').click();
  await expect.poll(async () => (await bb(ana, 'stage')).slots[1].sound).toBe('v1');
  await ana.keyboard.press('2');
  await ana.keyboard.press('s'); // Bob's character
  await expect(ana.locator('[data-slot="1"]')).toHaveClass(/solo/);
  expect((await bb(ana, 'stage')).slots[1].solo).toBe(true);
  await bob.waitForTimeout(500);
  expect((await bb(bob, 'stage')).slots.some((x: { solo: boolean }) => x.solo)).toBe(false);
  await expect(bob.locator('[data-slot="1"]')).not.toHaveClass(/solo/);
  await bob.keyboard.press('1');
  await bob.locator('[data-sound="b2"]').click(); // a change by Bob keeps Ana's solo
  await expect.poll(async () => (await bb(ana, 'stage')).slots[0].sound).toBe('b2');
  expect((await bb(ana, 'stage')).slots[1].solo).toBe(true);
});

test('a quiet stage stays connected, such as while watching Mix & Bash', async ({ browser }) => {
  const ana = await visit(browser);
  let sockets = 0;
  ana.on('websocket', () => sockets++);
  await inBackbeat(ana, 'Ana');
  await ana.waitForTimeout(12000); // the page counts 5 s of silence as a lost connection
  expect(sockets).toBe(1);
});

test('Surprise fills free characters with a random band and leaves a friend\'s character alone', async ({ browser }) => {
  const ana = await visit(browser);
  const bob = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bob, 'Bob');
  await ana.keyboard.press('1');
  await ana.locator('[data-sound="c1"]').click(); // Ana's now
  await expect.poll(async () => (await bb(bob, 'claims'))[0]).toBe('Ana');
  const bpm = (await bb(bob, 'stage')).bpm;

  await bob.getByRole('button', { name: 'Surprise' }).click();
  await expect.poll(async () => (await bb(ana, 'stage')).slots.filter((x: { sound: string | null }) => x.sound).length).toBeGreaterThanOrEqual(4);
  // Surprise is several changes: wait until both pages have all of them.
  await expect.poll(async () => JSON.stringify(await bb(ana, 'stage')) === JSON.stringify(await bb(bob, 'stage'))).toBe(true);
  const s = await bb(ana, 'stage');
  expect(s.slots[0].sound).toBe('c1');
  expect(s.bpm).toBe(bpm);
});

type Seg = { kind: string; key?: string; at: number };
/** Room times of the loops a page booked in a style. */
const loopsIn = async (p: Page, key: string) => {
  const b = (await bb(p, 'booked')) as Seg[];
  return Promise.all(b.filter((x) => x.kind === 'loop' && x.key === key).map((x) => bb(p, 'roomTime', x.at) as Promise<number>));
};
const clockStart = async (p: Page) => bb(p, 'roomTime', ((await bb(p, 'clock')) as { start: number }).start) as Promise<number>;

test('Ana switches the style: both pages play it from the same bar, with its names', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await ana.keyboard.press('1');
  await ana.locator('[data-sound="b1"]').click();
  await ana.locator('.bb-style').selectOption('lofi');
  await expect(bo.locator('.bb-say')).toContainText('Ana switched to Lo-fi.');
  for (const p of [ana, bo]) {
    await expect(p.locator('.bb-style')).toHaveValue('lofi');
    await expect(p.locator('.bb-tempo')).toHaveValue('80');
    await expect(p.locator('[data-sound="b1"]')).toHaveText('Pillow');
    await expect(p.locator('[data-slot="0"] .bb-name')).toHaveText('Pillow');
    await expect.poll(async () => (await bb(p, 'clock'))?.style, { timeout: 6000 }).toBe('lofi');
  }
  expect(Math.abs((await clockStart(ana)) - (await clockStart(bo)))).toBeLessThan(0.02);
  await expect.poll(async () => (await loopsIn(bo, 'lofi@80')).length, { timeout: 8000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await loopsIn(ana, 'lofi@80')).length).toBeGreaterThan(0);
  const [a] = await loopsIn(ana, 'lofi@80');
  const [b] = await loopsIn(bo, 'lofi@80');
  expect(Math.abs(a - b)).toBeLessThan(0.02);
  expect(Math.abs(a - (await clockStart(ana)))).toBeLessThan(0.02); // the switch bar is the first Lo-fi bar
});

test('a page that comes in between a switch and its bar plays the new style from that bar, and Dusk only before it', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await ana.keyboard.press('1');
  await ana.locator('[data-sound="b1"]').click();
  await join_(bo, 'Bob');
  await ana.locator('.bb-style').selectOption('lofi');
  await bo.getByRole('button', { name: 'Play Backbeat' }).click();
  await bo.locator('.bb-start').click();
  await expect(bo.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  await expect.poll(async () => (await bb(bo, 'clock'))?.style, { timeout: 8000 }).toBe('lofi');
  const from = await clockStart(ana);
  expect(Math.abs((await clockStart(bo)) - from)).toBeLessThan(0.02);
  await expect.poll(async () => (await loopsIn(bo, 'lofi@80')).length, { timeout: 8000 }).toBeGreaterThan(0);
  for (const t of await loopsIn(bo, 'lofi@80')) expect(t).toBeGreaterThan(from - 0.02);
  for (const t of await loopsIn(bo, 'dusk@100')) expect(t).toBeLessThan(from - 0.02);
});

const startOf = async (p: Page, part: string) => {
  await expect.poll(async () => (await bb(p, 'clock'))?.part ?? 'verse', { timeout: 8000 }).toBe(part);
  return bb(p, 'roomTime', ((await bb(p, 'clock')) as { start: number }).start) as Promise<number>;
};
const dropAt = async (p: Page) => {
  await expect.poll(async () => ((await bb(p, 'drops')) as unknown[]).length, { timeout: 8000 }).toBe(1);
  return bb(p, 'roomTime', ((await bb(p, 'drops')) as { at: number }[])[0].at) as Promise<number>;
};
async function band(p: Page) {
  await p.keyboard.press('1');
  await p.locator('[data-sound="b1"]').click();
  await p.keyboard.press('2');
  await p.locator('[data-sound="c1"]').click();
}

test('a switch from one friend lands on the same bar for both, with a line', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await band(ana);
  await expect(ana.locator('.bb-switch')).toBeEnabled({ timeout: 10000 });
  await ana.locator('.bb-switch').click();
  await expect(bo.locator('.bb-say')).toContainText('Ana switched to the chorus.');
  await expect(bo.locator('.bb-switch')).toHaveText('Verse');
  expect(Math.abs((await startOf(ana, 'chorus')) - (await startOf(bo, 'chorus')))).toBeLessThan(0.02);
  await expect(bo.locator('.bb-switch')).toBeEnabled({ timeout: 10000 });
  await bo.locator('.bb-switch').click();
  await expect(ana.locator('.bb-say')).toContainText('Bob went back to the verse.');
});

test('two friends pressing Chorus together make one switch', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  for (const p of [ana, bo]) await expect(p.locator('.bb-switch')).toBeEnabled({ timeout: 10000 });
  await Promise.all([ana.keyboard.press('c'), bo.keyboard.press('c')]);
  const a = await startOf(ana, 'chorus');
  const b = await startOf(bo, 'chorus');
  expect(Math.abs(a - b)).toBeLessThan(0.02);
  await ana.waitForTimeout(500);
  expect((await bb(ana, 'clock'))?.part).toBe('chorus');
  await expect(ana.locator('.bb-switch')).toHaveText('Verse');
});

test('a drop from one friend dips both pages on the same bar', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await band(ana);
  await expect.poll(async () => (await bb(bo, 'stage')).slots[1].sound).toBe('c1');
  await ana.locator('.bb-drop').click();
  await expect(bo.locator('.bb-say')).toContainText('Ana dropped it.');
  expect(Math.abs((await dropAt(ana)) - (await dropAt(bo)))).toBeLessThan(0.02);
  // later messages (clock pings, a new character) do not move the booked dip
  const first = ((await bb(bo, 'drops')) as { at: number }[])[0].at;
  await ana.keyboard.press('3');
  await ana.locator('[data-sound="v1"]').click();
  await expect.poll(async () => (await bb(bo, 'stage')).slots[2].sound).toBe('v1');
  expect(((await bb(bo, 'drops')) as { at: number }[])[0]?.at).toBe(first);
});

test('a page that joins during the chorus plays the chorus', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await expect(ana.locator('.bb-switch')).toBeEnabled({ timeout: 10000 });
  await ana.keyboard.press('c');
  const from = await startOf(ana, 'chorus');
  await inBackbeat(bo, 'Bob');
  expect(Math.abs((await startOf(bo, 'chorus')) - from)).toBeLessThan(0.02);
  await expect(bo.locator('.bb-switch')).toHaveText('Verse');
  // the joiner made the chorus's own sounds, not the verse's under its name
  const peaks = (await bo.evaluate(() => (window as any).backbeat.peaks('dusk', 'chorus'))) as Record<string, number>;
  const made = (await bb(bo, 'madePeaks', 'dusk@100#chorus')) as Record<string, number>;
  expect(made.v1).toBeCloseTo(peaks.v1, 3);
});

test('a page that joins while a drop waits gets it', async ({ browser }) => {
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await band(ana);
  await join_(bo, 'Bob');
  await ana.keyboard.press('d');
  const at = await dropAt(ana);
  await bo.getByRole('button', { name: 'Play Backbeat' }).click();
  await bo.locator('.bb-start').click();
  await expect(bo.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  expect(Math.abs((await dropAt(bo)) - at)).toBeLessThan(0.02);
});

const bonusAt = async (p: Page) => {
  await expect.poll(async () => ((await bb(p, 'bonuses')) as unknown[]).length, { timeout: 30_000 }).toBeGreaterThan(0);
  return bb(p, 'roomTime', ((await bb(p, 'bonuses')) as { at: number }[])[0].at) as Promise<number>;
};
async function nightShift(p: Page) {
  for (const [i, s] of ['b1', 'l3', 'v4'].entries()) {
    await p.keyboard.press(String(i + 1));
    await p.locator(`[data-sound="${s}"]`).click();
  }
}

test("a combo's bonus starts on the same bar for both", async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await far(bo);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await nightShift(ana);
  expect(Math.abs((await bonusAt(ana)) - (await bonusAt(bo)))).toBeLessThan(0.02);
});

test('a page that joins during a bonus plays the rest of it', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await nightShift(ana);
  const at = await bonusAt(ana);
  await expect.poll(async () => (await bb(ana, 'roomTime', await bb(ana, 'time'))) as number, { timeout: 15_000 }).toBeGreaterThan(at + 1);
  await inBackbeat(bo, 'Bob');
  expect(Math.abs((await bonusAt(bo)) - at)).toBeLessThan(0.02);
});

const say = (p: Page) => p.locator('.bb-say');
async function putAll(p: Page, sounds: string[], from = 0) {
  for (const [i, s] of sounds.entries()) {
    await p.keyboard.press(String(from + i + 1));
    await p.locator(`.bb-tray [data-sound="${s}"]`).click();
    await expect.poll(async () => ((await bb(p, 'stage')) as { slots: { sound: string }[] }).slots[from + i].sound).toBe(s);
  }
}
/** Ana finds Night Shift; both see it. */
async function anaFinds(ana: Page, bo: Page) {
  await nightShift(ana);
  await expect(say(bo)).toHaveText('Ana found Night Shift! (1 of 12)', { timeout: 30_000 });
}

test('a first find shows a line and fills the album for everyone', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await anaFinds(ana, bo);
  for (const p of [ana, bo]) await expect(p.locator('.bb-album')).toHaveText('Album 1/12');
  await bo.locator('.bb-album').click();
  const row = bo.locator('[data-combo="dusk-1"]');
  for (const id of ['b1', 'l3', 'v4']) await expect(row).toContainText((await bo.locator(`.bb-tray [data-sound="${id}"]`).textContent())!);
  await expect(row).toContainText('Ana');
  await expect(row).toContainText(await bo.evaluate(() => new Date().toLocaleDateString()));
});

test('Load puts a found combo on free characters, in its style', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await anaFinds(ana, bo);
  await putAll(ana, ['c1', 'c2', 'c3']); // Night Shift is gone
  await ana.locator('.bb-style').selectOption('chip');
  await expect.poll(async () => ((await bb(bo, 'stage')) as { bpm: number }).bpm).toBe(128);
  const before = ((await bb(bo, 'bonuses')) as unknown[]).length;
  await bo.locator('.bb-album').click();
  await bo.locator('[data-tab="dusk"]').click();
  await bo.locator('[data-combo="dusk-1"] .bb-combo-load').click();
  await expect.poll(async () => {
    const s = (await bb(bo, 'stage')) as { style: string; bpm: number; slots: { sound: string | null }[] };
    return [s.style, s.bpm, ['b1', 'l3', 'v4'].every((x) => s.slots.slice(3).some((y) => y.sound === x))];
  }).toEqual(['dusk', 100, true]);
  await expect.poll(async () => ((await bb(bo, 'bonuses')) as unknown[]).length, { timeout: 30_000 }).toBeGreaterThan(before);
  for (const p of [ana, bo]) await expect(p.locator('.bb-album')).toHaveText('Album 1/12');
});

test('Load with too few free characters says so and changes nothing', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await anaFinds(ana, bo);
  await putAll(ana, ['c1', 'c2', 'c3', 'c4', 'c5', 'v1', 'v2', 'v3'], 0); // every character is Ana's
  const before = await bb(bo, 'stage');
  await bo.locator('.bb-album').click();
  await bo.locator('[data-combo="dusk-1"] .bb-combo-load').click();
  await expect(say(bo)).toHaveText('Needs 3 free characters.');
  await bo.waitForTimeout(500);
  expect(await bb(bo, 'stage')).toEqual(before);
});

test('a found combo does not hint', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await visit(browser);
  const bo = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bo, 'Bob');
  await putAll(ana, ['b1', 'l3']);
  await expect(ana.locator('.bb-album')).toHaveClass(/warm/);
  await putAll(ana, ['v4'], 2);
  await expect(say(bo)).toHaveText('Ana found Night Shift! (1 of 12)', { timeout: 30_000 });
  await ana.keyboard.press('3');
  await ana.keyboard.press('m');
  await expect.poll(async () => ((await bb(ana, 'stage')) as { slots: { mute: boolean }[] }).slots[2].mute).toBe(true);
  await ana.waitForTimeout(300);
  await expect(ana.locator('.bb-album')).not.toHaveClass(/warm/);
});

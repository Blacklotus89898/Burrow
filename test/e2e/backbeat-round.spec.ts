import { expect, type Page, test } from '@playwright/test';
import { freshServer, join_, visit } from './server.ts';

freshServer({ BURROW_BACKBEAT_MINUTE: '3' }); // a 2-minute round builds for 6 s

const bb = (p: Page, f: string, ...args: unknown[]) => p.evaluate(([f, args]) => structuredClone((window as any).backbeat[f as string](...(args as unknown[]))), [f, args] as const);

async function inBackbeat(p: Page, name: string) {
  await join_(p, name);
  await p.getByRole('button', { name: 'Play Backbeat' }).click();
  await p.locator('.bb-start').click();
  await expect(p.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  await expect.poll(() => bb(p, 'offset')).not.toBe(0);
}

type Booked = { kind: string; sound: string; at: number };
/** Room time of the first loop of a sound booked after a room time. */
async function firstLoop(p: Page, sound: string, after: number): Promise<number | undefined> {
  const booked = (await bb(p, 'booked')) as Booked[];
  const times = await Promise.all(booked.filter((x) => x.kind === 'loop' && x.sound === sound).map((x) => bb(p, 'roomTime', x.at) as Promise<number>));
  return times.filter((t) => t >= after - 0.01).sort((a, b) => a - b)[0];
}

test('a compare round: build alone, listen together, vote, results, back to the band', async ({ browser }) => {
  test.setTimeout(120_000);
  const ana = await visit(browser);
  const bob = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bob, 'Bob');
  await bob.keyboard.press('8');
  await bob.locator('[data-sound="c1"]').click(); // the band, which must come back as it was
  await expect.poll(async () => (await bb(ana, 'stage')).slots[7].sound).toBe('c1');
  const band = await bb(ana, 'stage');

  await ana.locator('.bb-minutes').selectOption('2');
  await ana.getByRole('button', { name: 'Start a round' }).click();
  for (const p of [ana, bob]) await expect(p.locator('.bb-round-state')).toContainText('Building');
  for (const p of [ana, bob]) for (const q of ['.bb-drop', '.bb-switch']) await expect(p.locator(q)).toBeDisabled();
  await expect(bob.getByRole('button', { name: 'Cancel' })).toBeHidden();
  await expect(ana.getByRole('button', { name: 'Cancel' })).toBeVisible();

  await ana.keyboard.press('1');
  await ana.locator('[data-sound="b1"]').click();
  await bob.keyboard.press('2');
  await bob.locator('[data-sound="v1"]').click();
  await expect.poll(async () => (await bb(ana, 'stage')).slots[0].sound).toBe('b1');
  expect((await bb(ana, 'stage')).slots[1].sound).toBeNull(); // Bob's mix is his own
  expect((await bb(ana, 'stage')).slots[7].sound).toBeNull(); // an empty stage, not the band
  await ana.waitForTimeout(3000);
  const ownLoops = (await bb(ana, 'booked')) as Booked[];
  expect(ownLoops.some((x) => x.kind === 'loop' && x.sound === 'b1')).toBe(true);
  const lately = ((await bb(ana, 'time')) as number) - 2.5;
  expect(ownLoops.some((x) => x.kind === 'loop' && (x.sound === 'v1' || x.sound === 'c1') && x.at > lately)).toBe(false);

  for (const p of [ana, bob]) await expect(p.locator('.bb-round-state')).toContainText(/Mix \d of 2/, { timeout: 15_000 });
  const from = (await bb(ana, 'round')).listenFrom as number;
  // The stage shows the mix that plays, not the band
  await expect.poll(async () => (await bb(bob, 'stage')).slots.map((x: { sound: string | null }) => x.sound).filter(Boolean), { timeout: 8000 }).toEqual([expect.stringMatching(/^(b1|v1)$/)]);
  expect((await bb(bob, 'round')).listenFrom).toBe(from);
  for (const sound of ['b1', 'v1']) {
    await expect.poll(() => firstLoop(ana, sound, from), { timeout: 15_000 }).toBeDefined();
    await expect.poll(() => firstLoop(bob, sound, from), { timeout: 15_000 }).toBeDefined();
    expect(Math.abs((await firstLoop(ana, sound, from))! - (await firstLoop(bob, sound, from))!)).toBeLessThan(0.02);
  }

  for (const p of [ana, bob]) await expect(p.locator('.bb-round-state')).toContainText('Vote', { timeout: 30_000 });
  const own = (await bb(ana, 'round')).own as number;
  await expect(ana.locator('.bb-votes .bb-vote').nth(own)).toBeDisabled();
  await ana.locator('.bb-votes .bb-vote').nth(1 - own).click();
  await bob.locator('.bb-votes .bb-vote').nth(own).click(); // Ana's mix

  for (const p of [ana, bob]) {
    await expect(p.locator('.bb-results')).toContainText('Ana');
    await expect(p.locator('.bb-results')).toContainText('Bob');
    await expect(p.locator('.bb-results .won')).toHaveCount(2); // 1 vote each: a tie, both win
    await expect(p.locator('.bb-results code')).toHaveCount(2);
  }
  await bob.getByRole('button', { name: 'Back to the band' }).click();
  for (const p of [ana, bob]) {
    await expect(p.locator('.bb-round-state')).toHaveText('');
    await expect.poll(() => bb(p, 'stage')).toEqual(band);
  }
});

test('a round needs 2 people: alone, the page says so', async ({ browser }) => {
  const ana = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await ana.getByRole('button', { name: 'Start a round' }).click();
  await expect(ana.locator('.bb-say')).toContainText('2 people');
});

test('a joiner during Build watches; cancel keeps each builder their mix code', async ({ browser }) => {
  test.setTimeout(60_000);
  const ana = await visit(browser);
  const bob = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bob, 'Bob');
  await ana.locator('.bb-minutes').selectOption('5');
  await ana.getByRole('button', { name: 'Start a round' }).click();
  await expect(ana.locator('.bb-round-state')).toContainText('Building');
  await ana.keyboard.press('1');
  await ana.locator('[data-sound="b1"]').click();
  await expect.poll(async () => (await bb(ana, 'stage')).slots[0].sound).toBe('b1');

  const cid = await visit(browser);
  await inBackbeat(cid, 'Cid');
  await expect(cid.locator('.bb-say')).toContainText('watching');
  await cid.keyboard.press('2');
  await cid.locator('[data-sound="v1"]').click();
  await cid.waitForTimeout(500);
  expect((await bb(cid, 'stage')).slots.every((x: { sound: string | null }) => !x.sound)).toBe(true);

  await ana.getByRole('button', { name: 'Cancel' }).click();
  await expect(ana.locator('.bb-round-state')).toHaveText('');
  await expect(ana.locator('.bb-say')).toContainText('cancelled');
  await expect(ana.locator('.bb-say')).toContainText('b1@');
});

test('album Load is disabled during a round', async ({ browser }) => {
  test.setTimeout(90_000);
  const ana = await visit(browser);
  const bob = await visit(browser);
  await inBackbeat(ana, 'Ana');
  await inBackbeat(bob, 'Bob');
  for (const [i, s] of ['b1', 'l3', 'v4'].entries()) {
    await ana.keyboard.press(String(i + 1));
    await ana.locator(`.bb-tray [data-sound="${s}"]`).click();
  }
  await expect(bob.locator('.bb-album')).toHaveText('Album 1/12', { timeout: 30_000 });
  await bob.locator('.bb-album').click();
  await expect(bob.locator('[data-combo="dusk-1"] .bb-combo-load')).toBeEnabled();
  await ana.getByRole('button', { name: 'Start a round' }).click();
  await expect(bob.locator('.bb-round-state')).toContainText('Building');
  await expect(bob.locator('[data-combo="dusk-1"] .bb-combo-load')).toBeDisabled();
});

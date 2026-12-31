import { expect, type Page, test } from '@playwright/test';

const stage = (page: Page) => page.evaluate(() => structuredClone((window as any).backbeat.stage()));

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/?solo=1&game=backbeat&debug');
  await expect(page.getByText('Click or press a key to start')).toBeVisible();
});
test.afterEach(() => expect(errors).toEqual([]));

test('drop a sound and it is booked on a bar', async ({ page }) => {
  await page.mouse.click(640, 360); // the start overlay
  await expect.poll(() => page.evaluate(() => (window as any).backbeat?.time())).toBeGreaterThan(0);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b1"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].sound)).toBe('b1');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.booked().length), { timeout: 8000 }).toBeGreaterThan(0);
  const seg = await page.evaluate(() => (window as any).backbeat.booked()[0]);
  expect(seg.sound).toBe('b1');
});

test('drag a sound onto a character', async ({ page }) => {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 }); // raw mouse moves do not wait for it
  const from = (await page.locator('[data-sound="c2"]').boundingBox())!;
  const to = (await page.locator('[data-slot="5"]').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[5].sound)).toBe('c2');
});

test('Q toggles character 1 and M mutes it', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.keyboard.press('1');
  await page.locator('[data-sound="l2"]').click();
  await page.keyboard.press('q');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].on)).toBe(false);
  await page.keyboard.press('m');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().slots[0].mute)).toBe(true);
});

test('a save code loads, a broken one is refused', async ({ page }) => {
  await page.mouse.click(640, 360);
  await page.getByLabel('Save code').fill('nonsense');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect(page.getByText("That code doesn't work.")).toBeVisible();
  await page.getByLabel('Save code').fill('bb1-120-p-v3-_-_-_-_-_-_-_');
  await page.getByRole('button', { name: 'Load' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stage().bpm)).toBe(120);
  expect((await stage(page)).slots[0].sound).toBe('v3');
});

test('a key that does not unlock audio does not lock the start screen', async ({ page }) => {
  await page.keyboard.press('Escape');
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
});

test('the key that starts the sound does nothing else', async ({ page }) => {
  await page.keyboard.press('Space');
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  expect((await stage(page)).playing).toBe(true);
});

test('a sound can be placed with the keyboard', async ({ page }) => {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
  await page.keyboard.press('4');
  await page.locator('[data-sound="v2"]').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stage(page)).slots[3].sound).toBe('v2');
});

async function ready(page: Page) {
  await page.mouse.click(640, 360);
  await expect(page.locator('.bb-start')).toBeHidden({ timeout: 8000 });
}
const booked = (page: Page) => page.evaluate(() => structuredClone((window as any).backbeat.booked()));

test('Tab makes a hit character; Q plays one hit on a beat', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('1');
  await page.locator('[data-sound="b4"]').click();
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[0].mode).toBe('hit');
  await page.keyboard.press('q');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.kind === 'hit').length).toBe(1);
});

test('a gate plays while held and stops after release', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('2');
  await page.locator('[data-sound="c1"]').click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[1].mode).toBe('gate');
  await page.keyboard.down('w');
  await expect.poll(async () => (await booked(page)).filter((x: any) => x.slot === 1).length, { timeout: 8000 }).toBeGreaterThan(0);
  await page.keyboard.up('w');
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stops().length)).toBe(1);
});

test('drag a character to a new place on the stage', async ({ page }) => {
  await ready(page);
  const ch = (await page.locator('[data-slot="0"]').boundingBox())!;
  const st = (await page.locator('.bb-stage').boundingBox())!;
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2);
  await page.mouse.down();
  await page.mouse.move(st.x + st.width * 0.9, st.y + st.height * 0.9, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stage(page)).slots[0].x).toBeGreaterThan(70);
  expect((await stage(page)).slots[0].y).toBeGreaterThan(70);
});

async function gateOn(page: Page, slot: number, sound: string) {
  await page.keyboard.press(String(slot + 1));
  await page.locator(`[data-sound="${sound}"]`).click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[slot].mode).toBe('gate');
}

test('two fingers on two gate characters: each lift releases its own', async ({ page }) => {
  await ready(page);
  await gateOn(page, 0, 'c1');
  await gateOn(page, 1, 'l1');
  await page.evaluate(() => {
    const at = (slot: number) => document.querySelector(`[data-slot="${slot}"]`)!.getBoundingClientRect();
    const fire = (type: string, id: number, slot: number) => {
      const r = at(slot);
      const target = type === 'pointerdown' ? document.querySelector(`[data-slot="${slot}"]`)! : window;
      target.dispatchEvent(new PointerEvent(type, { pointerId: id, bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerType: 'touch', isPrimary: id === 1 }));
    };
    fire('pointerdown', 1, 0);
    fire('pointerdown', 2, 1);
    fire('pointerup', 1, 0);
    fire('pointerup', 2, 1);
  });
  await expect.poll(() => page.evaluate(() => (window as any).backbeat.stops().map((s: any) => s.slot).sort())).toEqual([0, 1]);
});

test('Tab still moves focus between controls; after a mouse click it changes the mode', async ({ page }) => {
  await ready(page);
  await page.locator('[data-sound="b1"]').click(); // onto character 1
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await stage(page)).slots[0].mode).toBe('hit');
  await page.getByRole('button', { name: 'Load' }).focus();
  await page.keyboard.press('Tab');
  expect((await stage(page)).slots[0].mode).toBe('hit');
  expect(await page.evaluate(() => document.activeElement?.textContent)).not.toBe('Load');
});

test('holding a key on a loop character toggles it once', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('1');
  await page.locator('[data-sound="l2"]').click();
  await page.keyboard.down('q');
  await page.keyboard.down('q'); // a key repeat
  await page.keyboard.up('q');
  await expect.poll(async () => (await stage(page)).slots[0].on).toBe(false);
});

test('no Visuals button without a Bashboard address', async ({ page }) => {
  await ready(page);
  await expect(page.getByRole('button', { name: 'Visuals' })).toHaveCount(0);
});

/** window.open gives a fake window that keeps what it is sent. */
async function withFakeVisuals(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    w.opened = [];
    w.opens = [];
    window.open = ((url: string, name: string, features: string) => {
      w.opens.push({ url, name, features });
      let win = w.opened.find((o: any) => o.name === name && !o.closed);
      if (!win) {
        win = { url, name, closed: false, got: [] as unknown[], postMessage(m: unknown, origin: string) { this.got.push({ m, origin }); }, focus() {} };
        w.opened.push(win);
      }
      return win;
    }) as typeof window.open;
  });
  await page.goto('/?solo=1&game=backbeat&debug&visuals=http://127.0.0.1:5199/fake');
}

test('Visuals sends the jam to one window, at its exact address', async ({ page }) => {
  await withFakeVisuals(page);
  await ready(page);
  await page.locator('[data-sound="b1"]').click();
  await page.getByRole('button', { name: 'Visuals' }).click();
  await page.getByRole('button', { name: 'Visuals' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).opened[0].got.length)).toBeGreaterThan(30);
  // the sound starts on the next bar, and then its loudness shows
  await expect
    .poll(() => page.evaluate(() => (window as any).opened[0].got.some((g: any) => g.m.level.beats > 0)), { timeout: 8000 })
    .toBe(true);
  const r = await page.evaluate(() => {
    const w = (window as any).opened;
    return { windows: w.length, opens: structuredClone((window as any).opens), url: w[0].url, got: structuredClone(w[0].got) as { m: any; origin: string }[] };
  });
  expect(r.windows).toBe(1);
  expect(r.opens.length).toBe(1); // a second click only brings the window forward: no reload
  expect(r.opens[0].features).toContain('popup');
  expect(r.url).toBe('http://127.0.0.1:5199/fake/embed');
  expect(new Set(r.got.map((g) => g.origin))).toEqual(new Set(['http://127.0.0.1:5199']));
  expect(r.got[0].m).toMatchObject({ type: 'backbeat', v: 1 });
  const beats = r.got.filter((g) => g.m.playing).map((g) => g.m.beat);
  expect(beats.at(-1)).toBeGreaterThan(beats[0]);
});

test('sending stops when the Visuals window is closed', async ({ page }) => {
  await withFakeVisuals(page);
  await ready(page);
  await page.getByRole('button', { name: 'Visuals' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).opened[0].got.length)).toBeGreaterThan(3);
  const n = await page.evaluate(() => {
    const w = (window as any).opened[0];
    w.closed = true;
    return w.got.length;
  });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).opened[0].got.length)).toBeLessThanOrEqual(n + 1);
});

/** Bashboard's bare poster, faked: a page in the frame that keeps what it is sent. */
async function withFakePoster(page: Page, answers = true) {
  const ready = answers ? 'parent.postMessage({type:"bashboard-ready"},"*");' : '';
  await page.route('**/fake/embed*', (r) =>
    r.fulfill({ contentType: 'text/html', body: `<!doctype html><body>poster<script>window.got=[];addEventListener("message",e=>got.push({data:e.data,origin:e.origin}));${ready}</script>` }),
  );
  await page.goto('/?solo=1&game=backbeat&debug&visuals=http://127.0.0.1:5199/fake');
}
const poster = (page: Page) => page.frameLocator('.bb-poster');

test('no Mix & Bash button without a Bashboard address', async ({ page }) => {
  await ready(page);
  await expect(page.getByRole('button', { name: 'Mix & Bash' })).toHaveCount(0);
});

test('Mix & Bash puts the poster behind the stage and sends it the jam', async ({ page }) => {
  await withFakePoster(page);
  await ready(page);
  const button = page.getByRole('button', { name: 'Mix & Bash' });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const frame = page.locator('.bb-poster');
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute('src', 'http://127.0.0.1:5199/fake/embed?bare');
  expect(await frame.evaluate((f) => getComputedStyle(f).pointerEvents)).toBe('none');
  expect(await frame.evaluate((f) => (f as HTMLIFrameElement).inert)).toBe(true);
  await expect(frame).toHaveClass(/ready/);
  await expect(poster(page).locator('body')).toContainText('poster');
  const got = () => page.frame({ url: /fake\/embed/ })!.evaluate(() => structuredClone((window as any).got));
  await expect.poll(async () => (await got()).length).toBeGreaterThan(5);
  const g = (await got())[0];
  expect(g.data).toMatchObject({ type: 'backbeat', v: 1 });
  expect(g.origin).toBe('http://127.0.0.1:5199');
});

test('toggling Mix & Bash leaves at most one poster', async ({ page }) => {
  await withFakePoster(page);
  await ready(page);
  const button = page.getByRole('button', { name: 'Mix & Bash' });
  for (let i = 0; i < 3; i++) await button.click();
  await expect(page.locator('.bb-poster')).toHaveCount(1);
  await button.click();
  await expect(page.locator('.bb-poster')).toHaveCount(0);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('a character can still be dragged over the poster', async ({ page }) => {
  await withFakePoster(page);
  await ready(page);
  await page.getByRole('button', { name: 'Mix & Bash' }).click();
  await expect(page.locator('.bb-poster')).toHaveCount(1);
  const ch = (await page.locator('[data-slot="0"]').boundingBox())!;
  const st = (await page.locator('.bb-stage').boundingBox())!;
  await page.mouse.move(ch.x + ch.width / 2, ch.y + ch.height / 2);
  await page.mouse.down();
  await page.mouse.move(st.x + st.width * 0.5, st.y + st.height * 0.55, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await stage(page)).slots[0].x).toBeGreaterThan(40);
});

test('a poster that never answers is taken away with a note', async ({ page }) => {
  await withFakePoster(page, false);
  await ready(page);
  const button = page.getByRole('button', { name: 'Mix & Bash' });
  await button.click();
  const frame = page.locator('.bb-poster');
  await expect(frame).toHaveCount(1);
  await expect(frame).not.toHaveClass(/ready/);
  expect(await frame.evaluate((f) => getComputedStyle(f).opacity)).toBe('0');
  await expect(frame).toHaveCount(0, { timeout: 8000 });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.bb-say')).toContainText('Bashboard did not answer');
});

test("every style's loops are heard and do not clip, near Dusk's loudness", async ({ page }) => {
  const peaks = (style: string) => page.evaluate((s) => (window as any).backbeat.peaks(s), style) as Promise<Record<string, number>>;
  const ids: string[] = await page.evaluate(() => (window as any).backbeat.styles());
  expect(ids).toEqual(['dusk', 'lofi', 'funk', 'chip']);
  const dusk = await peaks('dusk');
  const loudest = (p: Record<string, number>, role: string) => Math.max(...Object.entries(p).filter(([id]) => id[0] === role).map(([, v]) => v));
  for (const id of ids) {
    const p = await peaks(id);
    for (const [sound, v] of Object.entries(p)) {
      expect(v, `${id} ${sound}`).toBeGreaterThan(0.05);
      expect(v, `${id} ${sound}`).toBeLessThanOrEqual(1);
    }
    for (const role of 'blcv') {
      const r = loudest(p, role) / loudest(dusk, role);
      expect(r, `${id} ${role}`).toBeGreaterThanOrEqual(0.5);
      expect(r, `${id} ${role}`).toBeLessThanOrEqual(2);
    }
  }
});

test('the Style menu switches the stage and its tempo, and the code remembers it', async ({ page }) => {
  await page.mouse.click(640, 360);
  await expect.poll(() => page.evaluate(() => (window as any).backbeat?.time())).toBeGreaterThan(0);
  await page.locator('.bb-style').selectOption('lofi');
  await expect.poll(async () => (await stage(page)).style).toBe('lofi');
  expect((await stage(page)).bpm).toBe(80);
  await expect(page.locator('.bb-code')).toHaveValue(/^bb3-l-80-/);
  await expect(page.locator('[data-sound="v1"]')).toHaveText('Doo');
});

const bbe = (page: Page, f: string, ...args: unknown[]) => page.evaluate(([f, args]) => structuredClone((window as any).backbeat[f as string](...(args as unknown[]))), [f, args] as const);
async function started(page: Page) {
  await page.mouse.click(640, 360);
  await expect.poll(() => page.evaluate(() => (window as any).backbeat?.time())).toBeGreaterThan(0);
}
async function place(page: Page, slot: number, sound: string) {
  await page.keyboard.press(String(slot + 1));
  await page.locator(`[data-sound="${sound}"]`).click();
  await expect.poll(async () => (await stage(page)).slots[slot].sound).toBe(sound);
}

test('the chorus sounds are made after the verse and are heard, near the Dusk verse loudness', async ({ page }) => {
  const peaks = (style: string, part?: string) => page.evaluate(([s, p]) => (window as any).backbeat.peaks(s, p), [style, part] as const) as Promise<Record<string, number>>;
  const loudest = (p: Record<string, number>, role: string) => Math.max(...Object.entries(p).filter(([id]) => id[0] === role).map(([, v]) => v));
  const dusk = await peaks('dusk');
  for (const id of ['dusk', 'lofi', 'funk', 'chip']) {
    const p = await peaks(id, 'chorus');
    expect(Object.keys(p)).toHaveLength(20);
    for (const [sound, v] of Object.entries(p)) {
      expect(v, `${id} chorus ${sound}`).toBeGreaterThan(0.05);
      expect(v, `${id} chorus ${sound}`).toBeLessThanOrEqual(1);
    }
    for (const role of 'blcv') {
      const r = loudest(p, role) / loudest(dusk, role);
      expect(r, `${id} chorus ${role}`).toBeGreaterThanOrEqual(0.5);
      expect(r, `${id} chorus ${role}`).toBeLessThanOrEqual(2);
    }
  }
  await started(page);
  await expect.poll(() => bbe(page, 'chorusReady'), { timeout: 10000 }).toBe(true);
});

test('a drop dips every non-Beat character for one bar', async ({ page }) => {
  await started(page);
  await place(page, 0, 'b1');
  await place(page, 1, 'c1');
  await place(page, 2, 'v1');
  await page.keyboard.press('Tab'); // character 3 to Hit
  await expect.poll(async () => (await stage(page)).slots[2].mode).toBe('hit');
  await bbe(page, 'move', { t: 'drop' });
  await expect.poll(async () => ((await bbe(page, 'drops')) as unknown[]).length).toBe(1);
  const [d] = (await bbe(page, 'drops')) as { at: number; until: number; slots: number[] }[];
  expect(d.slots).toContain(1);
  expect(d.slots).toContain(2);
  expect(d.slots).not.toContain(0);
  expect(d.until - d.at).toBeCloseTo(2.4, 3);
});

test('a chorus that is not made yet plays the verse', async ({ page }) => {
  await started(page);
  await bbe(page, 'holdChorus', true);
  await place(page, 0, 'b1');
  await place(page, 1, 'c1');
  await bbe(page, 'move', { t: 'switch', to: 'chorus' });
  await expect.poll(async () => (await bbe(page, 'clock'))?.part, { timeout: 6000 }).toBe('chorus');
  const c1 = async () => ((await bbe(page, 'booked')) as { kind: string; sound: string; key: string }[]).filter((x) => x.kind === 'loop' && x.sound === 'c1');
  await expect.poll(async () => (await c1()).some((x) => x.key === 'dusk@100'), { timeout: 8000 }).toBe(true);
  expect(await bbe(page, 'chorusReady')).toBe(false);
  await bbe(page, 'holdChorus', false);
  await expect.poll(() => bbe(page, 'chorusReady'), { timeout: 10000 }).toBe(true);
  await expect.poll(async () => (await c1()).some((x) => x.key === 'dusk@100#chorus'), { timeout: 10000 }).toBe(true);
});

test('Drop and Switch buttons and keys', async ({ page }) => {
  await expect(page.locator('.bb-switch')).toBeDisabled(); // nothing made yet
  await started(page);
  await place(page, 0, 'b1');
  await place(page, 1, 'c1');
  await expect(page.locator('.bb-switch')).toBeEnabled({ timeout: 10000 });
  await expect(page.locator('.bb-switch')).toHaveText('Chorus');
  await page.keyboard.press('c');
  await expect(page.locator('.bb-switch')).toHaveText('Verse');
  await expect.poll(async () => (await bbe(page, 'clock'))?.part, { timeout: 6000 }).toBe('chorus');
  await page.keyboard.press('c');
  await expect(page.locator('.bb-switch')).toHaveText('Chorus');
  await expect.poll(async () => (await bbe(page, 'clock'))?.part ?? 'verse', { timeout: 6000 }).toBe('verse');
  await page.keyboard.press('d');
  await expect.poll(async () => ((await bbe(page, 'drops')) as unknown[]).length).toBe(1);
  await expect(page.locator('.bb-keys')).toContainText('drop');
});

test('every combo has a bonus tune in both parts, near the Dusk Voices loudness', async ({ page }) => {
  const call = (f: string, ...a: unknown[]) => page.evaluate(([f, a]) => (window as any).backbeat[f as string](...(a as unknown[])), [f, a] as const) as Promise<Record<string, number>>;
  const dusk = await call('peaks', 'dusk');
  const voices = Math.max(...Object.entries(dusk).filter(([id]) => id[0] === 'v').map(([, v]) => v));
  for (const style of ['dusk', 'lofi', 'funk', 'chip'])
    for (const part of ['verse', 'chorus']) {
      const p = await call('bonusPeaks', style, part);
      expect(Object.keys(p).sort()).toEqual([1, 2, 3].map((n) => `${style}-${n}`));
      for (const [id, v] of Object.entries(p)) {
        expect(v, `${id} ${part}`).toBeGreaterThan(0.05);
        expect(v, `${id} ${part}`).toBeLessThanOrEqual(1);
        expect(v / voices, `${id} ${part}`).toBeGreaterThanOrEqual(0.5);
        expect(v / voices, `${id} ${part}`).toBeLessThanOrEqual(2);
      }
    }
});

type Played = { id: string; at: number; until: number; keys: string[] };
const playedBonuses = (page: Page) => bbe(page, 'bonuses') as Promise<Played[]>;

test('a combo plays its bonus and its characters move', async ({ page }) => {
  test.setTimeout(60_000);
  await started(page);
  await place(page, 0, 'b1');
  await place(page, 1, 'l3');
  await place(page, 2, 'v4'); // Night Shift
  await place(page, 3, 'c1');
  await expect.poll(async () => (await playedBonuses(page)).length, { timeout: 30_000 }).toBe(1);
  const [b] = await playedBonuses(page);
  expect(b.id).toBe('dusk-1');
  expect(b.until - b.at).toBeCloseTo(9.6, 2);
  await expect.poll(() => bbe(page, 'time'), { timeout: 15_000 }).toBeGreaterThan(b.at + 0.2);
  for (const slot of [0, 1, 2]) await expect(page.locator(`[data-slot="${slot}"]`)).toHaveClass(/bb-move/);
  await expect(page.locator('[data-slot="3"]')).not.toHaveClass(/bb-move/);
  await expect.poll(() => bbe(page, 'time'), { timeout: 15_000 }).toBeGreaterThan(b.until + 0.2);
  await expect(page.locator('[data-slot="0"]')).not.toHaveClass(/bb-move/);
});

test('a Switch during a bonus goes on in the chorus', async ({ page }) => {
  test.setTimeout(60_000);
  await started(page);
  await place(page, 0, 'b1');
  await place(page, 1, 'l3');
  await place(page, 2, 'v4');
  await expect.poll(async () => (await playedBonuses(page)).length, { timeout: 30_000 }).toBe(1);
  const [b] = await playedBonuses(page);
  await expect.poll(() => bbe(page, 'time'), { timeout: 15_000 }).toBeGreaterThan(b.at + 0.1);
  await expect(page.locator('.bb-switch')).toBeEnabled({ timeout: 10_000 });
  await page.keyboard.press('c');
  await expect.poll(async () => (await playedBonuses(page))[0].keys.at(-1), { timeout: 10_000 }).toBe('dusk@100#chorus');
  expect((await playedBonuses(page))[0].until).toBeCloseTo(b.until, 3);
});

test('not-found combos show their name and hint, never the recipe', async ({ page }) => {
  await started(page);
  await page.locator('.bb-album').click();
  const panel = page.locator('.bb-album-panel');
  await expect(panel).toBeVisible();
  await expect(page.locator('.bb-album')).toHaveText('Album 0/12');
  const row = panel.locator('[data-combo="dusk-1"]');
  await expect(row).toContainText('Night Shift');
  await expect(row).toContainText('A walking bass under a hum');
  for (const id of ['b1', 'l3', 'v4']) await expect(row).not.toContainText((await page.locator(`.bb-tray [data-sound="${id}"]`).textContent())!);
  await expect(row.locator('.bb-combo-load')).toHaveCount(0);
  await panel.locator('[data-tab="chip"]').click();
  await expect(panel.locator('[data-combo="chip-1"]')).toBeVisible();
  await expect(panel.locator('[data-combo="dusk-1"]')).toBeHidden();
});

test('each playing character has a ring whose arc shows how much of an unfound combo it helps play', async ({ page }) => {
  await started(page);
  const ring = (slot: number) => page.locator(`.bb-char[data-slot="${slot}"]`);
  await expect(ring(0)).not.toHaveClass(/ringed/);
  await place(page, 0, 'b1');
  await expect(ring(0)).toHaveClass(/ringed/);
  await expect(ring(0)).toHaveAttribute('data-ring', '33');
  await place(page, 1, 'l3'); // Night Shift is b1 l3 v4
  await expect(ring(0)).toHaveAttribute('data-ring', '67');
  await expect(ring(1)).toHaveAttribute('data-ring', '67');
  await place(page, 3, 'c1'); // in no Dusk combo: an empty ring
  await expect(ring(3)).toHaveClass(/ringed/);
  await expect(ring(3)).toHaveAttribute('data-ring', '0');
  await place(page, 2, 'v4');
  await expect(ring(2)).toHaveAttribute('data-ring', '100');
  await expect(ring(2)).toHaveClass(/full/);
  await expect(ring(4)).not.toHaveClass(/ringed/);
});

test('the warmth meter fills, the close characters glow and the Album row says close', async ({ page }) => {
  await started(page);
  const heat = page.locator('.bb-heat');
  await expect(heat).toBeHidden();
  await place(page, 0, 'b1');
  await expect(heat).toBeVisible();
  await expect(heat.locator('.lit')).toHaveCount(1);
  await expect(page.locator('.bb-char.hot')).toHaveCount(0);
  await place(page, 1, 'l3'); // Night Shift is b1 l3 v4
  await expect(heat.locator('i')).toHaveCount(3);
  await expect(heat.locator('.lit')).toHaveCount(2);
  await expect(heat).toHaveClass(/warm/);
  await expect(page.locator('.bb-char.hot')).toHaveCount(2);
  await expect(page.locator('.bb-char[data-slot="0"]')).toHaveClass(/hot/);
  await expect(page.locator('.bb-char[data-slot="1"]')).toHaveClass(/hot/);
  await page.locator('.bb-album').click();
  await expect(page.locator('[data-combo="dusk-1"] .bb-close')).toBeVisible();
  await expect(page.locator('[data-combo="dusk-2"] .bb-close')).toBeHidden();
  await page.locator('.bb-album').click();
  await place(page, 2, 'v4');
  await expect(heat).toHaveClass(/full/);
  await expect(heat.locator('.lit')).toHaveCount(3);
});

test("one sound short of an unfound combo: \"Something's close…\" and the Album button glows", async ({ page }) => {
  await started(page);
  await place(page, 0, 'b1');
  await expect(page.locator('.bb-album')).not.toHaveClass(/warm/);
  await place(page, 1, 'l3');
  await expect(page.locator('.bb-album')).toHaveClass(/warm/);
  await expect(page.locator('.bb-say')).toHaveText("Something's close…");
  await page.keyboard.press('2');
  await page.keyboard.press('m');
  await expect(page.locator('.bb-album')).not.toHaveClass(/warm/);
});

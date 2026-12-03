import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const URL = '/tools/building-moisture-visualiser';
const step = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^Step ${n}:`) });

async function open(page: Page) {
  await page.goto(URL);
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seen')) {
      localStorage.clear();
      indexedDB.deleteDatabase('fmstead-moisture-photos');
      sessionStorage.setItem('seen', '1');
    }
  });
});

test('the guidance is shown first, with a quick check of a room under it and the advanced tool kept out of the way', async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Quick check', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Air carries water' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check a room', exact: true })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toBeVisible();
  await expect(step(page, 1)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeHidden();
  // Every picture says it is an illustration.
  await expect(page.getByText('AI-generated illustration, not a real building')).toBeVisible();
});

test('it moves on by itself, and stops when paused', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await expect(step(page, 1)).toHaveAttribute('aria-current', 'step');
  await page.clock.runFor(9100);
  await expect(step(page, 2)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('heading', { name: 'Warm air holds more' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.clock.runFor(40000);
  await expect(step(page, 2)).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Play' }).click();
  await page.clock.runFor(9100);
  await expect(step(page, 3)).toHaveAttribute('aria-current', 'step');
});

test('the guidance does not move on while it is out of view', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await page.getByRole('heading', { name: 'Check a room', exact: true }).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 3000);
  // The page reports that it has scrolled out of view on its next frame, which is real time, not the test's clock.
  await page.waitForTimeout(500);
  await page.clock.runFor(30000);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(step(page, 1)).toHaveAttribute('aria-current', 'step');
});

test('Pause holds the pictures still as well as the steps, and Play carries on', async ({ page }) => {
  await open(page);
  // The drifting dots are a CSS animation: Pause must stop it.
  const dot = page.locator('svg [data-loop]').first();
  await expect(dot).toBeVisible();
  const state = () => dot.evaluate((el) => getComputedStyle(el).animationPlayState);
  expect(await state()).toBe('running');
  await page.getByRole('button', { name: 'Pause' }).click();
  expect(await state()).toBe('paused');
  await page.getByRole('button', { name: 'Play' }).click();
  expect(await state()).toBe('running');

  // The jar's percentage is driven from script: Pause must stop that loop too.
  await page.getByRole('button', { name: 'Pause' }).click();
  await step(page, 2).click();
  const readout = page
    .locator('svg text')
    .filter({ hasText: /^\d{2,3}$/ })
    .first();
  await expect(readout).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(async () => readout.textContent(), { timeout: 8000 }).not.toBe(await readout.textContent());
  await page.getByRole('button', { name: 'Pause' }).click();
  const held = await readout.textContent();
  await page.waitForTimeout(1500);
  expect(await readout.textContent()).toBe(held);
});

test('pausing does not redraw a picture, so its animations carry on from where they were', async ({ page }) => {
  await open(page);
  await step(page, 5).click();
  const bead = page.locator('svg [data-loop]').first();
  await expect(bead).toBeAttached();
  const handle = await bead.elementHandle();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Play' }).click();
  // The very same element is still on the page: nothing was torn down and rebuilt.
  expect(await handle!.evaluate((n) => n.isConnected)).toBe(true);
  await step(page, 4).click();
  const pin = page.locator('svg [data-loop]').first();
  const pinHandle = await pin.elementHandle();
  await page.getByRole('button', { name: 'Pause' }).click();
  expect(await pinHandle!.evaluate((n) => n.isConnected)).toBe(true);
});

test('stepping through every picture, and the advanced tool, logs no errors', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    // Content-security reports and the like are not this page's drawing; anything about React or the page's script is.
    if (m.type() === 'error' && !/csp|Content Security Policy|Failed to load resource/i.test(m.text()))
      problems.push(m.text());
  });
  await open(page);
  for (let n = 1; n <= 7; n++) await step(page, n).click();
  await page.getByRole('button', { name: 'Advanced tool', exact: true }).click();
  expect(problems).toEqual([]);
});

test('the meter picture compares readings with each other and carries no dry, damp or wet bands', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await step(page, 6).click();
  const label = await page.getByRole('img', { name: /moisture meter/ }).getAttribute('aria-label');
  expect(label).toMatch(/not a percentage of water/);
  expect(label).not.toMatch(/\b(dry|damp|wet)\b.*\b(band|level|limit)\b/i);
});

test('it stops on the last step instead of looping', async ({ page }) => {
  await page.clock.install();
  await open(page);
  // Each step is timed after the page has drawn the one before, so move the clock one step at a time.
  for (let i = 0; i < 7; i++) await page.clock.runFor(9100);
  await expect(step(page, 7)).toHaveAttribute('aria-current', 'step');
  await page.clock.runFor(60000);
  await expect(step(page, 7)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: 'Check a room', exact: true })).toBeVisible();
});

test('Back, Next, the step markers and the arrow keys all move it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(step(page, 2)).toHaveAttribute('aria-current', 'step');
  await step(page, 5).click();
  await expect(page.getByRole('heading', { name: 'Not all damp is condensation' })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(step(page, 4)).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Back', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(step(page, 5)).toHaveAttribute('aria-current', 'step');
  await page.keyboard.press('ArrowLeft');
  await expect(step(page, 4)).toHaveAttribute('aria-current', 'step');
  // Moving it by hand is announced; the page does not talk over a screen reader by moving on by itself.
  await expect(page.getByRole('status').filter({ hasText: 'step 4 of 7' })).toHaveCount(1);
});

test('the toggle switches to the advanced tool and back, and remembers the choice', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Advanced tool', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toHaveCount(0);
  // The guidance stays above whichever tool is open.
  await expect(page.getByRole('heading', { name: 'Air carries water' })).toBeVisible();
  await page.reload();
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeVisible();
  await page.getByRole('button', { name: 'Quick check', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeHidden();
});

test('the last step takes you to the quick check, or starts it from an example', async ({ page }) => {
  await open(page);
  await step(page, 7).click();
  await page.getByRole('button', { name: 'Check a room', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toBeFocused();

  await step(page, 7).click();
  await page.getByRole('button', { name: 'Start from an example' }).first().click();
  await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toHaveValue(/\d/);
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeHidden();
});

test('the last step takes you from the advanced tool to the quick check', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Advanced tool', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toHaveCount(0);
  await step(page, 7).click();
  await page.getByRole('button', { name: 'Check a room', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Quick check', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toBeFocused();
  await expect(page.getByRole('toolbar', { name: 'Investigation' })).toBeHidden();
});

test('the result is announced when it changes, and not on every number typed', async ({ page }) => {
  await open(page);
  const status = page.locator('#quick-check [role="status"]');
  await page.getByRole('spinbutton', { name: 'Room air temperature' }).fill('20');
  await page.getByRole('spinbutton', { name: 'Room relative humidity' }).fill('60');
  await expect(status).toHaveText('');
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('8');
  await expect(status).toHaveText('Condensation');
  // A different number in the same result changes nothing that is announced.
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('9');
  await expect(status).toHaveText('Condensation');
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('17');
  await expect(status).toHaveText('OK');
});

test('readings someone has entered are not replaced by the example without asking', async ({ page }) => {
  await open(page);
  await page.getByRole('spinbutton', { name: 'Room air temperature' }).fill('19');
  await page.waitForTimeout(600);
  await step(page, 7).click();
  await page.getByRole('button', { name: 'Start from an example' }).first().click();
  await expect(page.getByText(/replaces the readings you have entered here/)).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toHaveValue('19');
});

test('the quick check says whether condensation is likely, and shares its readings with the advanced tool', async ({
  page,
}) => {
  await open(page);
  const label = page.locator('[data-verdict]');
  await expect(
    page.getByText('Enter the room temperature and the room humidity and the surface temperature'),
  ).toBeVisible();
  await expect(label).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'Room air temperature' }).fill('20');
  await page.getByRole('spinbutton', { name: 'Room relative humidity' }).fill('60');
  // Air at 20 °C and 60 % has a dew point of about 12 °C.
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('8');
  await expect(label).toHaveText('Condensation');
  await expect(label).toHaveAttribute('data-verdict', 'bad');
  await expect(page.getByText(/water can form on anything at or below 12\.0 °C/)).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('14.5');
  await expect(label).toHaveText('Condensation risk');
  await expect(label).toHaveAttribute('data-verdict', 'warn');
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('17');
  await expect(label).toHaveText('OK');
  await expect(label).toHaveAttribute('data-verdict', 'ok');

  // What was entered is there in the advanced tool, and a change there shows in the quick check.
  await page.getByRole('button', { name: 'Advanced tool', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Air temperature' }).first()).toHaveValue('20');
  await page.getByRole('spinbutton', { name: 'Air temperature' }).first().fill('15');
  await page.getByRole('button', { name: 'Quick check', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Room air temperature' })).toHaveValue('15');
});

test('the quick check shows the coldest surface of an example, and keeps the one chosen while it is typed into', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Start from an example' }).first().click();
  const surface = page.getByRole('combobox', { name: 'Which surface is it?' });
  // The cold bedroom's window reveal (10.8 °C) is colder than its main external wall (15.0 °C).
  await expect(surface).toHaveValue('windowReveal');
  await expect(page.getByRole('spinbutton', { name: 'Surface temperature' })).toHaveValue('10.8');
  await expect(page.locator('[data-verdict]')).toHaveText('Condensation');
  // Typing a warmer number does not hop to another surface part-way through.
  await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill('20');
  await expect(surface).toHaveValue('windowReveal');
  await expect(page.getByRole('spinbutton', { name: 'Surface temperature' })).toHaveValue('20');
  await expect(page.locator('[data-verdict]')).toHaveText('OK');
  // Choosing another surface shows its own reading.
  await surface.selectOption('externalWall');
  await expect(page.getByRole('spinbutton', { name: 'Surface temperature' })).toHaveValue('15');
});

for (const width of [320, 768, 1280]) {
  test(`the quick check has no accessibility violations and fits at ${width}px, whatever it says`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.getByRole('spinbutton', { name: 'Room air temperature' }).fill('20');
    await page.getByRole('spinbutton', { name: 'Room relative humidity' }).fill('60');
    for (const [reading, expected] of [
      ['', 'none'],
      ['8', 'bad'],
      ['14.5', 'warn'],
      ['17', 'ok'],
      ['19.5', 'ok'],
    ] as const) {
      await page.getByRole('spinbutton', { name: 'Surface temperature' }).fill(reading);
      if (expected === 'none') await expect(page.locator('[data-verdict]')).toHaveCount(0);
      else await expect(page.locator('[data-verdict]')).toHaveAttribute('data-verdict', expected);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations, `${reading || 'no reading'} at ${width}`).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${reading || 'no reading'} at ${width}`).toBeLessThanOrEqual(0);
      // Each label on the bar is inside the bar's own card, with none sitting on another.
      const boxes = await page.locator('#quick-check [data-row]').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { l: r.left, r: r.right, t: r.top, b: r.bottom };
        }),
      );
      const card = await page.locator('#quick-check').boundingBox();
      for (const box of boxes) {
        expect(box.l).toBeGreaterThanOrEqual(card!.x);
        expect(box.r).toBeLessThanOrEqual(card!.x + card!.width);
      }
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1)) expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).toBe(false);
    }
  });
}

test('the quick check says so when an imported investigation has no surface to check', async ({ page }) => {
  await open(page);
  await page.getByRole('spinbutton', { name: 'Room air temperature' }).fill('20');
  await page.getByRole('spinbutton', { name: 'Room relative humidity' }).fill('60');
  await page.waitForTimeout(700);
  // The saved record, with its surfaces taken away (the page's own buttons only remove surfaces a person added).
  await page.evaluate(() => {
    const key = 'fmstead-moisture-investigation-v1';
    const record = JSON.parse(localStorage.getItem(key)!);
    record.surfaces = [];
    localStorage.setItem(key, JSON.stringify(record));
  });
  await page.reload();
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
  await expect(page.getByText('There is no surface to check')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Which surface is it?' })).toHaveCount(0);
});

test('with reduced motion nothing moves by itself and there is no play button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await open(page);
  await page.clock.runFor(60000);
  await expect(step(page, 1)).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play' })).toHaveCount(0);
  await expect(page.getByText('Your device asks for less motion')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(step(page, 2)).toHaveAttribute('aria-current', 'step');
});

test('with reduced motion the warm and cool picture is driven by a slider the person moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await step(page, 2).click();
  const slider = page.getByRole('slider', { name: 'Temperature' });
  await expect(slider).toBeVisible();
  const ring = page
    .locator('svg text')
    .filter({ hasText: /^\d{2,3}$/ })
    .first();
  const cold = Number(await ring.textContent());
  await slider.fill('24');
  const warm = Number(await ring.textContent());
  // The same water in a bigger space: the percentage full falls as the air warms.
  expect(warm).toBeLessThan(cold);
  expect(cold).toBeGreaterThan(85);
  expect(warm).toBeLessThan(45);
});

test('the pictures use the engine’s numbers: the room view and the cooling bands agree on the dew point', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await step(page, 3).click();
  await expect(page.getByRole('img', { name: /dew point, 13\.2 degrees/ })).toBeAttached();
  await expect(page.getByText('100 %')).toHaveCount(1);
  await step(page, 4).click();
  await expect(page.getByRole('img', { name: /corner and window reveal are below the dew point/ })).toBeVisible();
});

test('nothing leaves the browser', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:3000')) requests.push(r.url());
  });
  await open(page);
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next', exact: true }).click();
  expect(requests).toEqual([]);
});

for (const width of [320, 768, 1180]) {
  test(`every step fits ${width}px and has no accessibility violations`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.getByRole('button', { name: 'Pause' }).click();
    for (let n = 1; n <= 7; n++) {
      await step(page, n).click();
      // Let the picture finish fading in: contrast is measured on what is drawn at that moment.
      await page.waitForTimeout(700);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations, `step ${n}`).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `step ${n}`).toBeLessThanOrEqual(0);
    }
  });
}

test('every painted picture and texture the steps use is served, and none is missing', async ({ page }) => {
  const painted = new Map<string, number>();
  page.on('response', (r) => {
    // The file's own URL constant shadows the global one here, so the path is read from the text.
    const path = r
      .url()
      .replace(/^https?:\/\/[^/]+/, '')
      .split('?')[0]!;
    if (path.startsWith('/moisture/')) painted.set(path, r.status());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  for (let n = 1; n <= 6; n++) {
    await step(page, n).click();
    await expect(step(page, n)).toHaveAttribute('aria-current', 'step');
  }
  // The steps use the plates for the air, the glass, a room corner, the three sources and the brick of the meter's wall.
  for (const file of ['air', 'glass', 'glass-misted', 'room', 'leak', 'rain', 'ground', 'tex-brick']) {
    await expect.poll(() => painted.get(`/moisture/${file}.webp`)).toBe(200);
  }
  expect([...painted.values()].filter((status) => status !== 200)).toEqual([]);
});

test('the Mechanisms pictures load their painted sections', async ({ page }) => {
  const seen = new Map<string, number>();
  page.on('response', (r) => {
    const path = r
      .url()
      .replace(/^https?:\/\/[^/]+/, '')
      .split('?')[0]!;
    if (path.startsWith('/moisture/')) seen.set(path, r.status());
  });
  await page.addInitScript(() => localStorage.setItem('fmstead-moisture-view', 'full'));
  await open(page);
  await page.getByRole('tab', { name: 'Mechanisms', exact: true }).click();
  await expect.poll(() => seen.get('/moisture/section-standard.webp')).toBe(200);
  // Each different layout has its own section: a suspended timber floor, and a roof.
  const picker = page.getByRole('group', { name: 'Choose a mechanism' });
  await picker.getByRole('button', { name: /Subfloor/ }).click();
  await expect.poll(() => seen.get('/moisture/section-subfloor.webp')).toBe(200);
  await picker.getByRole('button', { name: /roof leak/i }).click();
  await expect.poll(() => seen.get('/moisture/section-roof.webp')).toBe(200);
  expect([...seen.values()].filter((status) => status !== 200)).toEqual([]);
});

test('the page declares a share picture that is served', async ({ page, request }) => {
  await open(page);
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toMatch(/\/moisture\/og\.jpg$/);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  const response = await request.get('/moisture/og.jpg');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('image/jpeg');
});

test('the Mechanisms pictures can be shown in a modern cavity wall, with the layers a surveyor expects', async ({
  page,
}) => {
  const seen = new Map<string, number>();
  page.on('response', (r) => {
    const path = r
      .url()
      .replace(/^https?:\/\/[^/]+/, '')
      .split('?')[0]!;
    if (path.startsWith('/moisture/')) seen.set(path, r.status());
  });
  await page.addInitScript(() => localStorage.setItem('fmstead-moisture-view', 'full'));
  await open(page);
  await page.getByRole('tab', { name: 'Mechanisms', exact: true }).click();
  const wall = page.getByRole('group', { name: 'Wall construction' });
  await expect(wall.getByRole('button', { name: 'Traditional solid wall' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('svg[data-image]').first()).toHaveAttribute('aria-label', /traditional solid brick wall/);
  await wall.getByRole('button', { name: 'Modern cavity wall' }).click();
  await expect(wall.getByRole('button', { name: 'Modern cavity wall' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('svg[data-image]').first()).toHaveAttribute('aria-label', /modern cavity wall/);
  await expect.poll(() => seen.get('/moisture/section-standard-cavity.webp')).toBe(200);
  // A suspended timber floor has a cavity version too; the roof is one picture of its eaves.
  const picker = page.getByRole('group', { name: 'Choose a mechanism' });
  await picker.getByRole('button', { name: /Subfloor/ }).click();
  await expect.poll(() => seen.get('/moisture/section-subfloor-cavity.webp')).toBe(200);
  await picker.getByRole('button', { name: /roof leak/i }).click();
  await expect.poll(() => seen.get('/moisture/section-roof.webp')).toBe(200);
  await expect(page.getByText('This picture is the eaves of a roof')).toBeVisible();
  expect(seen.has('/moisture/section-roof-cavity.webp')).toBe(false);
  // A retained-ground wall is shown solid, and says so.
  await picker.getByRole('button', { name: /Lateral moisture/ }).click();
  await expect(page.getByText('retained-ground wall, which is shown solid')).toBeVisible();
  expect([...seen.values()].filter((status) => status !== 200)).toEqual([]);
});

test('interstitial condensation always shows the wall in layers, whichever wall is chosen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fmstead-moisture-view', 'full'));
  await open(page);
  await page.getByRole('tab', { name: 'Mechanisms', exact: true }).click();
  await page
    .getByRole('group', { name: 'Choose a mechanism' })
    .getByRole('button', { name: /Interstitial condensation/ })
    .click();
  await expect(page.locator('svg[data-image]').first()).toHaveAttribute('aria-label', /modern cavity wall/);
  await expect(page.getByText('always shows a cavity wall')).toBeVisible();
});

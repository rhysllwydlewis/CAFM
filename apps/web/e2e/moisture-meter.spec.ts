import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const URL = '/tools/building-moisture-visualiser';

/** On a phone the save, export and report buttons fold behind one button; open it. On a wide screen they are in the row. */
async function showSaveAndReports(page: Page) {
  if ((page.viewportSize()?.width ?? 0) > 760) return;
  const summary = page.getByText('Save, export and reports', { exact: true });
  const details = page.locator('details', { has: summary });
  if ((await details.getAttribute('open')) === null) await summary.click();
}

async function open(page: Page) {
  await page.goto(URL);
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
}
async function loadExample(page: Page, title: string) {
  await page.getByLabel('Load an example').selectOption({ label: title });
  await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeVisible();
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seen')) {
      localStorage.clear();
      // These tests are of the advanced tool. The guidance and the quick check, which are shown first, have their own tests.
      localStorage.setItem('fmstead-moisture-view', 'full');
      indexedDB.deleteDatabase('fmstead-moisture-photos');
      sessionStorage.setItem('seen', '1');
    }
  });
});

test('low-level readings with a tide mark: ground moisture is possible, never demonstrated, and the caution is stated', async ({
  page,
}) => {
  await open(page);
  await loadExample(page, 'A wall with elevated low-level moisture readings');
  await tab(page, 'Evidence');
  const ground = page.getByRole('article').filter({ hasText: 'Ground-related moisture' });
  await expect(ground.getByText('Possible mechanism')).toBeVisible();
  await expect(ground).toContainText(
    'cannot be diagnosed from elevated low-level readings from an electronic meter alone',
  );
  await expect(ground.getByText('Condition demonstrated by measurements')).toHaveCount(0);
});

test('readings are entered per wall and visit, on a scale the method gives, and impossible ones are refused', async ({
  page,
}) => {
  await open(page);
  await tab(page, 'Meter readings');
  await page.getByLabel('New wall name').fill('Test wall');
  await page.getByRole('button', { name: 'Add wall' }).click();
  await page.getByLabel('New visit name').fill('First visit');
  await page.getByRole('button', { name: 'Add visit' }).click();

  const add = page.getByRole('button', { name: 'Add reading' });
  await page.getByRole('spinbutton', { name: 'Along the wall' }).fill('500');
  await page.getByRole('spinbutton', { name: 'Up from the floor' }).fill('300');
  await page.getByRole('spinbutton', { name: 'Reading' }).fill('60');
  await add.click();
  await expect(page.getByRole('cell', { name: '500 mm along, 300 mm up' })).toBeVisible();

  // Off the wall.
  await page.getByRole('spinbutton', { name: 'Along the wall' }).fill('9000');
  await page.getByRole('spinbutton', { name: 'Reading' }).fill('55');
  await add.click();
  await expect(page.getByRole('alert').filter({ hasText: 'off the wall' })).toBeVisible();

  // A method only offers the scales it gives, and a sample is not a pin reading.
  await page.getByLabel('How it was measured').selectOption('sample');
  await expect(page.getByLabel('Scale on the instrument').locator('option')).toHaveText([
    /Gravimetric/,
    /Calcium carbide/,
  ]);
});

test('a WME reading on masonry is never presented as a water content', async ({ page }) => {
  await open(page);
  await tab(page, 'Meter readings');
  await page.getByLabel('New wall name').fill('Wall');
  await page.getByRole('button', { name: 'Add wall' }).click();
  await page.getByLabel('New visit name').fill('Visit');
  await page.getByRole('button', { name: 'Add visit' }).click();
  await page.getByLabel('How it was measured').selectOption('pin');
  await page.getByLabel('Scale on the instrument').selectOption('wme');
  await page.getByRole('spinbutton', { name: 'Along the wall' }).fill('400');
  await page.getByRole('spinbutton', { name: 'Up from the floor' }).fill('300');
  await page.getByRole('spinbutton', { name: 'Reading' }).fill('25');
  await page.getByRole('button', { name: 'Add reading' }).click();
  await page.getByText('Comparative only').click();
  await expect(page.getByText(/does not mean the masonry holds 25 % water/).first()).toBeVisible();
  await expect(page.getByText(/no published dry, damp or wet band/)).toBeVisible();
});

test('timber readings use the published screening level and show the balance with the room air', async ({ page }) => {
  await open(page);
  await page.getByRole('spinbutton', { name: 'Air temperature' }).first().fill('21');
  await page.getByRole('spinbutton', { name: 'Relative humidity' }).first().fill('50');
  await tab(page, 'Meter readings');
  await page.getByLabel('New wall name').fill('Floor');
  await page.getByRole('button', { name: 'Add wall' }).click();
  await page.getByLabel('New visit name').fill('Visit');
  await page.getByRole('button', { name: 'Add visit' }).click();
  await page.getByLabel('How it was measured').selectOption('pin');
  await page.getByLabel('Material measured').selectOption('timber');
  await page.getByRole('spinbutton', { name: 'Along the wall' }).fill('400');
  await page.getByRole('spinbutton', { name: 'Up from the floor' }).fill('300');
  await page.getByRole('spinbutton', { name: 'Reading' }).fill('23');
  await page.getByRole('button', { name: 'Add reading' }).click();
  await page.getByText('At or above the screening level').click();
  await expect(page.getByText(/about 20 % moisture content/)).toBeVisible();
  await expect(page.getByText(/would settle at about 9\.\d % moisture content/)).toBeVisible();
});

test('the wall map separates measured points from the estimate between them, and compares visits', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A building drying following a repaired leak');
  await tab(page, 'Wall map');
  await expect(page.getByText(/not a measurement of the wall between them/)).toBeVisible();
  await expect(page.getByRole('group', { name: /Elevation of Kitchen wall/ })).toBeVisible();
  await page.getByLabel('Visit', { exact: true }).selectOption({ label: 'Week 6 2026-10-26' });
  await page.getByLabel('Compare with an earlier visit').selectOption({ label: 'Week 0 2026-09-14' });
  const table = page.getByRole('table', { name: /Change since Week 0/ });
  await expect(table.getByRole('row')).toHaveCount(7);
  await expect(table).toContainText('−');
  await expect(page.getByRole('img', { name: /Up the wall: reading against height/ })).toBeVisible();
});

test('clicking the wall adds a reading on the same scale as the ones shown', async ({ page }) => {
  await open(page);
  await loadExample(page, 'An inconclusive moisture investigation');
  await tab(page, 'Wall map');
  const map = page.getByRole('group', { name: /Elevation of Hall wall/ });
  await map.click({ position: { x: 100, y: 100 } });
  await page.getByRole('spinbutton', { name: 'Reading' }).fill('47');
  await page.getByRole('button', { name: 'Add reading' }).click();
  await expect(map.getByRole('button', { name: /^47 relative/ })).toBeVisible();
});

test('a photograph of a wall stays in the browser and goes into an export', async ({ page }) => {
  await open(page);
  await loadExample(page, 'An inconclusive moisture investigation');
  await tab(page, 'Wall map');
  // A 1 x 1 PNG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  await page
    .locator('input[type="file"][accept^="image"]')
    .setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('region', { name: /The wall map/ }).locator('image')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Remove the photograph' })).toBeVisible();

  const download = page.waitForEvent('download');
  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Export investigation' }).click();
  const text = await (await import('node:fs/promises')).readFile((await (await download).path())!, 'utf8');
  expect(text).toContain('"photos"');
  expect(text).toContain('data:image/jpeg;base64,');

  await page.getByRole('button', { name: 'Remove the photograph' }).click();
  await expect(page.getByRole('region', { name: /The wall map/ }).locator('image')).toHaveCount(0);
});

test('every mechanism has a scene with switches, and says what cannot be concluded', async ({ page }) => {
  await open(page);
  await tab(page, 'Mechanisms');
  const picker = page.getByRole('group', { name: 'Choose a mechanism' });
  await expect(picker.getByRole('button')).toHaveCount(16);
  const total = await picker.getByRole('button').count();
  for (let i = 0; i < total; i++) {
    await picker.getByRole('button').nth(i).click();
    await expect(page.getByRole('img', { name: /./ }).first()).toBeVisible();
    await expect(page.getByText('What cannot be concluded')).toBeVisible();
    await expect(page.getByRole('checkbox').first()).toBeVisible();
  }
  await picker.getByRole('button', { name: /Ground moisture and rising damp/ }).click();
  const svg = page.getByRole('img', { name: /Ground moisture and rising damp/ });
  await expect(svg).toHaveAccessibleName(/No damp-proof course, or it has failed: on/);
  await page.getByRole('checkbox', { name: 'No damp-proof course, or it has failed' }).uncheck();
  await expect(svg).toHaveAccessibleName(/No damp-proof course, or it has failed: off/);
  await expect(page.getByText(/not drawn to scale, and they do not calculate how much water moves/)).toBeVisible();
});

test('a mechanism shows what the readings say about it, apart from the demonstration', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A suspected plumbing leak');
  await tab(page, 'Mechanisms');
  await page
    .getByRole('group', { name: 'Choose a mechanism' })
    .getByRole('button', { name: /A plumbing leak/ })
    .click();
  const mine = page.locator('div', { has: page.getByRole('heading', { name: 'In your investigation' }) }).last();
  await expect(mine).toContainText('Supporting evidence present');
  await expect(mine).toContainText('demonstration of the mechanism');
});

test('the new views fit a phone and a tablet and have no accessibility violations', async ({ page }) => {
  // The guidance above the tool fades from one step to the next; with reduced motion it is still, so nothing is measured mid-fade.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await loadExample(page, 'A suspected plumbing leak');
    for (const name of ['Meter readings', 'Wall map', 'Mechanisms', 'Evidence']) {
      await tab(page, name);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${name} at ${width}`,
      ).toBeLessThanOrEqual(width);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map(({ id, nodes }) => ({ name, width, id, nodes: nodes.map((n) => n.target) }))).toEqual(
        [],
      );
    }
  }
});

test('meter readings entered by hand are not replaced by an example without asking', async ({ page }) => {
  await open(page);
  await tab(page, 'Meter readings');
  await page.getByLabel('New wall name').fill('Mine');
  await page.getByRole('button', { name: 'Add wall' }).click();
  await page.getByLabel('Load an example').selectOption({ label: 'A suspected plumbing leak' });
  await expect(page.getByRole('alert').filter({ hasText: 'replaces the readings you have entered' })).toBeVisible();
});

test('each observation is answered Yes, No or Not known, and the count of answers follows', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A suspected plumbing leak');
  await tab(page, 'Meter readings');
  const pipes = page.getByRole('group', { name: 'Plumbing or heating pipes behind or near the readings' });
  await expect(pipes.getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('p').filter({ hasText: /\d+ of \d+ answered/ })).toContainText('1 of');
  const tide = page.getByRole('group', { name: 'A tide mark or staining at low level' });
  await expect(tide.getByRole('button', { name: 'Not known' })).toHaveAttribute('aria-pressed', 'true');
  await tide.getByRole('button', { name: 'No', exact: true }).click();
  await expect(tide.getByRole('button', { name: 'No', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(tide.getByRole('button', { name: 'Not known' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('p').filter({ hasText: /\d+ of \d+ answered/ })).toContainText('2 of');
});

test('the wall map names each column of readings in its profile up the wall', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A suspected plumbing leak');
  await tab(page, 'Wall map');
  const key = page.getByRole('list', { name: 'Which line is which' });
  await expect(key.getByRole('listitem')).toHaveCount(3);
  // Named for where the readings really are along the wall, not for the edge of a group.
  await expect(key).toContainText('500 mm along');
  await expect(key).toContainText('1500 mm along');
  await expect(key).toContainText('2500 mm along');
  // The saved image copies a key from a span swatch or a small picture, so each entry has one, or the image shows
  // names with no colours.
  for (const entry of await key.getByRole('listitem').all()) await expect(entry.locator('span').first()).toBeAttached();
});

test('the observation buttons stay inside their box on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page);
  await loadExample(page, 'A suspected plumbing leak');
  await tab(page, 'Meter readings');
  const box = await page
    .locator('fieldset', { has: page.getByText('What was observed', { exact: true }) })
    .boundingBox();
  const cards = page.locator('[data-answer]');
  expect(await cards.count()).toBeGreaterThan(5);
  // The page clips what overflows instead of scrolling, so the cards themselves are measured against their box.
  for (const card of await cards.all()) {
    const r = await card.boundingBox();
    expect(r!.x + r!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
  }
});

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

/** On a narrow screen the readings fold away after something is loaded; open them to type in them. */
async function showReadings(page: Page) {
  const details = page.locator('details', { has: page.getByRole('heading', { name: 'Readings', exact: true }) });
  if ((await details.getAttribute('open')) === null) await details.locator(':scope > summary').click();
}

const inside = (page: Page) => page.getByRole('group', { name: 'Inside air' });

async function loadExample(page: Page, title: string) {
  await page.getByLabel('Load an example').selectOption({ label: title });
  await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // Each test starts from nothing saved in the browser.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seen')) {
      localStorage.clear();
      // These tests are of the advanced tool. The guidance and the quick check, which are shown first, have their own tests.
      localStorage.setItem('fmstead-moisture-view', 'full');
      sessionStorage.setItem('seen', '1');
    }
  });
});

test('it is public, and the footer links to it from the homepage', async ({ page }) => {
  await page.goto('/');
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'Building Moisture Visualiser' });
  await expect(link).toHaveAttribute('href', URL);
  await link.click();
  await expect(page).toHaveURL(URL);
  await expect(page.getByRole('heading', { level: 1, name: 'Building Moisture Visualiser' })).toBeVisible();
  await expect(page).toHaveTitle(/Building Moisture Visualiser/);
});

test('it can be found: description, structured data and sitemap', async ({ page, request }) => {
  await open(page);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /dew point/i);
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '[]');
  expect(data.map((d: { '@type': string }) => d['@type'])).toEqual(['WebApplication', 'FAQPage']);
  expect(data[0].isAccessibleForFree).toBe(true);
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Disallow: /app/');
});

test('20 °C and 75 % RH gives a dew point near 15.4 °C, and a 14 °C surface is below it', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('75');
  await page
    .getByRole('group', { name: 'Surface temperatures' })
    .getByRole('spinbutton', { name: 'Main external wall' })
    .fill('14');
  await page.getByRole('tab', { name: 'What it means' }).click();
  await page.getByText('Dew point', { exact: true }).first().click();
  await expect(page.getByText('15.4 °C').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Room' }).click();
  await page
    .getByRole('list', { name: 'Surfaces' })
    .getByRole('button', { name: /Main external wall/ })
    .click();
  const callout = page.locator('[class*="callout"]');
  await expect(callout).toContainText('above 100 %');
  await expect(callout).toContainText('condensation is possible');
  await page.getByRole('tab', { name: 'Evidence' }).click();
  await expect(page.getByRole('heading', { name: 'Surface condensation' })).toBeVisible();
  await expect(page.getByText('Condition demonstrated by measurements').first()).toBeVisible();
});

test('a blank reading is never treated as zero', async ({ page }) => {
  await open(page);
  await expect(
    page.getByText('Enter the inside air temperature and humidity to bring the room to life.'),
  ).toBeVisible();
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  // No humidity yet: nothing is calculated, and the surface cannot be judged.
  await page.getByRole('tab', { name: 'Evidence' }).click();
  await expect(page.getByText('Insufficient evidence').first()).toBeVisible();
  await expect(page.getByText('Enter inside air temperature and humidity.')).toBeVisible();
  await page.getByRole('tab', { name: 'What it means' }).click();
  await expect(page.getByText('Explanations appear here')).toBeVisible();
});

test('impossible readings are refused with a reason', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('120');
  await expect(page.getByText(/Outside the range this tool accepts/)).toBeVisible();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Relative humidity must be between 0 and 100 %' }).first(),
  ).toBeVisible();
  await inside(page).getByLabel('Humidity reading').selectOption('dewPoint');
  await inside(page).getByRole('spinbutton', { name: 'Dew point' }).fill('25');
  await expect(
    page.getByRole('alert').filter({ hasText: 'dew point cannot be higher than the air temperature' }).first(),
  ).toBeVisible();
});

test('the examples show what they say they show', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page
    .getByRole('list', { name: 'Surfaces' })
    .getByRole('button', { name: /Window reveal/ })
    .click();
  await expect(page.locator('[class*="callout"]')).toContainText('condensation is possible');
  await loadExample(page, 'An external corner with elevated surface humidity');
  await page.getByRole('tab', { name: 'Evidence' }).click();
  await expect(
    page.getByRole('article').filter({ hasText: 'Thermal bridging' }).getByText('Possible mechanism'),
  ).toBeVisible();
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Surface condensation' })
      .getByText('Not demonstrated by these measurements'),
  ).toBeVisible();
});

test('what if: warming a surface by 3 K removes condensation conditions, and the readings stay as the baseline', async ({
  page,
}) => {
  await open(page);
  await loadExample(page, 'A cold window reveal');
  await page.getByRole('tab', { name: 'What if' }).click();
  await page.getByRole('slider', { name: 'Window reveal', exact: true }).fill('3');
  const row = page.getByRole('row', { name: /Window reveal/ });
  await expect(row).toContainText('11.8 → 14.8 °C');
  await expect(row).toContainText('Yes → No');
  await expect(page.getByText('If window reveal were 3.0 K warmer')).toBeVisible();
  // Heating the air does not warm the surfaces.
  await page.getByRole('button', { name: 'Back to the readings' }).click();
  await page.getByRole('button', { name: 'Heat the room by 3 K' }).click();
  await expect(page.getByText('Surface temperatures are unchanged')).toBeVisible();
  await expect(page.getByRole('row', { name: /Window reveal/ })).toContainText('11.8 → 11.8 °C');
});

test('humidity: cold damp air holds less water than warm room air', async ({ page }) => {
  await open(page);
  await loadExample(page, 'Warm indoor air against cold outdoor air');
  await page.getByRole('tab', { name: 'Humidity' }).click();
  await expect(page.getByText(/would take water out of the room/)).toBeVisible();
  await expect(page.getByRole('row', { name: /Water in the air/ })).toContainText('6.1 g/m³');
  await expect(page.getByRole('row', { name: /Water in the air/ })).toContainText('11.2 g/m³');
  // Warmed with nothing added, outside air at 5 °C and 90 % ends up near 34 %.
  await page.getByRole('slider', { name: 'Warm the outside air to' }).fill('20');
  await expect(page.getByText(/humidity ratio stays at/)).toContainText('34 %');
});

test('the chart plots the readings and explains a selected point', async ({ page }) => {
  await open(page);
  await loadExample(page, 'Warm indoor air against cold outdoor air');
  await page.getByRole('tab', { name: 'Chart' }).click();
  await expect(page.getByRole('group', { name: /Psychrometric chart with Outside air at 5.0 degrees/ })).toBeVisible();
  await page.getByRole('button', { name: /Outside air: 5.0 degrees/ }).click();
  await expect(page.getByRole('heading', { name: /Outside air: 5.0 °C, 90 % RH/ })).toBeVisible();
  await page.getByRole('button', { name: 'Engineering' }).click();
  await expect(page.locator('[class*="wetBulb"]').first()).toBeAttached();
});

test('the client presentation is built from the readings and can be stepped through', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.getByRole('button', { name: 'Present to a client' }).click();
  const dialog = page.getByRole('dialog', { name: 'Client presentation' });
  await expect(dialog.getByRole('heading', { name: 'What we measured' })).toBeVisible();
  await expect(dialog.getByText('17.5 °C')).toBeVisible();
  for (const title of [
    'What the measurements mean',
    'What is happening at the surfaces',
    'What could be going on',
    'What changing conditions could achieve',
    'What needs further investigation',
  ]) {
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('heading', { name: title })).toBeVisible();
  }
  await page.keyboard.press('ArrowLeft');
  await expect(dialog.getByRole('heading', { name: 'What changing conditions could achieve' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('readings are kept in this browser, exported, imported and cleared', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('19');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('60');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('19');

  const download = page.waitForEvent('download');
  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Export investigation' }).click();
  const file = await download;
  const path = await file.path();
  expect(file.suggestedFilename()).toMatch(/\.json$/);

  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('button', { name: 'Yes, clear everything' }).click();
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('');

  await page.locator('input[type="file"]').setInputFiles(path!);
  // Importing reads the file first, and on a narrow screen the readings fold away when it is done: wait for that
  // before opening them, or they are opened a moment too early and then folded.
  await expect(page.getByText('Investigation loaded.')).toBeVisible();
  await showReadings(page);
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('19');

  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"nope":1}') });
  await expect(page.getByText(/not a valid investigation file|version of the tool/)).toBeVisible();
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('19');
});

test('the room view shows its values, including on a phone', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  const room = page.locator('svg[data-image="Room view"]');
  // The window reveal is below the dew point in this example; its value is drawn in the room and is not hidden.
  await expect(room.getByText('10.8 °C')).toBeVisible();
  await expect(room.getByText('above 100 %')).toBeVisible();
});

test('the vapour pressure graph keeps every marker on it, even for extreme values', async ({ page }) => {
  // With reduced motion the markers are placed at once instead of gliding there, so what is measured is where they end up.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.getByRole('tab', { name: 'Condensation' }).click();
  // Very dry air and a very cold surface put the dew point and surface far below 0 °C; hot, humid air puts the water
  // vapour near the top of the graph. Each marker must stay inside the picture.
  const graph = page.locator('svg[data-image="Saturation vapour pressure"]');
  for (const [humidity, surface, air] of [
    ['5', '-10', '17.5'],
    ['95', '40', '40'],
  ] as const) {
    await page.getByRole('slider', { name: 'Room air temperature' }).fill(air);
    await page.getByRole('slider', { name: 'Room relative humidity' }).fill(humidity);
    await page.getByRole('slider', { name: 'Surface temperature' }).fill(surface);
    await expect
      .poll(async () =>
        graph.evaluate((svg) => {
          const frame = svg.getBoundingClientRect();
          const markers = Array.from(svg.querySelectorAll('[class*="move"]'));
          return (
            markers.length === 3 &&
            markers.every((m) => {
              const box = m.getBoundingClientRect();
              return (
                box.left >= frame.left - 1 &&
                box.right <= frame.right + 1 &&
                box.top >= frame.top - 1 &&
                box.bottom <= frame.bottom + 1
              );
            })
          );
        }),
      )
      .toBe(true);
  }
});

test('the first step of the client presentation gives its large figures room, so they do not sit on their labels', async ({
  page,
}) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.getByRole('button', { name: 'Present to a client' }).click();
  const figure = page.getByRole('dialog', { name: 'Client presentation' }).locator('ul li strong').first();
  await expect(figure).toBeVisible();
  // The page's own line height is a fixed 20px. A 48px figure in a 20px line spills onto the text above and below it.
  const { lineBox, fontSize } = await figure.evaluate((el) => ({
    lineBox: el.getBoundingClientRect().height,
    fontSize: parseFloat(getComputedStyle(el).fontSize),
  }));
  expect(lineBox).toBeGreaterThanOrEqual(fontSize);
});

test('what if draws each surface before and after the change as bars, with the screening level marked', async ({
  page,
}) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.getByRole('tab', { name: 'What if', exact: true }).click();
  await page.getByRole('button', { name: 'Remove 1.5 g/kg of water' }).click();
  const bars = page.locator('svg[data-image="Surface humidity, measured and in the scenario"]');
  await expect(bars).toBeVisible();
  await expect(bars.getByText('Window reveal')).toBeVisible();
  await expect(bars.getByText('Screening level 80 %')).toBeVisible();
  // Its description gives the numbers for anyone who cannot see it.
  await expect(bars).toHaveAttribute('aria-label', /Window reveal: 105 % now/);
});

test('every mechanism is drawn with a key to its marks, and the picker chooses between them', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.getByRole('tab', { name: 'Mechanisms', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Key to the pictures' })).toBeVisible();
  const picker = page.getByRole('group', { name: 'Choose a mechanism' });
  await expect(picker.getByRole('button')).toHaveCount(16);
  await picker.getByRole('button', { name: /Penetrating damp/ }).click();
  await expect(picker.getByRole('button', { name: /Penetrating damp/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Penetrating damp', level: 3 })).toBeVisible();
});

test('reduced motion stops the animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  // Droplets and water molecules both stop, and are still drawn.
  for (const part of ['sceneBead', 'sceneMolecule']) {
    const moving = page.locator(`[class*="${part}"]`).first();
    await expect(moving).toBeAttached();
    expect(await moving.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  }
});

for (const width of [320, 768, 1180]) {
  test(`fits a ${width}px screen and has no accessibility violations on every view`, async ({ page }) => {
    // The guidance above the tool fades from one step to the next; with reduced motion it is still, so nothing is measured mid-fade.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await loadExample(page, 'A cold bedroom with high humidity');
    for (const name of ['Room', 'Condensation', 'Humidity', 'What if', 'Chart', 'What it means', 'Evidence']) {
      await page.getByRole('tab', { name }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map(({ id, nodes }) => ({ name, id, nodes: nodes.map((n) => n.target) }))).toEqual([]);
    }
  });
}

test('the print summary is hidden on screen', async ({ page }) => {
  await open(page);
  await expect(page.locator('[class*="printRoot"]')).toBeHidden();
});

test('printing shows only the summary, built from the readings', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.emulateMedia({ media: 'print' });
  const summary = page.locator('[class*="printRoot"]');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('Illustrative example');
  await expect(summary).toContainText('Window reveal');
  await expect(summary).toContainText('Limits of this summary');
  await expect(page.getByRole('tablist')).toBeHidden();
});

test('an example stops being an example once its readings are changed', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await showReadings(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('18');
  await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeHidden();
});

test('the presentation makes the page behind it inert and gives focus back', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  const present = page.getByRole('button', { name: 'Present to a client' });
  await present.click();
  await expect(page.getByRole('dialog', { name: 'Client presentation' })).toBeVisible();
  expect(await page.evaluate(() => document.querySelectorAll('body > [inert]').length)).toBeGreaterThan(0);
  // The tool is out of sight (and its animation stops) while the presentation is open.
  await expect(page.locator('#tool')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await page.evaluate(() => document.querySelectorAll('body [inert]').length)).toBe(0);
  await expect(present).toBeFocused();
});

test('a reading beyond the edge of the chart is held at the edge and says so', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('50');
  const out = page.getByRole('group', { name: 'Outside air' });
  await out.getByRole('spinbutton', { name: 'Air temperature' }).fill('-20');
  await out.getByRole('spinbutton', { name: 'Relative humidity' }).fill('80');
  await page.getByRole('tab', { name: 'Chart' }).click();
  await expect(page.getByText('Outside air (off the chart)')).toBeVisible();
});

test('zero humidity is refused', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('0');
  await expect(page.getByText(/zero humidity is not a real measurement/).first()).toBeVisible();
});

test('cooling air below its dew point says water has been lost, not that it is unchanged', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('75');
  await page.getByRole('tab', { name: 'Humidity' }).click();
  await page.getByRole('slider', { name: 'Change the inside air temperature to' }).fill('10');
  await expect(page.getByText(/cannot keep all its water/)).toBeVisible();
  await expect(page.getByText(/humidity ratio stays at/)).toBeHidden();
});

test('a what-if change that cannot be worked out is refused and never described to the client', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('20');
  await inside(page).getByRole('spinbutton', { name: 'Relative humidity' }).fill('75');
  await page.getByRole('tab', { name: 'What if' }).click();
  await page.getByRole('slider', { name: 'Add or remove water from the air' }).fill('4');
  await expect(page.getByText(/The moisture change was not applied/)).toBeVisible();
  await expect(page.getByText(/g\/kg of water were added/)).toBeHidden();
});

test('the page stops adding surfaces at the limit the file format accepts', async ({ page }) => {
  await open(page);
  const add = page.getByRole('button', { name: 'Add surface' });
  for (let i = 0; i < 35; i++) await add.click();
  await expect(add).toBeDisabled();
  await expect(page.getByText(/most surfaces one investigation holds \(40\)/)).toBeVisible();
  // What the page can create can be exported and imported again.
  const download = page.waitForEvent('download');
  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Export investigation' }).click();
  const path = await (await download).path();
  await page.locator('input[type="file"]').setInputFiles(path!);
  await expect(page.getByText('Investigation loaded.')).toBeVisible();
});

test('printing gives only the summary pages, with no blank pages after it', async ({ page }) => {
  await open(page);
  await loadExample(page, 'A cold bedroom with high humidity');
  await page.emulateMedia({ media: 'print' });
  // The guidance above the tool and the tool switch are not part of the printed summary.
  await expect(page.getByRole('heading', { name: 'Air carries water' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Advanced tool', exact: true })).toBeHidden();
  const pdf = await page.pdf({ format: 'A4' });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  expect(pages).toBeGreaterThanOrEqual(1);
  expect(pages).toBeLessThanOrEqual(3);
});

test('loading an example does not replace the readings someone has entered until they say so', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('19');
  await page.getByLabel('Load an example').selectOption({ label: 'A cold bedroom with high humidity' });
  const warning = page.getByRole('alert').filter({ hasText: 'replaces the readings you have entered' });
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: 'Keep my readings' }).click();
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('19');
  await page.getByLabel('Load an example').selectOption({ label: 'A cold bedroom with high humidity' });
  await page.getByRole('button', { name: 'Replace my readings' }).click();
  await showReadings(page);
  await expect(inside(page).getByRole('spinbutton', { name: 'Air temperature' })).toHaveValue('17.5');
});

test('the presentation shows what was measured even when too little was entered to calculate', async ({ page }) => {
  await open(page);
  await inside(page).getByRole('spinbutton', { name: 'Air temperature' }).fill('19');
  await page.getByRole('button', { name: 'Present to a client' }).click();
  const dialog = page.getByRole('dialog', { name: 'Client presentation' });
  await expect(dialog.getByText('19.0 °C')).toBeVisible();
  await expect(dialog.getByText('no humidity reading')).toBeVisible();
});

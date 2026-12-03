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
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
async function loadLoggerExample(page: Page) {
  await page.getByLabel('Load an example').selectOption({ label: 'A week of logger readings in a cold bedroom' });
  await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeVisible();
  await tab(page, 'Logger data');
}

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

function csv(opts: { surface?: boolean; gap?: boolean } = {}) {
  const lines = [opts.surface ? 'Time,Room temp,Room RH,Cold corner' : 'Time,Room temp,Room RH'];
  for (let h = 0; h < 72; h++) {
    if (opts.gap && h >= 30 && h < 40) continue;
    const d = 13 + Math.floor(h / 24);
    const hh = String(h % 24).padStart(2, '0');
    const temp = 16 + 3 * Math.sin((h / 24) * 2 * Math.PI);
    const rh = 70 - 8 * Math.sin((h / 24) * 2 * Math.PI);
    lines.push(
      `${d}/11/2026 ${hh}:00,${temp.toFixed(1)},${rh.toFixed(0)}${opts.surface ? `,${(temp - 6).toFixed(1)}` : ''}`,
    );
  }
  return lines.join('\n');
}
async function importCsv(page: Page, text: string, name = 'logger.csv') {
  await page
    .locator('input[type="file"][accept*="csv"]')
    .first()
    .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
}

test('the example record shows its gaps, periods and a surface humidity chart, with the hypothetical and measured kept apart', async ({
  page,
}) => {
  await open(page);
  await loadLoggerExample(page);
  const summary = page.getByRole('list').filter({ hasText: 'The record runs from' });
  await expect(summary).toContainText('1 gap in the record (5 counting each channel)');
  await expect(summary).toContainText('was at or below the dew point of the room air');
  await expect(summary).toContainText('this does not show that water formed');
  await expect(
    page.getByRole('table').filter({ hasText: 'Gaps in the record' }).or(page.getByText('Gaps in the record')).first(),
  ).toBeVisible();
  await expect(page.getByText('Surface relative humidity, from the recorded surface temperature')).toBeVisible();
  // Nothing hypothetical until asked for.
  await expect(page.getByText('Hypothetical, not recorded')).toHaveCount(0);
  await page.getByLabel('Try a surface temperature (hypothetical)').fill('8');
  await expect(page.getByText('Hypothetical, not recorded')).toBeVisible();
});

test('a line stops at a gap in the record instead of crossing it', async ({ page }) => {
  await open(page);
  await loadLoggerExample(page);
  const chart = page
    .locator('figure')
    .filter({ has: page.getByText('Temperatures', { exact: true }) })
    .first();
  // Four lines, each in two runs either side of the gap.
  await expect(chart.locator('svg[data-image] polyline')).toHaveCount(8);
});

test('an imported file is mapped by the user, UK dates are read day first and no surface humidity is invented', async ({
  page,
}) => {
  await open(page);
  await tab(page, 'Logger data');
  await importCsv(page, csv({ gap: true }));
  await expect(page.getByRole('heading', { name: /Say what each column/ })).toBeVisible();
  await expect(page.getByLabel('What column 2 is')).not.toHaveValue('ignore');
  await expect(page.getByText(/First reading 13\/11\/2026 00:00, last 15\/11\/2026 23:00/)).toBeVisible();
  await page.getByRole('button', { name: 'Import these readings' }).click();
  await expect(page.getByText('Imported 2 channels from logger.csv.')).toBeVisible();
  await expect(page.getByText(/1 gap in the record/)).toBeVisible();
  // There is no surface channel, so no surface humidity chart or surface figures.
  await expect(page.getByText('Surface relative humidity, from the recorded surface temperature')).toHaveCount(0);
  await expect(page.getByText(/was at or below the dew point of the room air for/)).toHaveCount(0);
});

test('a surface column is listed as a recorded surface and its humidity is calculated', async ({ page }) => {
  await open(page);
  await tab(page, 'Logger data');
  await importCsv(page, csv({ surface: true }));
  // A column the tool cannot recognise is left as not used until the user says what it is.
  await expect(page.getByLabel('What column 4 is')).toHaveValue('ignore');
  await page.getByLabel('What column 4 is').selectOption({ label: 'Surface temperature' });
  await page.getByLabel('Which surface column 4 is').selectOption({ label: 'External corner' });
  await page.getByRole('button', { name: 'Import these readings' }).click();
  await expect(page.getByText('Imported 3 channels from logger.csv.')).toBeVisible();
  await expect(page.getByText('Surface relative humidity, from the recorded surface temperature')).toBeVisible();
});

test('the record can be scrubbed, and loading a moment into the investigation asks first', async ({ page }) => {
  await open(page);
  await loadLoggerExample(page);
  const scrub = page.getByLabel('Time in the record');
  await scrub.fill('100');
  const clock = page.locator('output');
  await expect(clock.first()).not.toHaveText('02/11/2026 00:00');
  const at = await clock.first().innerText();
  await page.getByRole('button', { name: 'Use these readings in the investigation' }).click();
  await expect(page.getByText(`Load the readings at ${at} into your investigation?`)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Use these readings in the investigation' })).toBeVisible();
  await page.getByRole('button', { name: 'Use these readings in the investigation' }).click();
  await page.getByRole('button', { name: 'Yes, load them' }).click();
  await tab(page, 'Room');
  await expect(page.getByLabel('Air temperature').first()).not.toHaveValue('17');
});

test('playback runs and pauses, and is off when the device asks for less motion', async ({ page }) => {
  await open(page);
  await loadLoggerExample(page);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  const pause = page.getByRole('tabpanel', { name: 'Logger data' }).getByRole('button', { name: 'Pause' });
  await expect(pause).toBeVisible();
  await expect(page.locator('output').first()).not.toHaveText('02/11/2026 00:00');
  await pause.click();
  await expect(play).toBeVisible();

  await page.waitForTimeout(700);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
  await tab(page, 'Logger data');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeDisabled();
  await expect(page.getByText('Playback is off because your device asks for less motion')).toBeVisible();
});

test('the logger data is kept when the investigation is saved and reloaded', async ({ page }) => {
  await open(page);
  await loadLoggerExample(page);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('#tool[data-ready="true"]')).toBeAttached();
  await tab(page, 'Logger data');
  await expect(page.getByText(/1 gap in the record \(5 counting each channel\)/)).toBeVisible();
});

test('a file that is not a logger record is refused with a reason', async ({ page }) => {
  await open(page);
  await tab(page, 'Logger data');
  await importCsv(page, 'just some words\nand some more words');
  await expect(page.getByRole('alert').or(page.getByRole('status')).first()).toBeVisible();
  await expect(page.getByText(/1 gap in the record \(5 counting each channel\)/)).toHaveCount(0);
});

for (const width of [320, 768, 1180]) {
  test(`the logger tab has no accessibility violations and does not scroll sideways at ${width}px`, async ({
    page,
  }) => {
    // The guidance above the tool fades from one step to the next; with reduced motion it is still, so nothing is measured mid-fade.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await loadLoggerExample(page);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

for (const [button, name] of [
  ['Technical report (PDF)', 'technical'],
  ['Client report (PDF)', 'client'],
] as const) {
  test(`the ${name} report downloads as a PDF made in the browser`, async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:3000')) requests.push(r.url());
    });
    await open(page);
    await page
      .getByLabel('Load an example')
      .selectOption({ label: 'A wall with elevated low-level moisture readings' });
    await expect(page.getByRole('note').filter({ hasText: 'Illustrative example' })).toBeVisible();
    await showSaveAndReports(page);
    await page.getByLabel('Prepared by, shown on the reports (optional)').fill('A. Surveyor');
    const download = page.waitForEvent('download');
    await showSaveAndReports(page);
    await page.getByRole('button', { name: button }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(new RegExp(`${name}-report\\.pdf$`));
    const path = await file.path();
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(path!);
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(bytes.subarray(-6).toString('latin1')).toBe('%%EOF\n');
    await expect(page.getByText(/report was made in your browser and downloaded/)).toBeVisible();
    expect(requests).toEqual([]);
  });
}

test('a view saves as a PNG made in the browser, for each tab that has a picture', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost:3000')) requests.push(r.url());
  });
  await open(page);
  await loadLoggerExample(page);
  for (const name of ['Logger data', 'Room', 'Humidity', 'Mechanisms']) {
    await tab(page, name);
    const download = page.waitForEvent('download');
    await showSaveAndReports(page);
    await page.getByRole('button', { name: 'Save this view as an image' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.png$/);
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync((await file.path())!);
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    // A picture of several charts is taller than wide; a blank one would be tiny.
    expect(bytes.length).toBeGreaterThan(5000);
  }
  expect(requests).toEqual([]);
});

test('saving an image on a tab with no picture says so', async ({ page }) => {
  await open(page);
  await tab(page, 'Evidence');
  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Save this view as an image' }).click();
  await expect(page.getByText('There is no picture on this tab to save')).toBeVisible();
});

test('imported logger readings are protected from being replaced without asking', async ({ page }) => {
  await open(page);
  await tab(page, 'Logger data');
  await importCsv(page, csv());
  await page.getByRole('button', { name: 'Import these readings' }).click();
  await expect(page.getByText('Imported 2 channels from logger.csv.')).toBeVisible();
  await page.getByLabel('Load an example').selectOption({ label: 'A cold bedroom with high humidity' });
  await expect(page.getByText(/replaces the readings you have entered here/)).toBeVisible();
  // Nothing has been replaced yet.
  await expect(page.getByText('Imported 2 channels from logger.csv.')).toBeVisible();
});

test('the report uses the humidity level chosen on the logger tab', async ({ page }) => {
  await open(page);
  await loadLoggerExample(page);
  await page.getByLabel('Count time at or above this room humidity').fill('60');
  await expect(page.getByText(/at or above 60 %/).first()).toBeVisible();
  const download = page.waitForEvent('download');
  await showSaveAndReports(page);
  await page.getByRole('button', { name: 'Technical report (PDF)' }).click();
  const file = await download;
  const { readFileSync } = await import('node:fs');
  const text = readFileSync((await file.path())!).toString('latin1');
  // Page text is written as hex strings, so look for the sentence in that form.
  const hex = Buffer.from('at or above 60 %').toString('hex');
  expect(text.replace(/\s/g, '')).toContain(hex);
});

test('a file kept in UK local time keeps the hour that repeats when the clocks go back', async ({ page }) => {
  await open(page);
  await tab(page, 'Logger data');
  const times = ['00:30', '01:00', '01:30', '01:00', '01:30', '02:00'];
  const lines = ['Time,Room temp,Room RH', ...times.map((t, i) => `25/10/2026 ${t},${16 + i * 0.2},60`)];
  await importCsv(page, lines.join('\n'));
  // Six rows are read whichever basis is chosen; what differs is whether the repeated hour keeps its readings.
  await expect(page.getByText(/2 channels from 6 rows/)).toBeVisible();
  await page
    .getByLabel('The times in the file are')
    .selectOption({ label: 'UK local time (GMT and British Summer Time)' });
  await expect(page.getByText(/does not exist/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Import these readings' }).click();
  await expect(page.getByText('Imported 2 channels from logger.csv.')).toBeVisible();
  const summary = page.getByRole('list').filter({ hasText: 'The record runs from' });
  await expect(summary).toContainText('25/10/2026 00:30 to 25/10/2026 02:00');
  // Six readings half an hour apart across the clock change make two hours, with no gap.
  await expect(summary).toContainText('2 h');
  await expect(summary).toContainText('No gaps were found in the record');
  await expect(page.getByText('The times are UK clock time')).toBeVisible();
});

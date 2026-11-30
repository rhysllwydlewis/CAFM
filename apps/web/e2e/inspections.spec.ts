import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function signInAs(page: Page, persona: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email or username').fill(persona + '@demo.example');
  await page.getByLabel('Password', { exact: true }).fill('FmsDemo!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function assertAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((violation) => [violation.id, violation.nodes.map((node) => node.target)])).toEqual([]);
}

test('lists the demo inspections and the forms, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspections and audits' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Inspections' }).getByText('Fire door check').first()).toBeVisible();
  await assertAccessible(page);
  await page.goto('/app/inspections/forms');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspection forms' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Fire door check' })).toBeVisible();
  await assertAccessible(page);
});

test('designs a form, starts an inspection from it, answers it and completes it', async ({ page }) => {
  const name = 'Roof check ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/forms/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Question 1 in section 1', { exact: true }).fill('Gutters clear');
  await page.getByRole('button', { name: 'Save form' }).click();
  await expect(page.getByRole('link', { name })).toBeVisible();

  await page.goto('/app/inspections/new');
  await page.getByLabel('Form').selectOption({ label: name });
  await page.getByRole('button', { name: 'Start inspection' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  await assertAccessible(page);

  // A required question left blank stops completion, and says so.
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  // An answer that is cleared and saved stays cleared after a reload.
  const note = page.getByLabel('Note for Gutters clear');
  await note.fill('Leaves in the gutter');
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect(page.getByText('Answers saved.')).toBeVisible();
  await note.fill('');
  await page.getByRole('button', { name: 'Save answers' }).click();
  await expect(page.getByText('Answers saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Note for Gutters clear')).toHaveValue('');

  await page.getByLabel('Pass', { exact: true }).check();
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  await expect(page.getByText('Completed', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('Pass', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete inspection' })).toHaveCount(0);
});

test('starts an inspection for a chosen asset and person', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/new');
  const assignee = page.getByLabel('Given to (optional)');
  const person = await assignee.locator('option').nth(1).textContent();
  await assignee.selectOption({ index: 1 });
  // Choose a place that has an asset of its own: the asset list follows the place.
  const assets = (await (await page.request.get('/api/assets?limit=100')).json()) as {
    items: { locationId: string }[];
  };
  const places = await page
    .getByLabel('Place')
    .locator('option')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
  const placeId = assets.items.map((item) => item.locationId).find((id) => places.includes(id));
  expect(placeId).toBeTruthy();
  await page.getByLabel('Place').selectOption(placeId!);
  const asset = page.getByLabel('Asset (optional)');
  await expect.poll(() => asset.locator('option').count()).toBeGreaterThan(1);
  await asset.selectOption({ index: 1 });
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Start inspection' }).click();
  await expect(page).toHaveURL(/\/app\/inspections\/[0-9a-f-]{36}$/);
  await page.goto('/app/inspections');
  await expect(
    page
      .getByRole('region', { name: 'Inspections' })
      .getByText(person ?? '', { exact: true })
      .first(),
  ).toBeVisible();
});

test('keeps a requester out', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/inspections');
  await expect(page.getByText('Your role doesn’t include Inspections & audits')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start an inspection' })).toHaveCount(0);
  await page.goto('/app/inspections/forms/new');
  await expect(page).toHaveURL(/\/app\/inspections$/);
});

test('shows the actions and schedules, and adds a schedule', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/actions');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspection actions' })).toBeVisible();
  await assertAccessible(page);
  await page.goto('/app/inspections/schedules');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspection schedules' })).toBeVisible();
  const name = 'Quarterly walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Add schedule' }).click();
  await expect(page.getByRole('region', { name: 'Schedules' }).getByText(name)).toBeVisible();
  await assertAccessible(page);
});

test('hides schedule editing from someone who cannot manage inspections', async ({ page }) => {
  await signInAs(page, 'technician');
  await page.goto('/app/inspections/schedules');
  await expect(page.getByRole('heading', { level: 1, name: 'Inspection schedules' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add schedule' })).toHaveCount(0);
});

test('adds a building round, walks it and finishes it', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/rounds');
  await expect(page.getByRole('heading', { level: 1, name: 'Building rounds' })).toBeVisible();
  await assertAccessible(page);
  await page.getByRole('link', { name: 'Add a round' }).click();
  const name = 'Evening walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Stops, one per line').fill('Boiler room\nMain entrance');
  await page.getByRole('button', { name: 'Add round' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const code = (await page
    .getByText(/fmstead:chk:/)
    .first()
    .textContent())!
    .replace(/.*fmstead:chk:/, '')
    .trim();
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Start walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Walk of ${name}` })).toBeVisible();
  await page.getByRole('button', { name: 'Finish walk' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText(/scan every required/i);
  await page.getByLabel('Label code').fill(code);
  await page.getByRole('button', { name: 'Record stop' }).click();
  await expect(page.getByText('Stop recorded.')).toBeVisible();
  await page.getByLabel('How').selectOption('manual');
  await page.getByLabel('Note (needed for a problem, or when the label would not read)').fill('Label torn off');
  await page.getByRole('button', { name: 'Record stop' }).click();
  await expect(page.getByText('Stop recorded.')).toBeVisible();
  // A problem found after a stop was recorded as fine can still be reported, by hand when the label will not read.
  await page.getByLabel('How').selectOption('manual');
  await page.getByLabel('Stop (only if the label would not read)').selectOption({ label: 'Boiler room (recorded)' });
  await page.getByLabel('Result').selectOption('issue');
  await page.getByLabel('Note (needed for a problem, or when the label would not read)').fill('Pipe leaking');
  await page.getByRole('button', { name: 'Record stop' }).click();
  await expect(page.getByText('Pipe leaking')).toBeVisible();
  await page.getByRole('button', { name: 'Finish walk' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Walk finished.' })).toBeVisible();
  await assertAccessible(page);
});

test('edits a building round and keeps the label code of a stop that stays', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/rounds/new');
  const name = 'Edit walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Stops, one per line').fill('Plant room\nRoof hatch');
  await page.getByRole('button', { name: 'Add round' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const codeOf = async () =>
    (await page
      .getByText(/fmstead:chk:/)
      .first()
      .textContent())!
      .replace(/.*fmstead:chk:/, '')
      .trim();
  const before = await codeOf();
  await page.getByRole('link', { name: 'Edit round' }).click();
  await assertAccessible(page);
  await page.getByLabel('Name', { exact: true }).fill(name + ' (updated)');
  const walker = page.getByLabel('Given to (optional)');
  await walker.selectOption({ index: 1 });
  const stopAsset = page.getByLabel('Stop 1 asset');
  if ((await stopAsset.locator('option').count()) > 1) await stopAsset.selectOption({ index: 1 });
  await page.getByLabel('Stop 1 label').fill('');
  await page.getByRole('button', { name: 'Save round' }).click();
  await expect(page.getByText('Give every stop a label')).toBeVisible();
  await page.getByLabel('Stop 1 label').fill('Plant room');
  await page.getByRole('button', { name: 'Remove stop 2' }).click();
  await page.getByRole('button', { name: 'Add a stop' }).click();
  await page.getByLabel('Stop 2 label').fill('Car park gate');
  await page.getByRole('button', { name: 'Save round' }).click();
  await expect(page.getByRole('heading', { level: 1, name: name + ' (updated)' })).toBeVisible();
  await expect(page.getByText('Car park gate')).toBeVisible();
  await expect(page.getByText('Roof hatch')).toHaveCount(0);
  expect(await codeOf()).toBe(before);
  await page.getByRole('link', { name: 'Edit round' }).click();
  await expect(page.getByLabel('Given to (optional)')).not.toHaveValue('');
});

test('records a stop by scanning its label with the camera', async ({ page }) => {
  // The browser's code reader and camera are stood in for, so the test does not need a real label or lens.
  await page.addInitScript(() => {
    class FakeDetector {
      async detect() {
        const code = (window as unknown as { __label?: string }).__label;
        return code ? [{ rawValue: code }] : [];
      }
    }
    (window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = FakeDetector;
    navigator.mediaDevices.getUserMedia = async () => {
      // A canvas that keeps repainting gives the video element frames, so play() can finish.
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d')!;
      let tick = 0;
      setInterval(() => context.fillRect(0, 0, 1 + (tick++ % 8), 1), 50);
      return canvas.captureStream(20);
    };
  });
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/rounds/new');
  const name = 'Camera walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Stops, one per line').fill('Lift motor room');
  await page.getByRole('button', { name: 'Add round' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const code = (await page
    .getByText(/fmstead:chk:/)
    .first()
    .textContent())!
    .replace(/.*fmstead:chk:/, '')
    .trim();
  await page.getByRole('button', { name: 'Start walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Walk of ${name}` })).toBeVisible();
  await page.evaluate((label) => ((window as unknown as { __label?: string }).__label = label), 'fmstead:chk:' + code);
  await page.getByRole('button', { name: 'Scan label with camera' }).click();
  await expect(page.getByText('Stop recorded.')).toBeVisible();
  await expect(page.locator('.badge', { hasText: 'Scanned' })).toBeVisible();
});

test('keeps a stop scanned without signal and sends it when the connection returns', async ({ page, context }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/rounds/new');
  const name = 'Offline walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Stops, one per line').fill('Plant room');
  await page.getByRole('button', { name: 'Add round' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const code = (await page
    .getByText(/fmstead:chk:/)
    .first()
    .textContent())!
    .replace(/.*fmstead:chk:/, '')
    .trim();
  await page.getByRole('button', { name: 'Start walk' }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Walk of ${name}` })).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel('Label code').fill(code);
  await page.getByRole('button', { name: 'Record stop' }).click();
  await expect(page.getByText(/saved on this phone and will be sent/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish walk' })).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByText('A saved scan was sent.')).toBeVisible();
  await expect(page.locator('.badge', { hasText: 'Scanned' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Finish walk' })).toBeEnabled();
});

test('walks a building round in the phone layout, with the Rounds tab under it', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/rounds/new');
  const name = 'Phone walk ' + randomUUID().slice(0, 8);
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Stops, one per line').fill('Plant room\nFront gate');
  await page.getByRole('button', { name: 'Add round' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const code = (await page
    .getByText(/fmstead:chk:/)
    .first()
    .textContent())!
    .replace(/.*fmstead:chk:/, '')
    .trim();

  await page.goto('/m/rounds');
  await expect(page.getByRole('heading', { level: 1, name: 'Building rounds' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Rounds' }),
  ).toHaveAttribute('aria-current', 'page');
  await assertAccessible(page);
  await page.locator('.m-card', { hasText: name }).getByRole('button', { name: 'Start walk' }).click();

  await expect(page).toHaveURL(/\/m\/rounds\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const stops = page.getByRole('list').filter({ has: page.getByText('Plant room') });
  await expect(stops.getByRole('listitem')).toHaveCount(2);
  await expect(stops.getByText('Not yet')).toHaveCount(2);
  await expect(
    page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Rounds' }),
  ).toHaveAttribute('aria-current', 'page');

  await page.getByLabel('Label code').fill(code);
  await page.getByRole('button', { name: 'Record stop' }).click();
  await expect(page.getByText('Stop recorded.')).toBeVisible();
  await expect(stops.getByText('Not yet')).toHaveCount(1);
  await expect(stops.locator('time')).toHaveCount(1);
  await assertAccessible(page);

  // The pages hold the organisation's records, so the phone's offline cache must never keep them (sign-out cannot
  // clear it). The app shell is kept, which shows the cache is working.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const paths: string[] = [];
        for (const key of await caches.keys()) {
          for (const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
        }
        return paths;
      }),
    )
    .toContain('/m');
  const kept = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
    }
    return paths;
  });
  expect(kept.filter((path) => path.startsWith('/m/rounds'))).toEqual([]);

  // The open walk is listed again on the phone's rounds list, to carry on from.
  await page.goto('/m/rounds');
  await expect(page.getByRole('link', { name: new RegExp(name) })).toContainText('1 of 2 checkpoints');
});

test('offers a technician only the rounds they may start, and gives a requester no Rounds tab', async ({ page }) => {
  await signInAs(page, 'manager');
  const manager = (await (await page.request.get('/api/inspections/rounds/assignees')).json()).find(
    (person: { name: string }) => person.name === 'Morgan Ellis',
  );
  const place = (await (await page.request.get('/api/locations?limit=1')).json()).items[0].id;
  const suffix = randomUUID().slice(0, 8);
  const make = (name: string, assigneeId?: string) =>
    page.request.post('/api/inspections/rounds', {
      data: { name, locationId: place, assigneeId, checkpoints: [{ label: 'Gate', required: true }] },
    });
  expect((await make('Managers only ' + suffix, manager.id)).status()).toBe(201);
  expect((await make('Anyone ' + suffix)).status()).toBe(201);

  await signInAs(page, 'technician');
  await page.goto('/m/rounds');
  await expect(
    page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Rounds' }),
  ).toBeVisible();
  await expect(
    page.locator('.m-card', { hasText: 'Anyone ' + suffix }).getByRole('button', { name: 'Start walk' }),
  ).toBeVisible();
  // Starting a round given to someone else is refused by the server, so it is not offered.
  await expect(page.getByText('Managers only ' + suffix)).toHaveCount(0);

  await signInAs(page, 'requester');
  await page.goto('/m/rounds');
  await expect(page).toHaveURL(/\/m$/);
  await expect(
    page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Rounds' }),
  ).toHaveCount(0);
});

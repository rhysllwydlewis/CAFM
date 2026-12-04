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
  await page.getByLabel('Question', { exact: true }).fill('Gutters clear');
  await page.getByRole('button', { name: 'Create form' }).click();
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
  // The walk shows how many required stops are done, and the time each stop was recorded.
  await expect(page.getByRole('progressbar', { name: 'Required stops scanned' })).toHaveAttribute('value', '1');
  await expect(page.locator('ol time').first()).toHaveText(/\d{2}:\d{2}/);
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
  // The progress bar counts the required stops scanned, and the stop shows when it was recorded.
  const progress = page.getByRole('progressbar', { name: 'Required stops scanned' });
  await expect(progress).toHaveJSProperty('value', 1);
  await expect(page.locator('li time')).toHaveText(/\d{2}:\d{2}/);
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

test('builds a form with a show-if and rules, saves a draft, previews it and publishes it', async ({ page }) => {
  const name = 'Boiler room ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/forms/new');
  await assertAccessible(page);
  await page.getByLabel('Name', { exact: true }).fill(name);

  // The first question, with a rule on a fail.
  await page.getByLabel('Question', { exact: true }).fill('Boiler runs without fault');
  await page.getByRole('button', { name: 'Add rule' }).click();
  const rule = page.getByRole('group', { name: 'Rule 1' });
  await rule.getByLabel('Require a photo').check();
  await rule.getByLabel('Require a note').uncheck();
  await rule.getByLabel('Raise an action').check();
  await rule.getByLabel('Priority').selectOption('urgent');
  await rule.getByLabel('Category (optional)').fill('Boilers');
  await expect(page.getByText('On fail: photo required + raise urgent action (Boilers)')).toBeVisible();

  // A photo question that is shown only when that one fails.
  await page.getByRole('button', { name: 'Add a Photo question' }).click();
  await page.getByLabel('Question', { exact: true }).fill('Photo of the fault');
  await page.getByLabel('Earlier question').selectOption({ label: 'Boiler runs without fault' });
  await page.getByLabel('Is answered').selectOption('fail');
  await expect(page.getByText('Shown only if "Boiler runs without fault" is fail')).toBeVisible();

  // A temperature with an expected range and a rule for a reading outside it.
  await page.getByRole('button', { name: 'Add a Temperature reading question' }).click();
  await page.getByLabel('Question', { exact: true }).fill('Flow temperature');
  await page.getByLabel('Lowest expected').fill('60');
  await page.getByLabel('Highest expected').fill('80');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await expect(page.getByText('On outside the expected range: note required')).toBeVisible();

  // The preview shows the form as on a phone, and the show-if works in it.
  await page.getByRole('button', { name: 'Preview on mobile' }).click();
  const preview = page.getByRole('dialog', { name: 'Preview on mobile' });
  await expect(preview.getByText('Boiler runs without fault')).toBeVisible();
  await expect(preview.getByText('Photo of the fault')).toHaveCount(0);
  await preview.getByLabel('Fail').check();
  await expect(preview.getByText('Photo of the fault')).toBeVisible();
  await expect(
    preview.getByText('This answer needs a photo. An action will be raised (urgent, Boilers).'),
  ).toBeVisible();
  await preview.getByLabel('Flow temperature', { exact: true }).fill('95');
  await expect(preview.getByText(/Outside the expected range \(60 to 80 °C\)/)).toBeVisible();
  await assertAccessible(page);
  await preview.getByRole('button', { name: 'Close preview' }).click();
  // A closed preview holds no questions, so a camera an asset scan opened there is let go.
  await expect(page.getByRole('dialog', { includeHidden: true }).getByText('Boiler runs without fault')).toHaveCount(0);

  // A new form is created, and then edited as a draft that inspections do not use until it is published.
  await page.getByRole('button', { name: 'Create form' }).click();
  await expect(page.getByRole('link', { name })).toBeVisible();
  await page.getByRole('link', { name }).click();
  await expect(page.getByText('Template v1')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill(name + ' (v2)');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(name + ' (v2)');
  await expect(page.getByText(/Editing a draft/)).toBeVisible();
  // The list says which forms have a draft waiting.
  await page.goto('/app/inspections/forms');
  await expect(page.getByRole('row').filter({ hasText: name }).getByText('Draft saved')).toBeVisible();
  await page.getByRole('link', { name }).click();
  await page.getByRole('button', { name: 'Publish v2' }).click();
  await expect(page.getByRole('link', { name: name + ' (v2)' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: name }).getByText('Draft saved')).toHaveCount(0);
});

test('carries out the new kinds of question, with a rule that needs a photo, and completes it', async ({ page }) => {
  const name = 'Plant walk ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  const made = await page.request.post('/api/inspections/templates', {
    data: {
      name,
      scoring: 'pass_fail',
      passMarkPercent: 80,
      sections: [
        {
          title: 'Plant',
          items: [
            {
              key: 'pump',
              label: 'Pump runs quietly',
              kind: 'pass_fail',
              rules: [
                { when: 'fail', requirePhoto: true, requireNote: true, raise: { priority: 'high' }, notify: false },
              ],
            },
            { key: 'colour', label: 'Indicator colour', kind: 'choice', options: ['Green', 'Amber', 'Red'] },
            { key: 'temp', label: 'Flow temperature', kind: 'temperature', min: 60, max: 80 },
            { key: 'next', label: 'Next service date', kind: 'date', required: false },
            { key: 'tag', label: 'Pump tag', kind: 'asset_scan', required: false },
            { key: 'why', label: 'What is wrong', kind: 'text', showIf: { key: 'pump', equals: 'fail' } },
            { key: 'sign', label: 'Engineer signature', kind: 'signature' },
            // A key that is also an object property is still just a question.
            { key: 'constructor', label: 'Anything else', kind: 'text', required: false },
          ],
        },
      ],
    },
  });
  expect(made.status()).toBe(201);

  await page.goto('/app/inspections/new');
  await page.getByLabel('Form').selectOption({ label: name });
  await page.getByRole('button', { name: 'Start inspection' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  // The question with a show-if is hidden until the answer it depends on is given.
  await expect(page.getByLabel('What is wrong', { exact: true })).toHaveCount(0);

  await page.getByLabel('Amber').check();
  await page.getByLabel('Flow temperature', { exact: true }).fill('95');
  await expect(page.getByText(/Outside the expected range \(60 to 80 °C\)/)).toBeVisible();
  await page.getByLabel('Next service date').fill('2026-12-01');
  await page.getByLabel('Asset code for Pump tag').fill('AST-1');
  await page.getByLabel('Anything else', { exact: true }).fill('Checked at dawn');

  await page.getByLabel('Fail', { exact: true }).check();
  await expect(page.getByLabel('What is wrong', { exact: true })).toBeVisible();
  await expect(page.getByText('This answer needs a photo and a note.')).toBeVisible();
  await assertAccessible(page);

  // A failed answer that needs a photo and a note cannot be completed without them.
  await page.getByLabel('What is wrong', { exact: true }).fill('Bearing noise');
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  await page.getByLabel('Note for Pump runs quietly').fill('Loud bearing');
  await page.getByLabel('Add a photo for Pump runs quietly').setInputFiles({
    name: 'bearing.png',
    mimeType: 'image/png',
    buffer: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
  });
  await expect(page.getByRole('img', { name: 'bearing.png' })).toBeVisible();
  // The signature is still missing, so completing is refused, and then it is drawn and kept.
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const pad = page.getByRole('img', { name: /Signature for Engineer signature/ });
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 60, { steps: 5 });
  await page.mouse.move(box.x + 200, box.y + 20, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Keep signature' }).click();
  await expect(page.getByRole('img', { name: 'signature.png' })).toBeVisible();
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  await expect(page.getByText('Completed', { exact: false }).first()).toBeVisible();
  // The rule raised an action at the priority it names.
  await expect(page.getByText(/Put right: Pump runs quietly \(high/)).toBeVisible();
});

test('clears a show-if when the question it depends on is removed or moved below it', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/forms/new');
  await page.getByLabel('Name', { exact: true }).fill('Show-if tidy ' + randomUUID().slice(0, 8));
  await page.getByLabel('Question', { exact: true }).fill('First question');
  await page.getByRole('button', { name: 'Add a Pass / fail / N/A question' }).click();
  await page.getByLabel('Question', { exact: true }).fill('Second question');
  await page.getByLabel('Earlier question').selectOption({ label: 'First question' });
  await expect(page.getByText('Shown only if "First question" is pass')).toBeVisible();

  // Moving the second question up puts its source below it, so the condition is dropped.
  await page.getByRole('button', { name: 'Move Second question up' }).click();
  await expect(page.getByText(/Shown only if/)).toHaveCount(0);

  // And removing a source drops the condition on the question that was shown by it.
  await page.getByRole('button', { name: 'Move Second question down' }).click();
  await page.getByLabel('Earlier question').selectOption({ label: 'First question' });
  await page.getByRole('button', { name: 'Remove First question' }).click();
  await expect(page.getByText(/Shown only if/)).toHaveCount(0);
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Second question');
  await page.getByRole('button', { name: 'Create form' }).click();
  await expect(page).toHaveURL(/\/app\/inspections\/forms$/);
});

test('says which questions still need an answer when completing is refused', async ({ page }) => {
  const name = 'Missing check ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  const made = await page.request.post('/api/inspections/templates', {
    data: {
      name,
      scoring: 'pass_fail',
      passMarkPercent: 80,
      sections: [
        {
          title: 'Checks',
          items: [
            { key: 'first', label: 'First thing to check', kind: 'pass_fail' },
            { key: 'second', label: 'Second thing to check', kind: 'pass_fail' },
            { key: 'third', label: 'Third thing to check', kind: 'pass_fail' },
          ],
        },
      ],
    },
  });
  expect(made.status()).toBe(201);
  await page.goto('/app/inspections/new');
  await page.getByLabel('Form').selectOption({ label: name });
  await page.getByRole('button', { name: 'Start inspection' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  await page.getByRole('radio', { name: 'Pass', exact: true }).first().check();
  await page.getByRole('button', { name: 'Complete inspection' }).click();
  // The two left blank are named, and the one answered is not.
  const alert = page.locator('p[role="alert"]');
  await expect(alert).toContainText('Still needed: Second thing to check; Third thing to check.');
  await expect(alert).not.toContainText('First thing to check');
});

test('keeps a rule when an option is renamed, shows it as no longer available, and says so on saving', async ({
  page,
}) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/forms/new');
  await page.getByLabel('Name', { exact: true }).fill('Rename option ' + randomUUID().slice(0, 8));
  await page.getByLabel('Question', { exact: true }).fill('Pick one');
  await page.getByLabel('Response type').selectOption('choice');
  await page.getByLabel('Options, one per line').fill('Alpha\nBeta');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByLabel('When the answer is').selectOption('Beta');

  // Renaming the option does not delete its rule.
  await page.getByLabel('Options, one per line').fill('Alpha\nBeta two');
  const rule = page.getByRole('group', { name: 'Rule 1' });
  await expect(rule).toBeVisible();
  await expect(rule.getByLabel('When the answer is')).toHaveValue('Beta');
  await expect(rule.getByRole('option', { name: 'Beta (no longer available)' })).toBeAttached();
  await page.getByRole('button', { name: 'Create form' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('A rule can\'t look for the answer "Beta"');

  // Pointing the rule at the renamed option fixes it.
  await rule.getByLabel('When the answer is').selectOption('Beta two');
  await page.getByRole('button', { name: 'Create form' }).click();
  await expect(page).toHaveURL(/\/app\/inspections\/forms$/);
});

test('lets the scoring weight be cleared and a new one typed', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/inspections/forms/new');
  const weight = page.getByLabel('Scoring weight');
  await expect(weight).toHaveValue('1');
  await weight.fill('');
  await weight.pressSequentially('5');
  await expect(weight).toHaveValue('5');
  // Letters change nothing, and a box left empty goes back to the weight it had.
  await weight.fill('abc');
  await weight.blur();
  await expect(weight).toHaveValue('5');
  await weight.fill('250');
  await weight.blur();
  await expect(weight).toHaveValue('100');
});

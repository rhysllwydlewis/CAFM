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

test('lists the demo contracts with the dates to watch, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await expect(page.getByRole('heading', { level: 1, name: 'Contracts & SLAs' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Contracts' });
  await expect(table.getByRole('link', { name: 'Total FM: Riverside Academy Trust' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Lift maintenance and repair' })).toBeVisible();
  await expect(table.getByText('Draft').first()).toBeVisible();
  await expect(page.getByRole('list', { name: 'Dates to watch' })).toBeVisible();
  await assertAccessible(page);

  await page.getByLabel('Kind').selectOption('supplier');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/kind=supplier/);
  const filtered = page.getByRole('region', { name: 'Contracts' });
  await expect(filtered.getByRole('link', { name: 'Total FM: Riverside Academy Trust' })).toHaveCount(0);
  await expect(filtered.getByRole('link', { name: 'Grounds maintenance' })).toBeVisible();
});

test('shows a contract with its service levels, places and dates', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await page
    .getByRole('region', { name: 'Contracts' })
    .getByRole('link', { name: 'Total FM: Riverside Academy Trust' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: /Total FM: Riverside Academy Trust/ })).toBeVisible();
  const levels = page.getByRole('region', { name: 'Service levels' });
  await expect(levels.getByRole('row', { name: /P1 Emergency 15 min 1 h 4 h Round the clock/ })).toBeVisible();
  await expect(levels.getByRole('row', { name: /P3 Routine 4 h 3 days 10 days Opening hours/ })).toBeVisible();
  const places = page.getByRole('list', { name: 'Places covered' });
  await expect(places.getByText('Riverside Academy')).toBeVisible();
  await expect(places.getByText('St Fagans High School')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Escalation contacts' })).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Your dates' }).getByRole('listitem').filter({ hasText: 'Annual price review' }),
  ).toBeVisible();
  await assertAccessible(page);
});

test('adds a contract, sets its service levels and places and adds a date of its own', async ({ page }) => {
  const name = 'Cleaning ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/contracts/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Kind').selectOption('client');
  await page.getByLabel('Client', { exact: true }).fill('Bute Housing');
  await page.getByLabel('Status').selectOption('active');
  await page.getByLabel('Starts on').fill('2026-01-01');
  await page.getByLabel('Ends on').fill('2030-12-31');
  await page.getByLabel('Value a year').fill('120000');
  await page.getByRole('button', { name: 'Add a contact' }).click();
  await page.getByLabel('Name', { exact: true }).nth(1).fill('Duty manager');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByText('£10,000')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Escalation contacts' }).getByText('Duty manager')).toBeVisible();

  await page.getByRole('link', { name: 'Edit service levels' }).click();
  await page.getByRole('group', { name: 'P2 Urgent' }).getByLabel('Set for this contract').check();
  await page.getByLabel('Respond within for P2 Urgent', { exact: true }).fill('30');
  await page.getByLabel('Unit for respond within for P2 Urgent').selectOption('min');
  await page.getByLabel('Attend within for P2 Urgent', { exact: true }).fill('2');
  await page.getByLabel('Fix within for P2 Urgent', { exact: true }).fill('1');
  await page.getByLabel('Unit for fix within for P2 Urgent').selectOption('d');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Save service levels' }).click();
  const levels = page.getByRole('region', { name: 'Service levels' });
  await expect(levels.getByRole('row', { name: /P2 Urgent 30 min 2 h 1 day Opening hours/ })).toBeVisible();

  await page.getByRole('link', { name: 'Edit places' }).click();
  await page
    .getByRole('group', { name: 'Places' })
    .getByLabel(/Bute Residential/)
    .check();
  await page.getByRole('button', { name: 'Save places' }).click();
  await expect(page.getByRole('list', { name: 'Places covered' }).getByText('Bute Residential')).toBeVisible();

  await page.getByLabel('What is it').fill('Price review');
  await page.getByLabel('Date', { exact: true }).fill('2027-03-01');
  await page.getByRole('button', { name: 'Add date' }).click();
  const own = page.getByRole('list', { name: 'Your dates' });
  await expect(own.getByRole('listitem').filter({ hasText: 'Price review' })).toBeVisible();
  await page.getByRole('button', { name: 'Done Price review' }).click();
  await expect(page.getByRole('button', { name: 'Not done Price review' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove Price review' }).click();
  await expect(page.getByText('No dates of your own yet.')).toBeVisible();

  // End it, so a contract made by the test does not keep setting the times of jobs at Bute Residential.
  await page.getByRole('link', { name: 'Edit contract' }).click();
  await page.getByLabel('Status').selectOption('terminated');
  await page.getByRole('button', { name: 'Save contract' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toContainText('Terminated');
});

test('turns a bad form away with a reason and keeps what was typed', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts/new');
  await page.getByLabel('Name', { exact: true }).fill('Backwards');
  await page.getByLabel('Client', { exact: true }).fill('Someone');
  await page.getByLabel('Starts on').fill('2027-01-01');
  await page.getByLabel('Ends on').fill('2026-01-01');
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('The end date can’t be before the start date.');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Backwards');
  await page.getByLabel('Ends on').fill('');
  await page.getByLabel('Value a year').fill('twelve');
  await page.getByRole('button', { name: 'Add contract' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Enter the yearly value');
});

test('keeps contracts from people who cannot see them', async ({ page }) => {
  for (const persona of ['technician', 'requester']) {
    await signInAs(page, persona);
    const response = await page.goto('/app/contracts/new');
    expect(response?.status()).toBe(404);
  }
  // Finance can read contracts but not add them.
  await signInAs(page, 'finance');
  await page.goto('/app/contracts');
  await expect(page.getByRole('heading', { level: 1, name: 'Contracts & SLAs' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a contract' })).toHaveCount(0);
  expect((await page.goto('/app/contracts/new'))?.status()).toBe(404);
});

test('shows the priority names an organisation has chosen, in contracts and in work orders', async ({ page }) => {
  // It changes a setting for the whole organisation, so it runs once: the desktop and phone runs share one database.
  test.skip(test.info().project.name !== 'desktop', 'Changes organisation-wide settings');
  await signInAs(page, 'admin');
  await page.goto('/app/admin/terminology');
  const box = page.getByLabel('Your name for P1 Emergency');
  try {
    await box.fill('Category A: 2 hour');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Terminology saved.')).toBeVisible();

    await page.goto('/app/contracts');
    await page
      .getByRole('region', { name: 'Contracts' })
      .getByRole('link', { name: 'Total FM: Riverside Academy Trust' })
      .click();
    const levels = page.getByRole('region', { name: 'Service levels' });
    await expect(levels.getByRole('cell', { name: 'Category A: 2 hour' })).toBeVisible();
    await expect(levels.getByRole('cell', { name: 'P2 Urgent' })).toBeVisible();
    await page.getByRole('link', { name: 'Edit service levels' }).click();
    await expect(page.getByLabel('Respond within for Category A: 2 hour', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Terminology' })).toBeVisible();
    await assertAccessible(page);

    await page.goto('/app/work-orders');
    await expect(page.locator('select[name="priority"] option', { hasText: 'Category A: 2 hour' })).toHaveCount(1);
  } finally {
    await page.goto('/app/admin/terminology');
    await page.getByLabel('Your name for P1 Emergency').fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Terminology saved.')).toBeVisible();
  }
  await page.goto('/app/work-orders');
  await expect(page.locator('select[name="priority"] option', { hasText: 'P1 Emergency' })).toHaveCount(1);
});

/** The month before this one, as 2026-10, which has ended and so can be finalised. */
function lastMonth() {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return month.toISOString().slice(0, 7);
}

test('shows the demo scorecard with its trend and credits, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await page
    .getByRole('region', { name: 'Contracts' })
    .getByRole('link', { name: 'Total FM: Riverside Academy Trust' })
    .click();
  await expect(page.getByRole('heading', { name: /Monthly KPI scorecard/ })).toBeVisible();
  const table = page.getByRole('region', { name: 'KPI scorecard' });
  await expect(
    table.getByRole('row', { name: /P2 attendance within 4 hours 95% 93.1% .* Failed £256.50/ }),
  ).toBeVisible();
  await expect(table.getByRole('row', { name: /Statutory PPM completed on time 100% 100% .* Met/ })).toBeVisible();
  await expect(table.getByRole('img', { name: /P2 attendance within 4 hours, last six months/ })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Service credits' }).getByText('Disputed', { exact: true }),
  ).toBeVisible();
  const mechanism = page.getByRole('heading', { name: 'Performance mechanism' });
  await expect(mechanism).toBeVisible();
  await expect(page.getByText('0.45% of the monthly fee')).toBeVisible();
  await assertAccessible(page);
  // An earlier month is a link away.
  await page.getByRole('link', { name: 'Earlier' }).click();
  await expect(page).toHaveURL(/period=\d{4}-\d{2}/);
});

test('adds a KPI, types a figure, finalises the month, then disputes and settles the credit', async ({ page }) => {
  const name = 'Cleaning KPIs ' + randomUUID().slice(0, 8);
  const period = lastMonth();
  await signInAs(page, 'manager');
  // A contract with no places, so it changes no job, set up through the API.
  const made = await page.request.post('/api/contracts', {
    data: {
      name,
      kind: 'client',
      counterparty: 'Bute Housing',
      status: 'active',
      startsOn: '2025-01-01',
      endsOn: '2030-12-31',
      annualValueMinor: 120_000_000,
    },
  });
  expect(made.ok()).toBe(true);
  const contract = await made.json();
  const set = await page.request.put(`/api/contracts/${contract.id}/mechanism`, {
    data: { version: contract.version, creditBps: 100, capBps: 1000, disputeDays: 10 },
  });
  expect(set.ok()).toBe(true);

  await page.goto(`/app/contracts/${contract.id}/kpis`);
  await page.getByLabel('Name', { exact: true }).fill('Calls answered');
  await page.getByLabel('What it measures').selectOption('manual');
  await page.getByLabel(/^Target/).fill('90');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Add KPI' }).click();
  await expect(page.getByRole('region', { name: 'KPIs' }).getByRole('row', { name: /Calls answered/ })).toBeVisible();

  await page.goto(`/app/contracts/${contract.id}?period=${period}`);
  await page.getByLabel("Calls answered, this month's figure").fill('70');
  await page.getByRole('button', { name: 'Save Calls answered' }).click();
  await expect(page.getByText('Failed', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Finalise this month' }).click();
  await expect(page.getByText(/Finalised/)).toBeVisible();
  const credits = page.getByRole('region', { name: 'Service credits' });
  // One percent of a month's fee of £100,000.
  await expect(credits.getByText('£1,000')).toBeVisible();
  await expect(credits.getByText('Proposed', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Dispute Calls answered' }).click();
  await page.getByRole('button', { name: 'Record the dispute' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Say why it is disputed.');
  await page.getByLabel('Why is it disputed?').fill('The phone system was down for two days.');
  await page.getByRole('button', { name: 'Record the dispute' }).click();
  await expect(credits.getByText('Disputed', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Resolve Calls answered' }).click();
  await page.getByLabel('Outcome').selectOption('reduced');
  await page.getByLabel(/Credit that stands/).fill('1500');
  await page.getByLabel('How was it settled?').fill('Agreed half');
  await page.getByRole('button', { name: 'Record the outcome' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Enter an amount below');
  await page.getByLabel(/Credit that stands/).fill('400');
  await page.getByRole('button', { name: 'Record the outcome' }).click();
  await expect(credits.getByText('Reduced', { exact: true })).toBeVisible();
  await expect(credits.getByText('£400')).toBeVisible();
  await expect(credits.getByText('Settled: Agreed half')).toBeVisible();
});

test('changes the performance mechanism and leaves a job out of the measures', async ({ page }) => {
  const name = 'Mechanism ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  const made = await page.request.post('/api/contracts', {
    data: {
      name,
      kind: 'client',
      counterparty: 'Bute Housing',
      status: 'active',
      startsOn: '2025-01-01',
      annualValueMinor: 6_000_000,
    },
  });
  const contract = await made.json();
  await page.goto(`/app/contracts/${contract.id}/mechanism`);
  await page.getByLabel(/Credit for each missed KPI/).fill('0.5');
  await page.getByLabel(/Most credit in a month/).fill('5');
  await page.getByLabel('Dispute window (working days)').fill('7');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Save mechanism' }).click();
  await expect(page.getByText('0.5% of the monthly fee')).toBeVisible();
  await expect(page.getByText('7 working days')).toBeVisible();
  await expect(page.getByText('5% of the monthly fee', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Exclusions' }).click();
  await page.getByLabel('What is left out').selectOption('days');
  await page.getByLabel('First day').fill('2026-10-01');
  await page.getByLabel('Last day').fill('2026-10-03');
  await page.getByRole('button', { name: 'Leave it out' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('Say why it is left out.');
  await page.getByLabel(/Reason, as you would give it/).fill('Storm Babet');
  await page.getByRole('button', { name: 'Leave it out' }).click();
  const list = page.getByRole('list', { name: 'Exclusions' });
  await expect(list.getByRole('listitem').filter({ hasText: 'Storm Babet' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Remove Storm Babet' }).click();
  await expect(page.getByText('Nothing is left out.')).toBeVisible();
});

test('keeps a schedule of rates: adds one, checks and imports a file, and edits a rate', async ({ page }) => {
  const name = 'Rates ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/contracts');
  await page.getByRole('link', { name: 'Schedules of rates' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Schedules of rates' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Schedules of rates' }).getByRole('link', { name: 'Demo planned works rates' }),
  ).toBeVisible();
  await assertAccessible(page);

  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Edition').fill('2026');
  await page.getByRole('button', { name: 'Add schedule' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toBeVisible();

  await page.getByLabel('Code', { exact: true }).fill('T1');
  await page.getByLabel('Description', { exact: true }).fill('Replace a tap washer');
  await page.getByLabel(/^Rate \(/).fill('48.90');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Add rate' }).click();
  const rates = page.getByRole('region', { name: 'Rates' });
  await expect(rates.getByRole('row', { name: /T1 Replace a tap washer each £48.90/ })).toBeVisible();

  // A file with problems is refused, with the line of each.
  await page
    .getByLabel('Or paste the rates')
    .fill('code,description,unit,rate\nA1,Paint a wall,m2,twelve\nA2,Seal a joint,m,4.20');
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(
    page.getByRole('list', { name: 'Problems found' }).getByText(/Line 2: The rate must be an amount/),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await page
    .getByLabel('Or paste the rates')
    .fill('code,description,unit,rate\nA1,Paint a wall,m2,12\nA2,Seal a joint,m,4.20\nT1,Replace a tap washer,each,50');
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('Ready: 2 to add, 1 to change, 0 unchanged.')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Imported: 2 added, 1 changed, 0 unchanged.')).toBeVisible();
  await expect(rates.getByRole('row', { name: /T1 Replace a tap washer each £50 / })).toBeVisible();
  await expect(rates.getByRole('row', { name: /A2 Seal a joint m £4.20/ })).toBeVisible();

  await rates.getByRole('button', { name: 'Edit A1' }).click();
  await page.getByLabel(/^Rate \(/).fill('13.5');
  await page.getByRole('button', { name: 'Save rate' }).click();
  await expect(rates.getByRole('row', { name: /A1 Paint a wall m2 £13.50/ })).toBeVisible();
  await page.getByLabel('Find a rate').fill('seal');
  await page.getByRole('search', { name: 'Find rates' }).getByRole('button', { name: 'Search' }).click();
  await expect(rates.getByRole('row', { name: /A2/ })).toBeVisible();
  await expect(rates.getByRole('row', { name: /A1/ })).toHaveCount(0);
});

test('chooses a schedule for a contract and prices a job from it with the contract’s uplift', async ({ page }) => {
  await signInAs(page, 'manager');
  // The demo contract covers Riverside Academy and prices from the demo schedule with a 2.5% uplift.
  const places = await (await page.request.get('/api/locations?kind=site&q=Riverside%20Academy')).json();
  const site = places.items.find((item: { code: string }) => item.code === 'RVL');
  const raised = await page.request.post('/api/work-orders', {
    data: {
      submissionId: randomUUID(),
      title: 'Dripping tap in the kitchen ' + randomUUID().slice(0, 6),
      description: 'The kitchen tap drips.',
      locationId: site.id,
      impact: 2,
      urgency: 2,
    },
  });
  expect(raised.ok()).toBe(true);
  const job = await raised.json();

  await page.goto(`/app/work-orders/${job.id}`);
  await expect(page.getByRole('link', { name: /Total FM: Riverside Academy Trust/ })).toBeVisible();
  await page.getByLabel('Code or words').fill('tap');
  await page.getByRole('button', { name: 'Find rates' }).click();
  const found = page.getByRole('list', { name: 'Rates found' });
  // £48.90 with 2.5% added is £50.12.
  await expect(found.getByText(/DEMO-101/)).toBeVisible();
  await expect(found.getByText(/£50.12 per each \(contract rate, schedule £48.90\)/)).toBeVisible();
  await found.getByRole('radio').first().check();
  await page.getByLabel('How many (each)').fill('2');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Add DEMO-101' }).click();
  const costs = page.getByRole('region', { name: 'Cost entries' });
  await expect(costs.getByRole('row', { name: /DEMO-101 Replace a tap washer/ })).toContainText('£100.24');
  await expect(costs.getByText(/schedule rate \+2.5%/)).toBeVisible();

  // A contract can be pointed at another schedule or none, and the rate shows on its page.
  const made = await page.request.post('/api/contracts', {
    data: {
      name: 'Rates contract ' + randomUUID().slice(0, 8),
      kind: 'client',
      counterparty: 'X',
      status: 'active',
      startsOn: '2026-01-01',
    },
  });
  const contract = await made.json();
  await page.goto(`/app/contracts/${contract.id}/rates`);
  await page
    .getByRole('combobox', { name: /Schedule of rates/ })
    .selectOption({ label: 'Demo planned works rates (GBP)' });
  await page.getByLabel('Uplift or discount (%)').fill('-3');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Save rates' }).click();
  await expect(page.getByRole('link', { name: 'Demo planned works rates' }).first()).toBeVisible();
  await expect(page.getByText(/, -3%/)).toBeVisible();
});

test('keeps schedules of rates from people who cannot see or change them', async ({ page }) => {
  await signInAs(page, 'finance');
  await page.goto('/app/contracts/rates');
  await expect(page.getByRole('heading', { level: 1, name: 'Schedules of rates' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add schedule' })).toHaveCount(0);
  await page
    .getByRole('region', { name: 'Schedules of rates' })
    .getByRole('link', { name: 'Demo planned works rates' })
    .click();
  await expect(page.getByRole('region', { name: 'Rates' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add rate' })).toHaveCount(0);
  await signInAs(page, 'technician');
  expect((await page.goto('/app/contracts/rates'))?.status()).toBe(404);
});

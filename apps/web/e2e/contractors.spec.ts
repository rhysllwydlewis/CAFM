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

test('lists the demo contractors with their standing, and filters by trade, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors');
  await expect(page.getByRole('heading', { level: 1, name: 'Contractors' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Contractors', exact: true });
  await expect(table.getByRole('link', { name: 'Sparks Electrical Ltd' })).toBeVisible();
  await expect(table.getByRole('row', { name: /Valley Plumbing.*Insurance expired/ })).toBeVisible();
  await expect(
    table.getByRole('row', { name: /Liftcare UK.*Public liability insurance: runs out in 6 days/ }),
  ).toBeVisible();
  await expect(table.getByRole('row', { name: /Northgate Lighting.*Onboarding/ })).toBeVisible();
  await assertAccessible(page);

  await page.getByLabel('Trade').selectOption('Gas');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/trade=Gas/);
  const filtered = page.getByRole('region', { name: 'Contractors', exact: true });
  await expect(filtered.getByRole('link', { name: 'Severn Gas Services' })).toBeVisible();
  await expect(filtered.getByRole('link', { name: 'Sparks Electrical Ltd' })).toHaveCount(0);
});

test('shows a contractor’s documents and what is about to run out', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors?q=Liftcare');
  await page.getByRole('link', { name: 'Liftcare UK' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Liftcare UK/ })).toBeVisible();
  await expect(page.getByText('Public liability insurance runs out in 6 days')).toBeVisible();
  const documents = page.getByRole('list', { name: 'Documents', exact: true });
  await expect(documents.getByRole('listitem').filter({ hasText: 'Public liability insurance' })).toContainText(
    'Expires in 6 days',
  );
  await expect(documents.getByRole('listitem').filter({ hasText: 'LEIA membership' })).toContainText('Current');
  await assertAccessible(page);
});

test('shows why a contractor was suspended', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors?q=Valley');
  await page.getByRole('link', { name: 'Valley Plumbing' }).click();
  await expect(page.getByText(/suspended automatically and can’t be given new jobs/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reinstate' })).toBeVisible();
});

test('adds a contractor, adds its insurance and approves it, then suspends it', async ({ page }) => {
  const name = 'Test Contractor ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/contractors/new');
  await page.getByLabel('Company name').fill(name);
  await page.getByLabel('Trades').fill('Glazing, Windows');
  await page.getByLabel('Contact email').fill('office@glazing.example');
  await page.getByLabel('Hourly rate', { exact: true }).fill('55');
  await page.getByRole('button', { name: 'Add contractor' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByText(/Not ready to approve/)).toBeVisible();

  // Approval is refused until the insurances are on file.
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  const approval = page.getByRole('form', { name: 'Approve' });
  await approval.getByLabel(/Why is it approved/).fill('Checked');
  await approval.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('region', { name: 'Approval' }).getByRole('alert')).toContainText(
    'Needs a current public liability insurance',
  );

  const add = page.getByRole('form', { name: 'Add a document' });
  const future = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
  for (const kind of ['Public liability insurance', 'Employer’s liability insurance']) {
    await add.getByLabel('Kind').selectOption({ label: kind });
    await add.getByLabel('Runs out on').fill(future);
    await add.getByRole('button', { name: 'Add document' }).click();
    await expect(page.getByRole('list', { name: 'Documents', exact: true })).toContainText(kind);
  }
  await expect(page.getByText(/Its documents are in date/)).toBeVisible();

  // The reason typed before is still there.
  await page.getByRole('form', { name: 'Approve' }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { level: 1 }).getByText('Approved')).toBeVisible();

  await page.getByRole('button', { name: 'Suspend', exact: true }).click();
  await page
    .getByRole('form', { name: 'Suspend' })
    .getByLabel(/Why is it suspended/)
    .fill('Complaint');
  await page.getByRole('form', { name: 'Suspend' }).getByRole('button', { name: 'Suspend' }).click();
  await expect(page.getByText('This contractor was suspended by a person')).toBeVisible();
  await assertAccessible(page);
});

test('keeps bank details to the people who may see them', async ({ page }) => {
  // A contractor of its own, so the two browser projects don't share bank details.
  const name = 'Bank Test ' + randomUUID().slice(0, 8);
  await signInAs(page, 'manager');
  await page.goto('/app/contractors/new');
  await page.getByLabel('Company name').fill(name);
  await page.getByRole('button', { name: 'Add contractor' }).click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(name) })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bank details' })).toHaveCount(0);

  await signInAs(page, 'finance');
  await page.goto('/app/contractors?q=' + encodeURIComponent(name));
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name: 'Bank details' })).toBeVisible();
  // Nothing is held yet, so there is a form. Saving, then showing, is a deliberate step.
  const bank = page.getByRole('form', { name: 'Bank details' });
  await bank.getByLabel('Account name').fill(name);
  await bank.getByLabel('Sort code').fill('12-34-56');
  await bank.getByLabel('Account number').fill('87654321');
  await bank.getByRole('button', { name: 'Save bank details' }).click();
  await expect(page.getByText('Bank details are held.')).toBeVisible();
  await expect(page.getByText('87654321')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show bank details' }).click();
  await expect(page.getByText('87654321')).toBeVisible();
  await expect(page.getByText('12-34-56')).toBeVisible();
  // Finance can read contractors, not change who is approved.
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Edit details' })).toHaveCount(0);
});

test('keeps contractors from people who cannot see them', async ({ page }) => {
  await signInAs(page, 'technician');
  await page.goto('/app/contractors');
  await expect(page.getByRole('region', { name: 'Contractors', exact: true })).toHaveCount(0);
  await page.goto('/app/contractors/new');
  await expect(page.getByRole('heading', { name: 'Add a contractor' })).toHaveCount(0);
});

test('lists the requests for quote, opens one and compares its quotes, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors/rfqs');
  await expect(page.getByRole('heading', { level: 1, name: 'Requests for quote' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Requests for quote', exact: true });
  await expect(table.getByRole('row', { name: /RFQ-0001.*Open for quotes/ })).toBeVisible();
  await assertAccessible(page);
  await table.getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Line-by-line comparison' }).first()).toBeVisible();
  await assertAccessible(page);
});

test('a requester cannot open the requests for quote', async ({ page }) => {
  await signInAs(page, 'requester');
  const response = await page.goto('/app/contractors/rfqs/new');
  expect(response?.status()).toBe(404);
});

test('shows each contractor’s scorecard and rank, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors');
  const table = page.getByRole('region', { name: 'Contractors', exact: true });
  await expect(table.getByRole('columnheader', { name: 'Rank' })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Attendance' })).toBeVisible();
  await table.getByRole('link', { name: 'Sparks Electrical Ltd' }).click();
  const card = page.getByRole('region', { name: 'Scorecard, last 12 months' });
  await expect(card.getByText('Overall score')).toBeVisible();
  await expect(card.getByText('First-time fix')).toBeVisible();
  await expect(card.getByText('Requester rating')).toBeVisible();
  await assertAccessible(page);
});

test('a requester cannot see contractor scorecards', async ({ page }) => {
  await signInAs(page, 'requester');
  await page.goto('/app/contractors');
  await expect(page.getByRole('columnheader', { name: 'Rank' })).toHaveCount(0);
});

test('lists requests for documents with the overdue first, and chases one', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractors');
  await page.getByRole('link', { name: 'Requests for documents' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Requests for documents' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Requests for documents', exact: true });
  await expect(
    table.getByRole('row', { name: /Valley Plumbing.*Public liability insurance.*Overdue by \d+ days/ }),
  ).toBeVisible();
  await expect(table.getByRole('row', { name: /Liftcare UK.*CHAS.*Open/ })).toBeVisible();
  await assertAccessible(page);

  await page.getByRole('link', { name: 'Overdue', exact: true }).click();
  await expect(page).toHaveURL(/state=overdue/);
  await expect(page.getByRole('region', { name: 'Requests for documents', exact: true }).getByRole('row')).toHaveCount(
    2,
  );

  // The demo data persists between runs, so the first press may already be refused; the second always is.
  const chase = page.getByRole('button', { name: /Chase Valley Plumbing/ });
  await chase.click();
  await expect(page.getByText(/^(Chased |This request was chased in the last 24 hours)/)).toBeVisible();
  await chase.click();
  await expect(page.getByText('This request was chased in the last 24 hours.')).toBeVisible();
});

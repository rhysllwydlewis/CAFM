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

test('a contractor sees their company’s new jobs and can accept one, accessibly', async ({ page, isMobile }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app');
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('link', { name: 'My jobs' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Jobs from Demo Estates Ltd/ })).toBeVisible();
  await expect(page.getByText('Sparks Electrical Ltd · CTR-')).toBeVisible();
  const jobs = page.getByRole('region', { name: 'Jobs', exact: true });
  await expect(jobs.getByRole('row', { name: /UPS battery alarm/ })).toBeVisible();
  // Another company’s jobs, and jobs that aren't with a contractor, never appear.
  await expect(jobs.getByText('Boiler 2 losing pressure overnight')).toHaveCount(0);
  await assertAccessible(page);

  // Take the last new job, the lowest priority, so the urgent one stays for the next run or width.
  const last = jobs.getByRole('row').last();
  const title = (await last.locator('.medium').innerText()).trim();
  await last.getByRole('button', { name: 'Accept' }).click();
  await expect(jobs.getByText(title)).toHaveCount(0);
  await page.getByRole('button', { name: /^Accepted/ }).click();
  await expect(page.getByRole('region', { name: 'Jobs', exact: true }).getByText(title)).toBeVisible();

  // An accepted job can be paused, with a reason. Sending it stops the job's clock, so this stops at the form.
  const accepted = page
    .getByRole('region', { name: 'Jobs', exact: true })
    .getByRole('row', { name: new RegExp(title) });
  await accepted.getByRole('button', { name: 'Pause', exact: true }).click();
  const reasons = page.getByRole('combobox', { name: /Why is .* waiting\?/ });
  await expect(reasons).toBeVisible();
  await expect(reasons.getByRole('option', { name: 'Awaiting parts' })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Pause job' })).toBeEnabled();
  await assertAccessible(page);
});

test('declining asks for a reason first', async ({ page }) => {
  // Sending the decline tells the people who assign work, which would leave notices in the demo for other tests,
  // so this stops at the form. The API tests cover the decline itself.
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal');
  const jobs = page.getByRole('region', { name: 'Jobs', exact: true });
  await jobs.getByRole('row').nth(1).getByRole('button', { name: 'Decline' }).click();
  const send = page.getByRole('button', { name: 'Decline job' });
  await expect(send).toBeDisabled();
  await page.getByLabel(/Why can’t you take/).fill('No electrician free this week');
  await expect(send).toBeEnabled();
  await assertAccessible(page);
});

test('a contractor sends a certificate, and staff must accept it before it counts', async ({ page }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal');
  const form = page.getByRole('form', { name: 'Send a certificate' });
  await form.getByLabel('Kind').selectOption({ label: 'NAPIT registration' });
  await form.getByLabel('Reference or number').fill('E2E-NAPIT-1');
  await form.getByLabel('Runs out on').fill('2031-06-30');
  await assertAccessible(page);
  await form.getByLabel(/Scan or photo/).setInputFiles({
    name: 'napit.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'),
  });
  await form.getByRole('button', { name: 'Send certificate' }).click();
  await expect(page.getByText(/will check it before it counts/)).toBeVisible();
  const waiting = page.getByRole('list', { name: 'Certificates waiting to be checked' });
  await expect(waiting.getByText(/NAPIT registration/).first()).toBeVisible();

  await signInAs(page, 'manager');
  await page.goto('/app/contractors');
  await page
    .getByRole('link', { name: /Sparks Electrical/ })
    .first()
    .click();
  // Each width sends its own, so the one to open is whichever is still waiting.
  const pending = page.getByRole('listitem').filter({ hasText: 'Sent by the contractor, to check' }).first();
  await expect(pending).toBeVisible();
  await pending.getByRole('link').click();
  await expect(page.getByText(/doesn’t count towards what they must hold/)).toBeVisible();
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Accept document' }).click();
  await expect(page.getByText(/doesn’t count towards what they must hold/)).toHaveCount(0);
});

test('staff who aren’t contractors are told the portal isn’t for them', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractor-portal');
  await expect(page.getByText('Your account isn’t linked to a contractor company yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'My jobs' })).toHaveCount(0);
});

test('a contractor sees the requests for quotes their company was asked about and replaces a quote, accessibly', async ({
  page,
  isMobile,
}) => {
  await signInAs(page, 'contractor');
  await page.goto('/app');
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('link', { name: 'Quotes' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: /Requests for quotes from Demo Estates Ltd/ }),
  ).toBeVisible();
  const requests = page.getByRole('region', { name: 'Requests', exact: true });
  const row = requests.getByRole('row', { name: /Replace corridor lighting with LED/ });
  await expect(row.getByText('Quote sent')).toBeVisible();
  await assertAccessible(page);

  await row.getByRole('link', { name: 'Replace corridor lighting with LED' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Change your quote' })).toBeVisible();
  const first = page.getByRole('group', { name: 'Line 1' });
  await first.getByLabel('Price each').fill('70.00');
  await expect(page.getByText(/Total:/)).toContainText('£');
  await assertAccessible(page);
  await page.getByRole('button', { name: 'Replace my quote' }).click();
  await expect(page.getByRole('region', { name: 'Your quote' }).getByText(/£\d/).first()).toBeVisible();

  // A price that isn't money is refused before anything is sent.
  await page.getByRole('group', { name: 'Line 1' }).getByLabel('Price each').fill('lots');
  await page.getByRole('button', { name: 'Replace my quote' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'price' })).toBeVisible();
});

test('a requester can’t open the contractor quotes page', async ({ page }) => {
  await signInAs(page, 'requester');
  const response = await page.goto('/app/contractor-portal/quotes');
  expect(response?.status()).toBe(404);
});

test('a contractor reads and confirms a method statement, and staff see who did', async ({ page, isMobile }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app');
  if (isMobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('link', { name: 'Method statements' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Method statements' })).toBeVisible();
  const card = page.getByRole('region', { name: /RAMS-0001/ });
  await expect(card.getByRole('heading', { name: /Changing lamps at height/ })).toBeVisible();
  await expect(card.getByRole('table', { name: /Hazards/ })).toBeVisible();
  // Another company's, draft and unapproved method statements never appear.
  await expect(page.getByRole('region', { name: /RAMS-0002|RAMS-0003/ })).toHaveCount(0);
  await assertAccessible(page);
  // Confirming twice is harmless, so a repeated run on the same data still passes.
  const confirm = card.getByRole('button', { name: 'I have read RAMS-0001' });
  if (await confirm.count()) await confirm.click();
  await expect(card.getByText('You confirmed on')).toBeVisible();
  await assertAccessible(page);

  await signInAs(page, 'compliance');
  await page.goto('/app/safety?view=rams');
  await page
    .getByRole('link', { name: /RAMS-0001/ })
    .first()
    .click();
  const read = page.getByRole('region', { name: 'Read by the contractor' });
  await expect(read.getByText(/Cara Lloyd/)).toBeVisible();
});

test('people who aren’t contractors can’t open the method statements page', async ({ page }) => {
  await signInAs(page, 'requester');
  const response = await page.goto('/app/contractor-portal/rams');
  expect(response?.status()).toBe(404);
});

test('a contractor sees their own performance, accessibly', async ({ page }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal');
  const card = page.getByRole('region', { name: 'Your performance, last 12 months' });
  await expect(card.getByText('Overall score')).toBeVisible();
  await expect(card.getByText('Attendance')).toBeVisible();
  await assertAccessible(page);
});

test('a contractor adds a photo to an accepted job, accessibly', async ({ page }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal');
  await page.getByRole('button', { name: /^Accepted/ }).click();
  const jobs = page.getByRole('region', { name: 'Jobs', exact: true });
  const row = jobs
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Photos', exact: true }) })
    .first();
  await row.getByRole('button', { name: 'Photos', exact: true }).click();
  const form = row.getByRole('form', { name: /Add a photo to/ });
  await expect(form.getByLabel('When was it taken?')).toBeVisible();
  await assertAccessible(page);
  await form.getByRole('button', { name: 'Send photo' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choose a photo.');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
  await form
    .getByLabel('Photo', { exact: true })
    .setInputFiles({ name: 'pump.png', mimeType: 'image/png', buffer: png });
  await form.getByLabel('Caption (optional)').fill('Pump before the repair');
  await form.getByRole('button', { name: 'Send photo' }).click();
  await expect(row.getByRole('list', { name: /Photos of/ }).getByText(/Pump before the repair/)).toBeVisible();
  await assertAccessible(page);
});

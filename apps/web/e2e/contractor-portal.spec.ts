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

/** Raises a job as the manager and sends it to Sparks Electrical, so each run has a job of its own to answer. */
async function sendJobToSparks(page: Page, title: string) {
  await signInAs(page, 'manager');
  const directory = await (await page.request.get('/api/contractors?q=Sparks')).json();
  const sparks = directory.items.find((item: { name: string }) => item.name === 'Sparks Electrical Ltd');
  const locations = await (await page.request.get('/api/locations?q=Cardiff')).json();
  const site = (locations.items ?? locations).find((item: { kind: string }) => item.kind === 'site');
  const made = await page.request.post('/api/work-orders', {
    data: {
      submissionId: crypto.randomUUID(),
      title,
      description: 'Added by the contractor portal test.',
      locationId: site.id,
      impact: 2,
      urgency: 2,
    },
  });
  expect(made.ok()).toBe(true);
  const job = await made.json();
  const sent = await page.request.post(`/api/work-orders/${job.id}/contractor`, {
    data: { version: job.version, contractorId: sparks.id },
  });
  expect(sent.ok()).toBe(true);
}

test('a contractor sees their company’s new jobs and can accept one, accessibly', async ({ page, isMobile }) => {
  const title = 'Replace emergency light ' + Date.now();
  await sendJobToSparks(page, title);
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

  await jobs
    .getByRole('row', { name: new RegExp(title) })
    .getByRole('button', { name: 'Accept' })
    .click();
  await expect(jobs.getByText(title)).toHaveCount(0);
  await page.getByRole('button', { name: /^Accepted/ }).click();
  await expect(page.getByRole('region', { name: 'Jobs', exact: true }).getByText(title)).toBeVisible();
});

test('declining asks for a reason first', async ({ page }) => {
  // Sending the decline tells the people who assign work, which would leave notices in the demo for other tests,
  // so this stops at the form. The API tests cover the decline itself.
  const title = 'Install RCD protection ' + Date.now();
  await sendJobToSparks(page, title);
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal');
  const jobs = page.getByRole('region', { name: 'Jobs', exact: true });
  await jobs
    .getByRole('row', { name: new RegExp(title) })
    .getByRole('button', { name: 'Decline' })
    .click();
  const send = page.getByRole('button', { name: 'Decline job' });
  await expect(send).toBeDisabled();
  await page.getByLabel(/Why can’t you take/).fill('No electrician free this week');
  await expect(send).toBeEnabled();
  await assertAccessible(page);
});

test('staff who aren’t contractors are told the portal isn’t for them', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/contractor-portal');
  await expect(page.getByText('Your account isn’t linked to a contractor company yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'My jobs' })).toHaveCount(0);
});

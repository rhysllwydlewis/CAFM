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

const pdf = (text: string) => ({
  name: 'e2e-document.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n% ${text}\n%%EOF\n`),
});

test('lists the library with folders and filters, accessibly', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/documents');
  await expect(page.getByRole('heading', { level: 1, name: 'Documents' })).toBeVisible();
  const table = page.getByRole('region', { name: 'Documents' });
  await expect(table.getByRole('link', { name: 'Boiler plant O&M manual' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Health and safety policy' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Folders' })).toBeVisible();
  await assertAccessible(page);

  await page.getByLabel('Search').fill('boiler');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page).toHaveURL(/q=boiler/);
  await expect(
    page.getByRole('region', { name: 'Documents' }).getByRole('link', { name: 'Health and safety policy' }),
  ).toHaveCount(0);
});

test('uploads a document, adds a version and checks it out and in', async ({ page }) => {
  await signInAs(page, 'manager');
  const title = 'E2E certificate ' + randomUUID().slice(0, 8);
  await page.goto('/app/documents/new');
  await assertAccessible(page);
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('File').setInputFiles(pdf('first'));
  await page.getByRole('button', { name: 'Upload document' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const versions = page.getByRole('region', { name: 'Versions' });
  await expect(versions.getByText('v1')).toBeVisible();

  await page.getByLabel('New version').setInputFiles(pdf('second'));
  await page.getByRole('button', { name: 'Upload new version' }).click();
  await expect(versions.getByText('v2')).toBeVisible();
  const preview = versions.getByRole('link', { name: /^Preview .*\(opens in a new tab\)$/ }).first();
  await expect(preview).toHaveAttribute('href', /\/api\/documents\/.+\/versions\/.+\/preview$/);
  await expect(preview).toHaveAttribute('target', '_blank');

  await page.getByRole('button', { name: 'Check out' }).click();
  await expect(page.getByText('You have checked this out.')).toBeVisible();
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByText('You have checked this out.')).toHaveCount(0);
  await assertAccessible(page);

  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived')).toBeVisible();
});

test('refuses a document without what its type needs', async ({ page }) => {
  await signInAs(page, 'manager');
  await page.goto('/app/documents/new');
  await page.getByLabel('Title').fill('Gas check with no date');
  await page.getByLabel('Type').selectOption({ label: 'Gas safety certificate' });
  await page.getByLabel('File').setInputFiles(pdf('gas'));
  await page.getByRole('button', { name: 'Upload document' }).click();
  await expect(page.locator('p[role="alert"]')).toContainText('expiry date is needed');
});

test('keeps the library from people without permission', async ({ page }) => {
  await signInAs(page, 'requester');
  const response = await page.goto('/app/documents/new');
  expect(response?.status()).toBe(404);
});

test('shares a document with an expiring link, opens it without signing in and withdraws it', async ({
  page,
  browser,
}) => {
  await signInAs(page, 'manager');
  const title = 'E2E shared ' + randomUUID().slice(0, 8);
  await page.goto('/app/documents/new');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('File').setInputFiles(pdf('shared'));
  await page.getByRole('button', { name: 'Upload document' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

  const shares = page.getByRole('region', { name: 'Shared outside the organisation' });
  await expect(shares.getByText('Not shared with anyone.')).toBeVisible();
  await shares.getByLabel('Who is it for?').fill('Insurer');
  await shares.getByLabel('Works for (days)').fill('3');
  await shares.getByRole('button', { name: 'Make link' }).click();
  const link = await shares.getByLabel('The new link').inputValue();
  expect(link).toMatch(/\/shared\/[A-Za-z0-9_-]{40,}$/);
  await expect(shares.getByRole('list', { name: 'Links' }).getByText('Insurer')).toBeVisible();
  await assertAccessible(page);

  // Someone with no account opens the link.
  const outside = await browser.newContext();
  const stranger = await outside.newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(stranger.getByRole('link', { name: 'Download' })).toHaveAttribute('href', /\/file$/);
  await assertAccessible(stranger);

  await shares.getByRole('button', { name: 'Withdraw' }).click();
  await expect(shares.getByText(/Withdrawn/)).toBeVisible();
  await stranger.reload();
  await expect(stranger.getByRole('heading', { level: 1, name: 'This link has expired' })).toBeVisible();
  await outside.close();
});

test('does not offer sharing to someone who cannot share', async ({ page }) => {
  await signInAs(page, 'helpdesk');
  await page.goto('/app/documents');
  await page.getByRole('link', { name: 'Boiler plant O&M manual' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Boiler plant O&M manual' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Shared outside the organisation' })).toHaveCount(0);
});

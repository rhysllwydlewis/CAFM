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

// Cardiff HQ's fence in the demo data (seed-site-visits.ts).
const CARDIFF = { latitude: 51.4748, longitude: -3.1763 };

test('the site sign-in page is accessible', async ({ page }) => {
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal/site-sign-in');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Site sign-in', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sites you can sign in to' })).toBeVisible();
  await assertAccessible(page);
});

test('a contractor is refused far from the site, signs in and out near it, and staff see them while there', async ({
  page,
  context,
  isMobile,
}) => {
  // One demo contractor can be signed in to one site at a time, and the two projects run side by side, so only
  // the desktop project changes anything. The phone project checks the page above and the staff page below.
  if (isMobile) {
    await signInAs(page, 'manager');
    await page.goto('/app/contractors/on-site');
    await expect(page.getByRole('heading', { name: 'On site now', level: 1 })).toBeVisible();
    await assertAccessible(page);
    return;
  }
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 51.6, longitude: -3.1 });
  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal/site-sign-in');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Sign in to Cardiff HQ' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'metres from Cardiff HQ' })).toBeVisible();

  await context.setGeolocation(CARDIFF);
  await page.getByRole('button', { name: 'Sign in to Cardiff HQ' }).click();
  await expect(page.getByRole('status')).toContainText('You are signed in at Cardiff HQ');

  await signInAs(page, 'manager');
  await page.goto('/app/contractors/on-site');
  await expect(page.getByRole('heading', { name: 'On site now', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Signed in now' })).toContainText('Cardiff HQ');
  await assertAccessible(page);

  await signInAs(page, 'contractor');
  await page.goto('/app/contractor-portal/site-sign-in');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Sign out of Cardiff HQ' }).click();
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sign in to Cardiff HQ' })).toBeVisible();
});

test('a requester can’t open the site sign-in page', async ({ page }) => {
  await signInAs(page, 'requester');
  const response = await page.goto('/app/contractor-portal/site-sign-in');
  expect(response?.status()).toBe(404);
});

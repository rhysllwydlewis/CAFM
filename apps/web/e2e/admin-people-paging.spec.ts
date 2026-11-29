import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createTenant, PrismaClient } from '@fmstead/db';

// Issue #133: the Users screen and its pickers load a page of people at a time and search the server, so an
// organisation with thousands of people does not send them all at once.

test('the users screen pages, searches and finds people past the first page', async ({ page }) => {
  test.setTimeout(90_000);
  const suffix = randomUUID().slice(0, 8);
  const email = 'paging-' + suffix + '@test.example';
  const password = 'Pw-' + randomUUID();
  const db = new PrismaClient({
    datasourceUrl: process.env.DATABASE_URL ?? 'postgresql://cafm:cafm@localhost:5432/cafm_dev',
  });
  const tenant = await createTenant(db, {
    name: 'Paging test estate',
    slug: 'paging-' + suffix,
    plan: 'professional',
    adminEmail: email,
    appUrl: 'http://localhost:3000',
  });
  const where = { tenantId: tenant.tenantId };
  const crew = Array.from({ length: 60 }, (_, i) => ({
    id: randomUUID(),
    email: `crew-${suffix}-${i}@test.example`,
    name: `Zed Crew ${String(i).padStart(2, '0')}`,
  }));
  try {
    const token = tenant.inviteUrl.split('/').at(-1);
    expect(
      (
        await page.request.post('/api/auth/invites/' + token + '/accept', {
          data: { name: 'Aaron Admin', password, acceptTerms: true },
        })
      ).ok(),
    ).toBe(true);
    await db.account.createMany({
      data: crew.map((c) => ({ id: c.id, email: c.email, name: c.name, passwordHash: 'not-a-real-hash' })),
    });
    await db.membership.createMany({
      data: crew.map((c) => ({ ...where, accountId: c.id, role: 'technician', licence: 'mobile' })),
    });

    await page.goto('/app/admin/users');
    // 61 people, 50 on the first page, and a way to the rest.
    await expect(page.getByRole('heading', { name: 'People (50 of 61)' })).toBeVisible();
    const table = page.getByRole('table', { name: /^People/ });
    await expect(table.getByRole('row')).toHaveCount(51);
    await expect(table.getByText('Zed Crew 59', { exact: true })).toHaveCount(0);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);

    await page.getByRole('button', { name: 'Show more people' }).click();
    await expect(page.getByRole('heading', { name: 'People (61)' })).toBeVisible();
    await expect(table.getByRole('row')).toHaveCount(62);
    await expect(table.getByText('Zed Crew 59', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show more people' })).toHaveCount(0);

    // A search asks the server, so it finds someone who was not on the first page.
    await page.getByLabel('Search people').fill('Crew 59');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/q=Crew\+59/);
    await expect(page.getByRole('heading', { name: 'People (1)' })).toBeVisible();
    await expect(table.getByText('Zed Crew 59', { exact: true })).toBeVisible();

    // The pickers search too: someone past the first 25 can still be chosen.
    await page.goto('/app/admin/users');
    const viewAs = page.getByRole('region', { name: 'View as user' });
    await expect(viewAs.getByRole('option', { name: /Zed Crew 59/ })).toHaveCount(0);
    await viewAs.getByLabel('Narrow the choices by name or email').fill('Crew 59');
    await expect(viewAs.getByRole('option', { name: /Zed Crew 59/ })).toHaveCount(1);
    await viewAs.getByLabel('Person').selectOption({ label: 'Zed Crew 59 (Technician)' });
    await expect(viewAs.getByRole('option', { name: /Zed Crew 59/ })).toHaveJSProperty('selected', true);
    // Searching for someone else afterwards does not change who is chosen.
    await viewAs.getByLabel('Narrow the choices by name or email').fill('Crew 01');
    await expect(viewAs.getByRole('option', { name: /Zed Crew 01/ })).toHaveCount(1);
    await expect(viewAs.getByRole('option', { name: /Zed Crew 59/ })).toHaveJSProperty('selected', true);
    await viewAs.getByLabel('Narrow the choices by name or email').fill('');
    await expect(viewAs.getByRole('option', { name: /Zed Crew 59/ })).toHaveJSProperty('selected', true);
  } finally {
    const account = await db.account.findUnique({ where: { email } });
    await db.$transaction(async (tx) => {
      await tx.session.deleteMany({ where });
      await tx.auditEvent.deleteMany({ where });
      await tx.invite.deleteMany({ where });
      await tx.outboxMessage.deleteMany({ where });
      await tx.membership.deleteMany({ where });
      await tx.role.deleteMany({ where });
      await tx.authEvent.deleteMany({
        where: { accountId: { in: [...crew.map((c) => c.id), ...(account ? [account.id] : [])] } },
      });
      await tx.account.deleteMany({ where: { id: { in: crew.map((c) => c.id) } } });
      if (account) await tx.account.delete({ where: { id: account.id } });
      await tx.tenant.delete({ where: { id: where.tenantId } });
    });
    await db.$disconnect();
  }
});

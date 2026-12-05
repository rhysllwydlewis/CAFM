import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { scanDocuments } from '../src/jobs/document-alerts';

const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const today = () => localDate(new Date(), 'Europe/London');
const date = (value: string) => new Date(`${value}T00:00:00Z`);

async function organisation(plan = 'professional') {
  const tenant = await owner.tenant.create({ data: { slug: `doc-${randomUUID()}`, name: 'Documents Ltd', plan } });
  const where = { tenantId: tenant.id };
  await owner.role.create({
    data: {
      ...where,
      key: 'fm_manager',
      name: 'Manager',
      permissions: ['documents.read', 'documents.manage'],
      scope: 'all',
    },
  });
  await owner.role.create({
    data: { ...where, key: 'helpdesk', name: 'Helpdesk', permissions: ['documents.read'], scope: 'all' },
  });
  const accounts = await Promise.all(
    ['first', 'reader', 'restricted'].map((name) =>
      owner.account.create({ data: { name, email: randomUUID() + '@test.example', passwordHash: 'fixture' } }),
    ),
  );
  await Promise.all(
    accounts.map((account, index) =>
      owner.membership.create({
        data: {
          ...where,
          accountId: account.id,
          role: index === 1 ? 'helpdesk' : 'fm_manager',
          licence: 'full',
          // The third manager is limited to some sites, so can't open the library and isn't told about it.
          locationScoped: index === 2,
        },
      }),
    ),
  );
  const document = (data: object) =>
    owner.document.create({ data: { ...where, title: 'Gas safety certificate', ...data } as never });
  const notices = () => owner.notification.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const cleanup = async () => {
    await owner.outboxMessage.deleteMany({ where });
    await owner.notification.deleteMany({ where });
    await owner.document.deleteMany({ where });
    await owner.membership.deleteMany({ where });
    await owner.role.deleteMany({ where });
    await owner.tenant.delete({ where: { id: tenant.id } });
    await owner.account.deleteMany({ where: { id: { in: accounts.map(({ id }) => id) } } });
  };
  return { tenant, document, notices, cleanup };
}

it('tells document managers as a document runs out or falls due for review, once per stage', async () => {
  const o = await organisation();
  try {
    await o.document({ expiresOn: date(addDays(today(), 25)), reviewOn: date(addDays(today(), 400)) });
    await o.document({ title: 'Far off', expiresOn: date(addDays(today(), 200)) });
    await o.document({ title: 'Archived', status: 'archived', expiresOn: date(addDays(today(), 3)) });
    expect(await scanDocuments(db, o.tenant.id)).toEqual({ scanned: true });
    const first = await o.notices();
    // One document and one manager; the reader without documents.manage and the manager limited to some sites hear nothing.
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ title: 'Document running out' });
    expect(first[0]!.body).toContain('Gas safety certificate runs out in 25 days');
    await scanDocuments(db, o.tenant.id);
    expect(await o.notices()).toHaveLength(1);
    // Nearer, a new stage.
    await scanDocuments(db, o.tenant.id, new Date(Date.now() + 12 * 86_400_000));
    expect(await o.notices()).toHaveLength(2);
  } finally {
    await o.cleanup();
  }
});

it('reports a review that is overdue and does nothing for a suspended organisation', async () => {
  const o = await organisation();
  try {
    await o.document({ title: 'Policy', reviewOn: date(addDays(today(), -2)) });
    await scanDocuments(db, o.tenant.id);
    const [notice] = await o.notices();
    expect(notice).toMatchObject({ title: 'Document review overdue' });
    expect(notice!.body).toContain('Policy was due for review on');
  } finally {
    await o.cleanup();
  }
  const none = await organisation('starter');
  try {
    await none.document({ expiresOn: date(addDays(today(), 3)) });
    await owner.tenant.update({ where: { id: none.tenant.id }, data: { status: 'suspended' } });
    expect(await scanDocuments(db, none.tenant.id)).toEqual({ scanned: false });
    expect(await none.notices()).toHaveLength(0);
  } finally {
    await none.cleanup();
  }
});

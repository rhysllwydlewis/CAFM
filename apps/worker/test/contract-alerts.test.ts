import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient } from '@fmstead/db';
import { addDays, localDate } from '@fmstead/shared';
import { scanContracts } from '../src/jobs/contract-alerts';

const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const date = (value: string) => new Date(value + 'T00:00:00Z');
const today = () => localDate(new Date(), 'Europe/London');
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);

/** An organisation with two people who manage contracts, one limited to some sites, and one who cannot see them. */
async function organisation(plan = 'professional') {
  const tenant = await owner.tenant.create({ data: { slug: `con-${randomUUID()}`, name: 'Contracts Ltd', plan } });
  const where = { tenantId: tenant.id };
  await owner.role.create({
    data: {
      ...where,
      key: 'fm_manager',
      name: 'Manager',
      permissions: ['contracts.read', 'contracts.manage'],
      scope: 'all',
    },
  });
  await owner.role.create({
    data: { ...where, key: 'technician', name: 'Tech', permissions: ['work_orders.read'], scope: 'own' },
  });
  const accounts = await Promise.all(
    ['first', 'second', 'limited', 'tech'].map((name) =>
      owner.account.create({ data: { name, email: randomUUID() + '@test.example', passwordHash: 'fixture' } }),
    ),
  );
  const [first, second, limited, tech] = await Promise.all(
    accounts.map((account, index) =>
      owner.membership.create({
        data: {
          ...where,
          accountId: account.id,
          role: index === 3 ? 'technician' : 'fm_manager',
          licence: 'full',
          locationScoped: index === 2,
        },
      }),
    ),
  );
  const contract = (data: object = {}) =>
    owner.contract.create({
      data: {
        ...where,
        number: 'CON-' + randomUUID().slice(0, 8),
        name: 'Total FM',
        kind: 'client',
        counterparty: 'Riverside Academy Trust',
        status: 'active',
        startsOn: date(addDays(today(), -300)),
        noticeDays: 30,
        ...data,
      } as never,
    });
  const notices = () => owner.notification.findMany({ where, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const cleanup = async () => {
    await owner.outboxMessage.deleteMany({ where });
    await owner.notification.deleteMany({ where });
    await owner.contract.deleteMany({ where });
    await owner.membership.deleteMany({ where });
    await owner.role.deleteMany({ where });
    await owner.tenant.delete({ where: { id: tenant.id } });
    await owner.account.deleteMany({ where: { id: { in: accounts.map(({ id }) => id) } } });
  };
  return { tenant, where, first: first!, second: second!, limited: limited!, tech: tech!, contract, notices, cleanup };
}

it('tells the people who manage contracts about a date once per stage, and catches up later', async () => {
  const o = await organisation();
  try {
    // Ends in 80 days with 30 days' notice, so notice falls in 50 days.
    await o.contract({ endsOn: date(addDays(today(), 80)) });
    expect(await scanContracts(db, o.tenant.id)).toEqual({ alerted: true });
    const first = await o.notices();
    // Two dates, two people who can see every site. Not the person limited to some sites, or the technician.
    expect(first).toHaveLength(4);
    expect(new Set(first.map(({ recipientId }) => recipientId))).toEqual(new Set([o.first.id, o.second.id]));
    expect(first.map(({ body }) => body)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Last day to give notice to end or renew: in 50 days'),
        expect.stringContaining('Contract ends: in 80 days'),
      ]),
    );
    expect(first[0]!.title).toBe('Contract date coming up');
    expect(await owner.outboxMessage.count({ where: { ...o.where, topic: 'notification.deliver' } })).toBe(4);

    // Running again the same day, or the next, sends nothing new.
    await scanContracts(db, o.tenant.id);
    await scanContracts(db, o.tenant.id, inDays(1));
    expect(await o.notices()).toHaveLength(4);

    // Forty days on, both dates have come inside a nearer stage.
    await scanContracts(db, o.tenant.id, inDays(40));
    expect(await o.notices()).toHaveLength(8);
    // Once a date has gone by, it is announced one last time, to each person, and not again.
    await scanContracts(db, o.tenant.id, inDays(52));
    await scanContracts(db, o.tenant.id, inDays(53));
    const later = await o.notices();
    expect(later.filter(({ title }) => title === 'Contract date passed')).toHaveLength(2);
    expect(later.some(({ body }) => body.includes('2 days ago'))).toBe(true);
  } finally {
    await o.cleanup();
  }
});

it('tells only the person who looks after the contract, when one is named', async () => {
  const o = await organisation();
  try {
    await o.contract({ endsOn: date(addDays(today(), 10)), ownerId: o.second.id });
    await scanContracts(db, o.tenant.id);
    const sent = await o.notices();
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent.map(({ recipientId }) => recipientId))).toEqual(new Set([o.second.id]));
  } finally {
    await o.cleanup();
  }
});

it('tells the people who manage contracts when the person named can no longer see them', async () => {
  const o = await organisation();
  try {
    // The person named is limited to some sites, so contracts are not for them.
    await o.contract({ endsOn: date(addDays(today(), 10)), ownerId: o.limited.id });
    await scanContracts(db, o.tenant.id);
    const sent = await o.notices();
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent.map(({ recipientId }) => recipientId))).toEqual(new Set([o.first.id, o.second.id]));
  } finally {
    await o.cleanup();
  }
});

it('warns of a date added by hand, and stays quiet for finished, draft and ended contracts', async () => {
  const o = await organisation();
  try {
    const running = await o.contract({ endsOn: date(addDays(today(), 400)) });
    await owner.contractDate.create({
      data: { ...o.where, contractId: running.id, label: 'Price review', on: date(addDays(today(), 12)) },
    });
    await owner.contractDate.create({
      data: { ...o.where, contractId: running.id, label: 'Insurance', on: date(addDays(today(), 5)), done: true },
    });
    await o.contract({ status: 'draft', endsOn: date(addDays(today(), 10)) });
    await o.contract({ status: 'terminated', endsOn: date(addDays(today(), 10)) });
    await o.contract({ startsOn: date(addDays(today(), -400)), endsOn: date(addDays(today(), -20)) });
    await scanContracts(db, o.tenant.id);
    const sent = await o.notices();
    expect(sent).toHaveLength(2);
    expect(sent.every(({ body }) => body.includes('Price review: in 12 days'))).toBe(true);
  } finally {
    await o.cleanup();
  }
});

it('announces the end of a term once, just after it has passed', async () => {
  const o = await organisation();
  try {
    await o.contract({ startsOn: date(addDays(today(), -400)), endsOn: date(addDays(today(), -2)), autoRenews: true });
    await scanContracts(db, o.tenant.id);
    await scanContracts(db, o.tenant.id, inDays(1));
    const sent = await o.notices();
    // One notice each for the two people who manage contracts, and none repeated.
    expect(sent).toHaveLength(2);
    expect(sent.every(({ title }) => title === 'Contract date passed')).toBe(true);
    expect(sent.some(({ body }) => body.includes('Renews: 2 days ago'))).toBe(true);
  } finally {
    await o.cleanup();
  }
});

it('does nothing for a plan without contracts', async () => {
  const o = await organisation('starter');
  try {
    await o.contract({ endsOn: date(addDays(today(), 10)) });
    expect(await scanContracts(db, o.tenant.id)).toEqual({ alerted: false });
    expect(await o.notices()).toEqual([]);
  } finally {
    await o.cleanup();
  }
});

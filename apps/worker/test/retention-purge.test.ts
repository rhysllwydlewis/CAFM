import { randomUUID } from 'node:crypto';
import { afterAll, expect, it } from 'vitest';
import { PrismaClient } from '@fmstead/db';
import { purgeRetention } from '../src/jobs/retention-purge';

const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

const now = new Date('2026-12-06T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

async function organisation() {
  const tenant = await owner.tenant.create({
    data: { slug: `ret-${randomUUID()}`, name: 'Retention Ltd', plan: 'professional' },
  });
  const where = { tenantId: tenant.id };
  const site = await owner.location.create({ data: { ...where, name: 'Main site', code: 'M', kind: 'site' } });
  const type = await owner.requestType.create({
    data: { ...where, name: 'Leak', category: 'Plumbing', problemCode: 'LEAK' },
  });
  let count = 0;
  const job = (data: Record<string, unknown>) =>
    owner.workOrder.create({
      data: {
        ...where,
        number: 'WO-' + ++count,
        title: 'Job ' + count,
        description: 'Test',
        locationId: site.id,
        impact: 2,
        urgency: 2,
        priority: 3,
        submissionKey: randomUUID(),
        submissionHash: 'test',
        ...data,
      } as never,
    });
  const request = (data: Record<string, unknown>) =>
    owner.serviceRequest.create({
      data: {
        ...where,
        number: 'REQ-' + ++count,
        title: 'Request ' + count,
        description: 'Test',
        locationId: site.id,
        typeId: type.id,
        channel: 'portal',
        impact: 2,
        urgency: 2,
        priority: 3,
        submissionKey: randomUUID(),
        submissionHash: 'test',
        ...data,
      } as never,
    });
  const cleanup = async () => {
    await owner.workOrder.deleteMany({ where });
    await owner.serviceRequest.deleteMany({ where });
    await owner.notification.deleteMany({ where });
    await owner.legalHold.deleteMany({ where });
    await owner.retentionPolicy.deleteMany({ where });
    await owner.requestType.deleteMany({ where });
    await owner.location.deleteMany({ where });
    await owner.auditEvent.deleteMany({ where }).catch(() => undefined);
    await owner.tenant.delete({ where: { id: tenant.id } }).catch(() => undefined);
  };
  return { tenant, where, site, job, request, cleanup };
}

it('deletes closed records past their period, skips held and recent ones, and audits each purge', async () => {
  const org = await organisation();
  const other = await organisation();
  try {
    // Work orders keep for 365 days by the minimum once a period is set; standard is "keep", so set one.
    await owner.retentionPolicy.create({ data: { ...org.where, dataType: 'closed_work_orders', retentionDays: 400 } });
    await owner.retentionPolicy.create({ data: { ...org.where, dataType: 'closed_requests', retentionDays: 400 } });
    const old = await org.job({ status: 'closed', updatedAt: daysAgo(500) });
    const cancelled = await org.job({ status: 'cancelled', updatedAt: daysAgo(500) });
    const held = await org.job({ status: 'closed', updatedAt: daysAgo(500) });
    const recent = await org.job({ status: 'closed', updatedAt: daysAgo(100) });
    const open = await org.job({ status: 'on_site', updatedAt: daysAgo(500) });
    await owner.legalHold.create({
      data: { ...org.where, entityType: 'work_order', entityId: held.id, reason: 'Insurance claim' },
    });
    const oldRequest = await org.request({ status: 'closed', updatedAt: daysAgo(500) });
    // A closed request whose job is kept stays, because the job still links to it.
    const linked = await org.request({ status: 'closed', updatedAt: daysAgo(500) });
    await org.job({ status: 'on_site', requestId: linked.id, updatedAt: daysAgo(1) });
    // Another organisation's old records are never touched.
    const foreign = await other.job({ status: 'closed', updatedAt: daysAgo(900) });
    await owner.retentionPolicy.create({
      data: { ...other.where, dataType: 'closed_work_orders', retentionDays: 400 },
    });

    const result = await purgeRetention(db, org.tenant.id, now);
    expect(result.purged.closed_work_orders).toBe(2);
    expect(result.purged.closed_requests).toBe(1);
    expect(result.kept).toBe(2);

    const left = await owner.workOrder.findMany({ where: org.where, select: { id: true } });
    const ids = left.map((row) => row.id);
    expect(ids).toEqual(expect.arrayContaining([held.id, recent.id, open.id]));
    expect(ids).not.toContain(old.id);
    expect(ids).not.toContain(cancelled.id);
    const requests = await owner.serviceRequest.findMany({ where: org.where, select: { id: true } });
    expect(requests.map((row) => row.id)).toEqual([linked.id]);
    expect(requests.map((row) => row.id)).not.toContain(oldRequest.id);
    expect(await owner.workOrder.findUnique({ where: { id: foreign.id } })).not.toBeNull();

    const events = await owner.auditEvent.findMany({ where: { ...org.where, action: 'retention.purged' } });
    expect(events.map((e) => e.entityId).sort()).toEqual([old.id, cancelled.id, oldRequest.id].sort());

    // A second run changes nothing.
    expect(await purgeRetention(db, org.tenant.id, now)).toEqual({ purged: {}, kept: 2 });
  } finally {
    await org.cleanup();
    await other.cleanup();
  }
});

it('keeps everything with no period set, and purges notifications by their standard period', async () => {
  const org = await organisation();
  try {
    const old = await org.job({ status: 'closed', updatedAt: daysAgo(5000) });
    await owner.notification.createMany({
      data: [
        { ...org.where, eventKey: 'old', title: 'Old', body: 'Old', createdAt: daysAgo(200) },
        { ...org.where, eventKey: 'new', title: 'New', body: 'New', createdAt: daysAgo(10) },
      ],
    });
    const result = await purgeRetention(db, org.tenant.id, now);
    expect(result.purged).toEqual({ notifications: 1 });
    expect(await owner.workOrder.findUnique({ where: { id: old.id } })).not.toBeNull();
    const notices = await owner.notification.findMany({ where: org.where });
    expect(notices.map((n) => n.eventKey)).toEqual(['new']);
  } finally {
    await org.cleanup();
  }
});

it('never purges sooner than the minimum, whatever was saved', async () => {
  const org = await organisation();
  try {
    await owner.retentionPolicy.create({ data: { ...org.where, dataType: 'closed_work_orders', retentionDays: 1 } });
    const young = await org.job({ status: 'closed', updatedAt: daysAgo(200) });
    const result = await purgeRetention(db, org.tenant.id, now);
    expect(result.purged).toEqual({});
    expect(await owner.workOrder.findUnique({ where: { id: young.id } })).not.toBeNull();
  } finally {
    await org.cleanup();
  }
});

it('pages past held records so newer eligible ones are still purged', async () => {
  const org = await organisation();
  try {
    await owner.retentionPolicy.create({ data: { ...org.where, dataType: 'closed_work_orders', retentionDays: 400 } });
    const held = [] as { id: string }[];
    for (const age of [900, 800]) held.push(await org.job({ status: 'closed', updatedAt: daysAgo(age) }));
    const newer = await org.job({ status: 'closed', updatedAt: daysAgo(500) });
    for (const row of held) {
      await owner.legalHold.create({
        data: { ...org.where, entityType: 'work_order', entityId: row.id, reason: 'Insurance claim' },
      });
    }
    // A page of two holds the two oldest, which are held; the third must still be reached.
    const result = await purgeRetention(db, org.tenant.id, now, 2);
    expect(result.purged.closed_work_orders).toBe(1);
    expect(await owner.workOrder.findUnique({ where: { id: newer.id } })).toBeNull();
  } finally {
    await org.cleanup();
  }
});

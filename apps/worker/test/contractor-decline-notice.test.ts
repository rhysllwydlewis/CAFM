import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { PrismaClient } from '@fmstead/db';
import { handlers } from '../src/handlers';
import '../src/jobs/notifications';

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock('../src/jobs/email', () => ({ sendEmail }));
vi.mock('web-push', () => ({ default: { sendNotification: vi.fn() } }));

const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
afterEach(() => vi.clearAllMocks());
afterAll(async () => {
  await owner.$disconnect();
  await db.$disconnect();
});

it.each([
  [
    'the notice that a contractor declined a job',
    (jobId: string, memberId: string) => `work_order.declined:${jobId}:3:${memberId}`,
  ],
  [
    'a message from an automation rule',
    (jobId: string, memberId: string) => `automation:${randomUUID()}:0:${memberId}`,
  ],
])('delivers %s, which is not an SLA alert', async (_name, keyFor) => {
  const tenant = await owner.tenant.create({
    data: { slug: 'declined-' + randomUUID(), name: 'Declined notice test', plan: 'starter' },
  });
  const where = { tenantId: tenant.id };
  const account = await owner.account.create({
    data: { name: 'Supervisor', email: randomUUID() + '@test.example', passwordHash: 'fixture' },
  });
  try {
    await owner.role.create({
      data: {
        ...where,
        key: 'supervisor',
        name: 'Supervisor',
        permissions: ['work_orders.read', 'work_orders.assign'],
        scope: 'all',
      },
    });
    const member = await owner.membership.create({
      data: {
        ...where,
        role: 'supervisor',
        locationScoped: false,
        status: 'active',
        licence: 'full',
        accountId: account.id,
      },
    });
    const site = await owner.location.create({ data: { ...where, name: 'Main site', code: 'M', kind: 'site' } });
    await owner.locationPath.create({ data: { ...where, ancestorId: site.id, descendantId: site.id } });
    // The job is back in the queue after the decline: nothing about its clock is at risk, so an SLA check would drop it.
    const job = await owner.workOrder.create({
      data: {
        ...where,
        number: 'WO-1',
        title: 'Leaking tap',
        description: 'Test',
        locationId: site.id,
        impact: 2,
        urgency: 2,
        priority: 3,
        status: 'logged',
        submissionKey: randomUUID(),
        submissionHash: 'test',
        fixDueAt: new Date(Date.now() + 30 * 24 * 3_600_000),
      } as never,
    });
    const notice = await owner.notification.create({
      data: {
        ...where,
        recipientId: member.id,
        recipientEmail: account.email,
        workOrderId: job.id,
        eventKey: keyFor(job.id, member.id),
        title: 'Sparks Electrical Ltd declined WO-1',
        body: 'Leaking tap: not covered. The job is back in the queue.',
      },
    });
    const handler = handlers.get('notification.deliver')!;
    await handler({ notificationId: notice.id }, { db, ...where, messageId: randomUUID(), log: () => {} });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const after = await owner.notification.findUnique({ where: { id: notice.id } });
    // Kept, and sent: it was not thrown away as a stale SLA alert.
    expect(after).not.toBeNull();
    expect(after!.emailSentAt).not.toBeNull();
  } finally {
    await owner.notification.deleteMany({ where });
    await owner.workOrder.deleteMany({ where });
    await owner.locationPath.deleteMany({ where });
    await owner.location.deleteMany({ where });
    await owner.membership.deleteMany({ where });
    await owner.role.deleteMany({ where });
    await owner.account.deleteMany({ where: { id: account.id } });
    await owner.tenant.delete({ where: { id: tenant.id } });
  }
});

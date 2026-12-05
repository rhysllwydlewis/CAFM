import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const url = '/api/contractors';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const accounts = {
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    tech: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    sparks: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    gas: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    loose: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [manager, tech, sparks, gas, loose, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  const site = (
    await manager!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  const company = async (name: string, membership: string, preferred = false) => {
    const made = (
      await manager!
        .post(url)
        .send({
          name,
          trades: ['Electrical'],
          contactEmail: 'o@' + name.toLowerCase() + '.example',
          preferred,
          requiredDocuments: [],
        })
        .expect(201)
    ).body;
    await manager!.post(`${url}/${made.id}/approve`).send({ version: made.version, note: 'ok' }).expect(201);
    await manager!
      .put(`${url}/${made.id}/users`)
      .send({ membershipIds: [membership] })
      .expect(200);
    return made.id as string;
  };
  const sparksCo = await company('Sparks', accounts.sparks.memberships[0]!);
  const gasCo = await company('Severn', accounts.gas.memberships[0]!);
  /** A job with the company, with its timings set directly so the figures are known. */
  const job = async (companyId: string, set: Record<string, unknown> = {}) => {
    const made = (
      await manager!
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Replace pump seal',
          description: 'Pump in the plant room is weeping.',
          locationId: site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body;
    await manager!
      .post(`/api/work-orders/${made.id}/contractor`)
      .send({ version: made.version, contractorId: companyId })
      .expect(201);
    if (Object.keys(set).length) await owner.workOrder.update({ where: { id: made.id }, data: set });
    return made.id as string;
  };
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
    for (const account of Object.values(accounts)) await account.cleanup().catch(() => undefined);
  };
  return {
    manager: manager!,
    tech: tech!,
    sparks: sparks!,
    gas: gas!,
    loose: loose!,
    outsider: outsider!,
    sparksCo,
    gasCo,
    job,
    cleanup,
  };
}

describe('contractor scorecards', () => {
  it('counts attendance and first-time fix from the jobs, leaving out cancelled and not-yet-due jobs', async () => {
    const f = await fixture();
    try {
      await f.job(f.sparksCo, {
        attendDueAt: hoursAgo(10),
        attendedAt: hoursAgo(11),
        completedAt: hoursAgo(5),
        status: 'completed',
      });
      await f.job(f.sparksCo, { attendDueAt: hoursAgo(10), attendedAt: hoursAgo(8) });
      await f.job(f.sparksCo, { attendDueAt: hoursAgo(9) });
      await f.job(f.sparksCo, { attendDueAt: hoursAgo(-48) });
      await f.job(f.sparksCo, { attendDueAt: hoursAgo(10), status: 'cancelled' });
      await f.job(f.sparksCo, {
        attendDueAt: hoursAgo(10),
        slaPausedAt: hoursAgo(12),
        status: 'paused',
        pauseReason: 'awaiting_access',
      });
      const card = (await f.manager.get(`${url}/${f.sparksCo}/scorecard`).expect(200)).body;
      expect(card.contractorId).toBe(f.sparksCo);
      expect(card.jobs).toBe(5);
      expect(card.attendance).toMatchObject({ value: 33.3, sample: 3, target: 95 });
      expect(card.firstTimeFix).toMatchObject({ value: 100, sample: 1 });
      expect(card.csat.value).toBeNull();
      expect(card.compliance.value).toBeNull();
      expect(card.score).not.toBeNull();
      await f.gas.get(`${url}/${f.gasCo}/scorecard`).expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('ranks the companies and keeps the portal to the company’s own figures', async () => {
    const f = await fixture();
    try {
      await f.job(f.sparksCo, { attendDueAt: hoursAgo(10), attendedAt: hoursAgo(11) });
      await f.job(f.gasCo, { attendDueAt: hoursAgo(10), attendedAt: hoursAgo(5) });
      const list = (await f.manager.get(`${url}/scorecards`).expect(200)).body.items;
      expect(list.map((item: { name: string; rank: number | null }) => [item.name, item.rank])).toEqual([
        ['Sparks', 1],
        ['Severn', 2],
      ]);
      expect((await f.manager.get(`${url}/scorecards?status=suspended`).expect(200)).body.items).toEqual([]);
      await f.manager.get(`${url}/scorecards?status=bogus`).expect(422);
      const mine = (await f.sparks.get('/api/contractor-portal/performance').expect(200)).body;
      expect(mine.contractorId).toBe(f.sparksCo);
      expect(mine.attendance.value).toBe(100);
      expect((await f.gas.get('/api/contractor-portal/performance').expect(200)).body.attendance.value).toBe(0);
      await f.loose.get('/api/contractor-portal/performance').expect(403);
      await f.manager.get('/api/contractor-portal/performance').expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses people without access and other organisations', async () => {
    const f = await fixture();
    try {
      await f.tech.get(`${url}/scorecards`).expect(403);
      await f.tech.get(`${url}/${f.sparksCo}/scorecard`).expect(403);
      await f.sparks.get(`${url}/scorecards`).expect(403);
      await f.outsider.get(`${url}/${f.sparksCo}/scorecard`).expect(404);
      expect((await f.outsider.get(`${url}/scorecards`).expect(200)).body.items).toEqual([]);
      await f.outsider.get('/api/contractor-portal/performance').expect(403);
      await request(app.getHttpServer()).get(`${url}/scorecards`).expect(401);
      await request(app.getHttpServer()).get('/api/contractor-portal/performance').expect(401);
    } finally {
      await f.cleanup();
    }
  });
});

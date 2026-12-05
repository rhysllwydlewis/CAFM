import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const portal = '/api/contractor-portal/rams';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

async function fixture(plan = 'professional') {
  const mine = await createTestTenant(db, plan);
  const other = await createTestTenant(db, plan);
  const accounts = {
    admin: await createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    sparks: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    sparks2: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    gas: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    loose: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'contractor'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [admin, manager, sparks, sparks2, gas, loose, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  const company = async (name: string, memberships: string[]) => {
    const made = (
      await manager!
        .post('/api/contractors')
        .send({
          name,
          trades: ['Electrical'],
          contactEmail: 'office@' + name.split(' ')[0]!.toLowerCase() + '.example',
          requiredDocuments: [],
        })
        .expect(201)
    ).body;
    await manager!.post(`/api/contractors/${made.id}/approve`).send({ version: made.version, note: 'ok' }).expect(201);
    await manager!.put(`/api/contractors/${made.id}/users`).send({ membershipIds: memberships }).expect(200);
    return made.id as string;
  };
  const sparksCo = await company('Sparks Electrical Ltd', [
    accounts.sparks.memberships[0]!,
    accounts.sparks2.memberships[0]!,
  ]);
  const gasCo = await company('Severn Gas Services', [accounts.gas.memberships[0]!]);
  /** Writes a RAMS for a company, and approves it when asked. */
  const rams = async (contractorId: string, approve = true, validUntil = '2030-01-31') => {
    const made = (
      await admin!
        .post('/api/rams')
        .send({
          title: 'Changing lamps at height',
          activity: 'Replace failed lamps using a podium step.',
          hazards: [{ hazard: 'Fall from height', risk: 'medium', controls: 'Podium step with guard rails.' }],
          methodSteps: ['Isolate the circuit', 'Replace the lamp'],
          ppe: ['Hard hat'],
          validUntil,
          contractorId,
        })
        .expect(201)
    ).body;
    if (approve) {
      await admin!.post(`/api/rams/${made.id}/submit`).send({}).expect(201);
      await manager!.post(`/api/rams/${made.id}/decision`).send({ decision: 'approve' }).expect(201);
    }
    return made.id as string;
  };
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
    for (const account of Object.values(accounts)) await account.cleanup().catch(() => undefined);
  };
  return {
    tenantId: mine.tenant.id,
    admin: admin!,
    manager: manager!,
    sparks: sparks!,
    sparks2: sparks2!,
    gas: gas!,
    loose: loose!,
    outsider: outsider!,
    sparksCo,
    gasCo,
    rams,
    cleanup,
  };
}

describe('contractor portal RAMS', () => {
  it('shows a company its own approved RAMS and lets each person confirm they have read it', async () => {
    const f = await fixture();
    try {
      const mine = await f.rams(f.sparksCo);
      await f.rams(f.sparksCo, false); // a draft: not shown
      await f.rams(f.gasCo); // another company's: not shown
      const before = (await f.sparks.get(portal).expect(200)).body.items;
      expect(before).toHaveLength(1);
      expect(before[0]).toMatchObject({
        id: mine,
        version: 1,
        validUntil: '2030-01-31',
        expired: false,
        acknowledged: false,
        acknowledgedCount: 0,
      });
      expect(before[0].methodSteps).toEqual(['Isolate the circuit', 'Replace the lamp']);

      const done = (await f.sparks.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(201)).body;
      expect(done).toMatchObject({ id: mine, acknowledged: true, acknowledgedCount: 1 });
      // Doing it again changes nothing, and a colleague's confirmation is counted separately.
      await f.sparks.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(201);
      expect((await f.sparks2.get(portal).expect(200)).body.items[0]).toMatchObject({
        acknowledged: false,
        acknowledgedCount: 1,
      });
      await f.sparks2.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(201);

      // The organisation sees who confirmed, and the audit trail says so once per person.
      const detail = (await f.manager.get(`/api/rams/${mine}`).expect(200)).body;
      expect(detail.acknowledgements).toHaveLength(2);
      expect(detail.acknowledgements[0]).toMatchObject({ version: 1, contractor: { name: 'Sparks Electrical Ltd' } });
      const events = await withTenant(db, f.tenantId, (tx) =>
        tx.auditEvent.count({ where: { tenantId: f.tenantId, action: 'rams.acknowledge', entityId: mine } }),
      );
      expect(events).toBe(2);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a company another company’s RAMS, a lapsed approval and people without the permission', async () => {
    const f = await fixture();
    try {
      const mine = await f.rams(f.sparksCo);
      const draft = await f.rams(f.sparksCo, false);
      const lapsed = await f.rams(f.sparksCo, true, '2030-01-31');
      await owner.ramsVersion.updateMany({ where: { ramsId: lapsed }, data: { validUntil: new Date('2020-01-01') } });

      expect((await f.gas.get(portal).expect(200)).body.items).toEqual([]);
      await f.gas.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(404);
      await f.sparks.post(`${portal}/${draft}/acknowledge`).send({ version: 1 }).expect(404);
      expect(
        (await f.sparks.get(portal).expect(200)).body.items.find((item: { id: string }) => item.id === lapsed),
      ).toMatchObject({ expired: true });
      await f.sparks.post(`${portal}/${lapsed}/acknowledge`).send({ version: 1 }).expect(422);
      await f.sparks.post(`${portal}/not-an-id/acknowledge`).send({ version: 1 }).expect(400);
      // The confirmation names the version read: none, or a different one, is refused.
      await f.sparks.post(`${portal}/${mine}/acknowledge`).send({}).expect(400);
      await f.sparks.post(`${portal}/${mine}/acknowledge`).send({ version: 2 }).expect(409);

      // A contractor not tied to a company, and staff who aren't contractors, are refused.
      await f.loose.get(portal).expect(403);
      await f.loose.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(403);
      await f.manager.get(portal).expect(403);
      await f.manager.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(403);
      await request(app.getHttpServer()).get(portal).expect(401);
      expect(await owner.ramsAcknowledgement.count({ where: { tenantId: f.tenantId } })).toBe(0);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps one organisation’s RAMS from another’s contractor, and needs the health and safety plan', async () => {
    const f = await fixture();
    try {
      const mine = await f.rams(f.sparksCo);
      await f.outsider.get(portal).expect(403);
      await f.outsider.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(403);
      // Dropping to a plan without health and safety closes the portal page.
      await owner.tenant.update({ where: { id: f.tenantId }, data: { plan: 'starter' } });
      await f.sparks.get(portal).expect(403);
      await f.sparks.post(`${portal}/${mine}/acknowledge`).send({ version: 1 }).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

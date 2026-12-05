import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const portal = '/api/contractor-portal/site-visits';
// Cardiff Castle, and a point about 111 metres north and about 1.1 kilometres north of it.
const centre = { latitude: 51.4816, longitude: -3.1812 };
const near = { latitude: 51.4826, longitude: -3.1812 };
const far = { latitude: 51.4916, longitude: -3.1812 };

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

type Agent = ReturnType<typeof request.agent>;

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const accounts = {
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    helpdesk: await createTestAccount(db, [mine.tenant.id], undefined, 'helpdesk'),
    sparks: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    loose: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'fm_manager'),
  };
  const [manager, helpdesk, sparks, loose, outsider] = await Promise.all(
    Object.values(accounts).map(async ({ email, password }) => (await signIn(app, email, password)).agent as Agent),
  );
  const site = (
    await manager!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  const building = (
    await manager!
      .post('/api/locations')
      .send({ code: 'BLD', name: 'Block A', kind: 'building', parentId: site.id })
      .expect(201)
  ).body;
  const made = (
    await manager!
      .post('/api/contractors')
      .send({
        name: 'Sparks Electrical Ltd',
        trades: ['Electrical'],
        contactEmail: 'a@x.example',
        requiredDocuments: [],
      })
      .expect(201)
  ).body;
  await manager!.post(`/api/contractors/${made.id}/approve`).send({ version: made.version, note: 'ok' }).expect(201);
  await manager!
    .put(`/api/contractors/${made.id}/users`)
    .send({ membershipIds: [accounts.sparks.memberships[0]] })
    .expect(200);
  return {
    mine,
    other,
    manager: manager!,
    helpdesk: helpdesk!,
    sparks: sparks!,
    loose: loose!,
    outsider: outsider!,
    siteId: site.id as string,
    buildingId: building.id as string,
    companyId: made.id as string,
    sparksMembership: accounts.sparks.memberships[0] as string,
  };
}

const rule = { ...centre, radiusMetres: 200, inductionRequired: true, inductionValidDays: 365 };

describe('contractor site sign-in', () => {
  it('signs in inside the fence with an induction, and signs out', async () => {
    const f = await fixture();
    await f.manager.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(200);
    // No induction yet, then too far away, then in.
    const refused = await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(422);
    expect(refused.body.message).toMatch(/induction/);
    await f.manager
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(201);
    const tooFar = await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: far }).expect(422);
    expect(tooFar.body.message).toMatch(/metres from Main site/);
    const noPosition = await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId }).expect(422);
    expect(noPosition.body.message).toMatch(/location/);
    const visit = (await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(201))
      .body;
    expect(visit).toMatchObject({ locationName: 'Main site', signedOutAt: null });
    expect(visit.inDistanceM).toBeGreaterThan(90);
    expect(visit.inDistanceM).toBeLessThan(130);
    // One site at a time.
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(422);
    const overview = (await f.sparks.get(portal).expect(200)).body;
    expect(overview.current.id).toBe(visit.id);
    expect(overview.sites).toEqual([
      { locationId: f.siteId, name: 'Main site', geoChecked: true, inductionRequired: true, inducted: true },
    ]);
    expect((await f.manager.get('/api/site-visits?open=true').expect(200)).body).toHaveLength(1);
    // Leaving is never blocked, even from far away.
    const out = (await f.sparks.post(`${portal}/sign-out`).send({ position: far }).expect(201)).body;
    expect(out.signedOutAt).not.toBeNull();
    expect(out.outDistanceM).toBeGreaterThan(1000);
    await f.sparks.post(`${portal}/sign-out`).send({}).expect(422);
    expect((await f.manager.get('/api/site-visits?open=true').expect(200)).body).toEqual([]);
  });

  it('takes sign-ins with no checks at a site with no rule, and refuses other places', async () => {
    const f = await fixture();
    await f.manager.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(200);
    await f.manager.delete(`/api/site-visits/rules/${f.siteId}`).expect(204);
    const visit = (await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId }).expect(201)).body;
    expect(visit.inDistanceM).toBeNull();
    // Staff can sign someone out who left without doing it.
    const forced = (await f.manager.post(`/api/site-visits/${visit.id}/sign-out`).send({}).expect(201)).body;
    expect(forced.signedOutAt).not.toBeNull();
    await f.manager.post(`/api/site-visits/${visit.id}/sign-out`).send({}).expect(422);
    // A building isn't a site.
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.buildingId }).expect(404);
    await f.manager.put(`/api/site-visits/rules/${f.buildingId}`).send(rule).expect(404);
  });

  it('refuses an induction that has run out, and an unapproved company', async () => {
    const f = await fixture();
    await f.manager.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(200);
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
    await f.manager
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership, completedAt: old })
      .expect(201);
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(422);
    await f.manager
      .post('/api/site-visits/inductions')
      .send({
        locationId: f.siteId,
        membershipId: f.sparksMembership,
        completedAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      })
      .expect(422);
    const inductions = (await f.manager.get(`/api/site-visits/inductions?locationId=${f.siteId}`).expect(200)).body;
    expect(inductions).toHaveLength(1);
    await f.manager.delete(`/api/site-visits/inductions/${inductions[0].id}`).expect(204);
    await f.manager.delete(`/api/site-visits/inductions/${inductions[0].id}`).expect(404);
    await f.manager
      .post(`/api/contractors/${f.companyId}/suspend`)
      .send({ version: (await f.manager.get(`/api/contractors/${f.companyId}`).expect(200)).body.version, note: 'x' })
      .expect(201);
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(422);
  });

  it('checks permissions, the plan and the organisation', async () => {
    const f = await fixture();
    // A contractor with no company, staff without the contractor permissions and the other organisation.
    await f.loose.get(portal).expect(403);
    await f.loose.post(`${portal}/sign-in`).send({ locationId: f.siteId }).expect(403);
    await f.helpdesk.get(portal).expect(403);
    await f.helpdesk.get('/api/site-visits').expect(403);
    await f.helpdesk.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(403);
    await f.sparks.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(403);
    await f.sparks.get('/api/site-visits').expect(403);
    await f.sparks
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(403);
    await f.manager
      .put(`/api/site-visits/rules/${f.siteId}`)
      .send({ ...rule, radiusMetres: 5 })
      .expect(400);
    await f.manager
      .put(`/api/site-visits/rules/${f.siteId}`)
      .send({ ...rule, latitude: 91 })
      .expect(400);
    // Cross-tenant denial: another organisation's site, visits, inductions and rules don't exist here.
    await f.manager.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(200);
    await f.manager
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(201);
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(201);
    const visits = (await f.manager.get('/api/site-visits').expect(200)).body;
    expect(
      await f.outsider
        .get('/api/site-visits')
        .expect(200)
        .then((r) => r.body),
    ).toEqual([]);
    expect(
      await f.outsider
        .get('/api/site-visits/inductions')
        .expect(200)
        .then((r) => r.body),
    ).toEqual([]);
    await f.outsider.get(`/api/site-visits/rules/${f.siteId}`).expect(404);
    await f.outsider.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(404);
    await f.outsider.delete(`/api/site-visits/rules/${f.siteId}`).expect(404);
    await f.outsider.post(`/api/site-visits/${visits[0].id}/sign-out`).send({}).expect(404);
    await f.outsider
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(404);
    // Changes are in the audit log.
    const actions = (
      await owner.auditEvent.findMany({ where: { tenantId: f.mine.tenant.id }, select: { action: true } })
    ).map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining(['site_rule.create', 'site_induction.record', 'site_visit.sign_in']),
    );
  });

  it('keeps a manager limited to some sites to those sites', async () => {
    const f = await fixture();
    const limitedAccount = await createTestAccount(db, [f.mine.tenant.id], undefined, 'fm_manager');
    const limited = (await signIn(app, limitedAccount.email, limitedAccount.password)).agent as Agent;
    const annex = (
      await f.manager.post('/api/locations').send({ code: 'ANX', name: 'Annex', kind: 'site' }).expect(201)
    ).body;
    await f.manager.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(200);
    await f.manager.put(`/api/site-visits/rules/${annex.id}`).send(rule).expect(200);
    await f.manager
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(201);
    await f.sparks.post(`${portal}/sign-in`).send({ locationId: f.siteId, position: near }).expect(201);
    const mainInduction = (await f.manager.get('/api/site-visits/inductions').expect(200)).body[0];
    const mainVisit = (await f.manager.get('/api/site-visits').expect(200)).body[0];
    await withTenant(db, f.mine.tenant.id, async (tx) => {
      await tx.membership.updateMany({
        where: { id: limitedAccount.memberships[0]! },
        data: { locationScoped: true },
      });
      await tx.membershipSite.create({
        data: { tenantId: f.mine.tenant.id, membershipId: limitedAccount.memberships[0]!, locationId: annex.id },
      });
    });
    // Nothing at the main site is visible or changeable from the annex.
    expect((await limited.get('/api/site-visits').expect(200)).body).toEqual([]);
    expect((await limited.get('/api/site-visits/inductions').expect(200)).body).toEqual([]);
    await limited.get(`/api/site-visits/rules/${f.siteId}`).expect(404);
    await limited.put(`/api/site-visits/rules/${f.siteId}`).send(rule).expect(404);
    await limited.delete(`/api/site-visits/rules/${f.siteId}`).expect(404);
    await limited.delete(`/api/site-visits/inductions/${mainInduction.id}`).expect(404);
    await limited.post(`/api/site-visits/${mainVisit.id}/sign-out`).send({}).expect(404);
    await limited
      .post('/api/site-visits/inductions')
      .send({ locationId: f.siteId, membershipId: f.sparksMembership })
      .expect(404);
    // The annex is theirs.
    await limited.get(`/api/site-visits/rules/${annex.id}`).expect(200);
    await limited
      .post('/api/site-visits/inductions')
      .send({ locationId: annex.id, membershipId: f.sparksMembership })
      .expect(201);
  });
});

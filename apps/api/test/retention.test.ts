import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { DEMO_TENANT, STARTER_TENANT, signIn, startApp } from './helpers';

const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });

let app: NestExpressApplication;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const paths = ['policies', 'holds'];

describe.each(paths)('GET /api/admin/retention/%s', (path) => {
  it('needs a session', async () => {
    await request(app.getHttpServer()).get(`/api/admin/retention/${path}`).expect(401);
  });
  it('is refused to someone without the retention permission', async () => {
    const { agent } = await signIn(app, 'requester@demo.example');
    await agent.get(`/api/admin/retention/${path}`).expect(403);
  });
});

describe('retention periods', () => {
  it('lists the standard periods, saves a new one, audits it and enforces the floor', async () => {
    const { agent } = await signIn(app, 'superuser@demo.example');
    const list = await agent.get('/api/admin/retention/policies').expect(200);
    const audit = list.body.find((p: { dataType: string }) => p.dataType === 'audit_events');
    expect(audit).toMatchObject({ retentionDays: null, minDays: 365, custom: false });

    await agent.put('/api/admin/retention/policies/audit_events').send({ retentionDays: 100 }).expect(422);
    await agent.put('/api/admin/retention/policies/audit_events').send({ retentionDays: 1.5 }).expect(400);
    await agent.put('/api/admin/retention/policies/nope').send({ retentionDays: 400 }).expect(404);
    try {
      const saved = await agent
        .put('/api/admin/retention/policies/audit_events')
        .send({ retentionDays: 730 })
        .expect(200);
      expect(saved.body).toMatchObject({ retentionDays: 730, custom: true });
      const events = await withTenant(db, DEMO_TENANT, (tx) =>
        tx.auditEvent.count({ where: { action: 'retention.policy_updated', entityType: 'retention_policy' } }),
      );
      expect(events).toBeGreaterThan(0);
      // Another organisation still sees the standard period.
      const other = await (await signIn(app, 'starter@demo.example')).agent.get('/api/admin/retention/policies');
      expect(other.status).toBeLessThan(500);
      if (other.status === 200) {
        expect(other.body.find((p: { dataType: string }) => p.dataType === 'audit_events').retentionDays).toBeNull();
      }
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.retentionPolicy.deleteMany({ where: { dataType: 'audit_events' } }));
    }
  });
});

describe('legal holds', () => {
  it('places and releases a hold, refuses a second hold, and keeps the history', async () => {
    const { agent } = await signIn(app, 'superuser@demo.example');
    const asset = await withTenant(db, DEMO_TENANT, (tx) => tx.asset.findFirstOrThrow({ select: { id: true } }));
    const body = { entityType: 'asset', entityId: asset.id, reason: 'Incident under investigation' };
    const placed = await agent.post('/api/admin/retention/holds').send(body).expect(201);
    try {
      await agent.post('/api/admin/retention/holds').send(body).expect(409);
      await agent
        .post('/api/admin/retention/holds')
        .send({ ...body, reason: '' })
        .expect(400);
      const list = await agent.get('/api/admin/retention/holds').expect(200);
      expect(list.body.find((h: { id: string }) => h.id === placed.body.id)).toMatchObject({
        entityId: asset.id,
        releasedAt: null,
      });
      await agent.post(`/api/admin/retention/holds/${placed.body.id}/release`).send({}).expect(400);
      await agent.post(`/api/admin/retention/holds/${placed.body.id}/release`).send({ reason: 'Closed' }).expect(201);
      await agent.post(`/api/admin/retention/holds/${placed.body.id}/release`).send({ reason: 'Again' }).expect(409);
      // Released, so the record can be held again, and the first hold stays in the history.
      const again = await agent.post('/api/admin/retention/holds').send(body).expect(201);
      await agent.post(`/api/admin/retention/holds/${again.body.id}/release`).send({ reason: 'Done' }).expect(201);
      const history = await agent.get('/api/admin/retention/holds').expect(200);
      expect(history.body.filter((h: { entityId: string }) => h.entityId === asset.id).length).toBe(2);
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.legalHold.deleteMany({ where: { entityId: asset.id } }));
    }
  });

  it('lets only one of two simultaneous releases succeed and keeps the first release', async () => {
    const { agent } = await signIn(app, 'superuser@demo.example');
    const asset = await withTenant(db, DEMO_TENANT, (tx) => tx.asset.findFirstOrThrow({ select: { id: true } }));
    const placed = await agent
      .post('/api/admin/retention/holds')
      .send({ entityType: 'asset', entityId: asset.id, reason: 'Race test' })
      .expect(201);
    try {
      const results = await Promise.all(
        ['First', 'Second'].map((reason) =>
          agent.post(`/api/admin/retention/holds/${placed.body.id}/release`).send({ reason }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.legalHold.deleteMany({ where: { entityId: asset.id } }));
    }
  });

  it('lets only one of two simultaneous holds on the same record succeed', async () => {
    const { agent } = await signIn(app, 'superuser@demo.example');
    const asset = await withTenant(db, DEMO_TENANT, (tx) => tx.asset.findFirstOrThrow({ select: { id: true } }));
    try {
      const results = await Promise.all(
        ['First', 'Second'].map((reason) =>
          agent.post('/api/admin/retention/holds').send({ entityType: 'asset', entityId: asset.id, reason }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.legalHold.deleteMany({ where: { entityId: asset.id } }));
    }
  });

  it('cross-tenant: another organisation cannot hold, see or release this one’s records', async () => {
    const demo = (await signIn(app, 'superuser@demo.example')).agent;
    const starter = (await signIn(app, 'starter@demo.example')).agent;
    const asset = await withTenant(db, DEMO_TENANT, (tx) => tx.asset.findFirstOrThrow({ select: { id: true } }));
    const placed = await demo
      .post('/api/admin/retention/holds')
      .send({ entityType: 'asset', entityId: asset.id, reason: 'Under investigation' })
      .expect(201);
    try {
      await starter
        .post('/api/admin/retention/holds')
        .send({ entityType: 'asset', entityId: asset.id, reason: 'Not mine' })
        .expect(404);
      await starter
        .post(`/api/admin/retention/holds/${placed.body.id}/release`)
        .send({ reason: 'Not mine' })
        .expect(404);
      const list = await starter.get('/api/admin/retention/holds');
      if (list.status === 200) expect(list.body.some((h: { id: string }) => h.id === placed.body.id)).toBe(false);
      expect(await withTenant(db, STARTER_TENANT, (tx) => tx.legalHold.count({ where: { id: placed.body.id } }))).toBe(
        0,
      );
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.legalHold.deleteMany({ where: { entityId: asset.id } }));
    }
  });
});

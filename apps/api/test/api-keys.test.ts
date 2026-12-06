import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { DEMO_TENANT, createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();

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
  const starter = await createTestTenant(db, 'starter');
  const admin = await createTestAccount(db, [mine.tenant.id], undefined, 'administrator');
  const manager = await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager');
  const outsider = await createTestAccount(db, [other.tenant.id], undefined, 'administrator');
  const small = await createTestAccount(db, [starter.tenant.id], undefined, 'administrator');
  const agentFor = async (a: { email: string; password: string }) =>
    (await signIn(app, a.email, a.password)).agent as Agent;
  return {
    mine,
    other,
    admin: await agentFor(admin),
    manager: await agentFor(manager),
    outsider: await agentFor(outsider),
    small: await agentFor(small),
  };
}

const v1 = (path: string, key?: string) => {
  const r = request(app.getHttpServer()).get(`/api/v1${path}`);
  return key ? r.set('Authorization', `Bearer ${key}`) : r;
};

describe('API key management', () => {
  it('needs a session, the permission and a plan with the API', async () => {
    await request(app.getHttpServer()).get('/api/admin/api-keys').expect(401);
    await request(app.getHttpServer()).post('/api/admin/api-keys').send({}).expect(401);
    const f = await fixture();
    await f.manager.get('/api/admin/api-keys').expect(403);
    await f.manager
      .post('/api/admin/api-keys')
      .send({ name: 'x', scopes: ['assets:read'] })
      .expect(403);
    const res = await f.small.get('/api/admin/api-keys').expect(403);
    expect(res.body).toMatchObject({ code: 'feature_locked', feature: 'api' });
    await f.small
      .post('/api/admin/api-keys')
      .send({ name: 'x', scopes: ['assets:read'] })
      .expect(403);
  });

  it('makes a key that is shown once, lists it without the key, audits it and revokes it', async () => {
    const f = await fixture();
    await f.admin
      .post('/api/admin/api-keys')
      .send({ name: '', scopes: ['assets:read'] })
      .expect(400);
    await f.admin.post('/api/admin/api-keys').send({ name: 'Ok', scopes: [] }).expect(400);
    await f.admin
      .post('/api/admin/api-keys')
      .send({ name: 'Ok', scopes: ['assets:write'] })
      .expect(400);
    await f.admin
      .post('/api/admin/api-keys')
      .send({ name: 'Ok', scopes: ['assets:read'], expiresInDays: 9999 })
      .expect(400);

    const made = (
      await f.admin
        .post('/api/admin/api-keys')
        .send({ name: 'Reporting tool', scopes: ['assets:read', 'assets:read'], expiresInDays: 30 })
        .expect(201)
    ).body;
    expect(made.key).toMatch(/^fms_[A-Za-z0-9_-]{40,}$/);
    expect(made.item).toMatchObject({ name: 'Reporting tool', scopes: ['assets:read'], state: 'active' });
    expect(made.item.prefix).toBe(made.key.slice(0, 10));

    const listed = (await f.admin.get('/api/admin/api-keys').expect(200)).body;
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(made.key);
    const [row] = await owner.apiKey.findMany({ where: { id: made.item.id } });
    expect(row?.tokenHash).not.toContain(made.key);

    // Another organisation sees nothing and cannot revoke it.
    expect((await f.outsider.get('/api/admin/api-keys').expect(200)).body).toEqual([]);
    await f.outsider.delete(`/api/admin/api-keys/${made.item.id}`).expect(404);
    await v1('/me', made.key).expect(200);

    const revoked = (await f.admin.delete(`/api/admin/api-keys/${made.item.id}`).expect(200)).body;
    expect(revoked.state).toBe('revoked');
    await f.admin.delete(`/api/admin/api-keys/${made.item.id}`).expect(200);
    await v1('/me', made.key).expect(401);

    const events = await owner.auditEvent.findMany({
      where: { tenantId: f.mine.tenant.id, action: { in: ['api_key.created', 'api_key.revoked'] } },
    });
    expect(events.map((e) => e.action).sort()).toEqual(['api_key.created', 'api_key.revoked']);
    expect(JSON.stringify(events)).not.toContain(made.key);
  });
});

describe('public API v1', () => {
  it('refuses a missing, wrong, expired or revoked key and a browser session', async () => {
    const f = await fixture();
    await v1('/me').expect(401);
    await v1('/me', 'fms_not-a-real-key-not-a-real-key-1234').expect(401);
    await v1('/me', 'something-else').expect(401);
    const sessionOnly = await f.admin.get('/api/v1/me');
    expect(sessionOnly.status).toBe(401);

    const made = (
      await f.admin
        .post('/api/admin/api-keys')
        .send({ name: 'Short', scopes: ['assets:read'] })
        .expect(201)
    ).body;
    const me = (await v1('/me', made.key).expect(200)).body;
    expect(me).toMatchObject({ key: 'Short', scopes: ['assets:read'] });
    // The X-API-Key header works as well as a bearer token.
    await request(app.getHttpServer()).get('/api/v1/me').set('X-API-Key', made.key).expect(200);
    const used = await owner.apiKey.findUniqueOrThrow({ where: { id: made.item.id } });
    expect(used.lastUsedAt).not.toBeNull();

    await owner.apiKey.update({ where: { id: made.item.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await v1('/me', made.key).expect(401);
    await owner.apiKey.update({ where: { id: made.item.id }, data: { expiresAt: null } });
    await v1('/me', made.key).expect(200);
    // A suspended organisation, or one whose plan lost the API, stops working at once.
    await owner.tenant.update({ where: { id: f.mine.tenant.id }, data: { status: 'suspended' } });
    await v1('/me', made.key).expect(401);
    await owner.tenant.update({ where: { id: f.mine.tenant.id }, data: { status: 'active', plan: 'starter' } });
    await v1('/me', made.key).expect(403);
  });

  it('needs the scope for each list and keeps organisations apart', async () => {
    const f = await fixture();
    const demo = await signIn(app, 'superuser@demo.example');
    const demoKey = (
      await demo.agent
        .post('/api/admin/api-keys')
        .send({ name: 'Test', scopes: ['assets:read'] })
        .expect(201)
    ).body;
    const own = (
      await f.admin
        .post('/api/admin/api-keys')
        .send({ name: 'Own', scopes: ['assets:read'] })
        .expect(201)
    ).body;
    const narrow = (
      await f.admin
        .post('/api/admin/api-keys')
        .send({ name: 'Narrow', scopes: ['requests:read'] })
        .expect(201)
    ).body;
    try {
      await v1('/assets', narrow.key).expect(403);
      await v1('/assets').expect(401);
      await v1('/assets?limit=0', own.key).expect(400);
      await v1('/assets?after=nope', own.key).expect(400);

      // The new organisation has no assets; the demo organisation has some, and only its own key sees them.
      expect((await v1('/assets', own.key).expect(200)).body).toEqual({ data: [], next: null });
      const total = await withTenant(db, DEMO_TENANT, (tx) => tx.asset.count());
      expect(total).toBeGreaterThan(2);
      const first = (await v1('/assets?limit=2', demoKey.key).expect(200)).body;
      expect(first.data).toHaveLength(2);
      expect(first.next).toBe(first.data[1].id);
      const second = (await v1(`/assets?limit=2&after=${first.next}`, demoKey.key).expect(200)).body;
      expect(second.data[0].id).not.toBe(first.data[0].id);
      expect(second.data[0].id).not.toBe(first.data[1].id);
      // Asking for another organisation's cursor gets nothing of theirs.
      const crossed = (await v1(`/assets?after=${first.next}`, own.key).expect(200)).body;
      expect(crossed.data).toEqual([]);
    } finally {
      await withTenant(db, DEMO_TENANT, (tx) => tx.apiKey.deleteMany({ where: { id: demoKey.item.id } }));
    }
  });
});

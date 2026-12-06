import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { DEMO_TENANT, STARTER_TENANT, createTestAccount, signIn, startApp } from './helpers';

const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });

let app: NestExpressApplication;
beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const exportPath = (id: string) => `/api/admin/retention/subjects/${id}/export`;
const erasePath = (id: string) => `/api/admin/retention/subjects/${id}/erase`;

describe('subject access endpoints: access', () => {
  const id = randomUUID();
  it('need a session', async () => {
    await request(app.getHttpServer()).get(exportPath(id)).expect(401);
    await request(app.getHttpServer()).post(erasePath(id)).send({ reason: 'Request' }).expect(401);
  });
  it('are refused to someone without the retention permission', async () => {
    const { agent } = await signIn(app, 'requester@demo.example');
    await agent.get(exportPath(id)).expect(403);
    await agent.post(erasePath(id)).send({ reason: 'Request' }).expect(403);
  });
});

describe('subject access export and erasure', () => {
  it('exports what is held, erases personal data, anonymises a single-organisation account and audits both', async () => {
    const person = await createTestAccount(db, [DEMO_TENANT]);
    const memberId = person.memberships[0]!;
    const { agent } = await signIn(app, 'superuser@demo.example');
    try {
      await withTenant(db, DEMO_TENANT, (tx) =>
        tx.notification.create({
          data: {
            tenantId: DEMO_TENANT,
            recipientId: memberId,
            eventKey: `test:${randomUUID()}`,
            title: 'Request logged',
            body: 'Hello there',
          },
        }),
      );
      // Mail sent to the person's address alone, with no membership, is theirs too.
      await withTenant(db, DEMO_TENANT, (tx) =>
        tx.notification.create({
          data: {
            tenantId: DEMO_TENANT,
            recipientEmail: person.email.toUpperCase(),
            eventKey: `test:${randomUUID()}`,
            title: 'Request received',
            body: 'We have your email',
          },
        }),
      );
      const exported = await agent.get(exportPath(memberId)).expect(200);
      expect(exported.body.profile).toMatchObject({ email: person.email, name: 'Test Person' });
      expect(exported.body.notifications.rows).toHaveLength(2);
      expect(exported.body.notifications.truncated).toBe(false);

      // An active person can't be erased, and nobody can erase themselves.
      const blocked = await agent.post(erasePath(memberId)).send({ reason: 'Subject request' }).expect(409);
      expect(blocked.body.message).toContain('Deactivate');
      await agent.post(erasePath(memberId)).send({ reason: 'x' }).expect(400);

      await withTenant(db, DEMO_TENANT, (tx) =>
        tx.membership.update({ where: { id: memberId }, data: { status: 'deactivated', title: 'Caretaker' } }),
      );
      const erased = await agent.post(erasePath(memberId)).send({ reason: 'Subject request' }).expect(201);
      expect(erased.body).toMatchObject({ membershipId: memberId, accountAnonymised: true });
      expect(erased.body.counts.notifications).toBe(2);

      const account = await db.account.findUniqueOrThrow({ where: { id: person.account.id } });
      expect(account).toMatchObject({ name: 'Erased person', email: null, username: null });
      expect(account.passwordHash.startsWith('erased:')).toBe(true);
      const after = await agent.get(exportPath(memberId)).expect(200);
      expect(after.body.notifications.rows).toHaveLength(0);
      expect(after.body.profile.title).toBeNull();

      const events = await withTenant(db, DEMO_TENANT, (tx) =>
        tx.auditEvent.findMany({
          where: { entityId: memberId, action: { in: ['retention.subject_exported', 'retention.subject_erased'] } },
        }),
      );
      expect(events.map((e) => e.action)).toEqual(
        expect.arrayContaining(['retention.subject_exported', 'retention.subject_erased']),
      );
      expect(JSON.stringify(events)).not.toContain(person.email);
    } finally {
      await person.cleanup();
    }
  });

  it('keeps the sign-in account when the person belongs to another organisation', async () => {
    const person = await createTestAccount(db, [DEMO_TENANT, STARTER_TENANT]);
    const memberId = person.memberships[0]!;
    const { agent } = await signIn(app, 'superuser@demo.example');
    try {
      await withTenant(db, DEMO_TENANT, (tx) =>
        tx.membership.update({ where: { id: memberId }, data: { status: 'deactivated' } }),
      );
      const erased = await agent.post(erasePath(memberId)).send({ reason: 'Subject request' }).expect(201);
      expect(erased.body.accountAnonymised).toBe(false);
      const account = await db.account.findUniqueOrThrow({ where: { id: person.account.id } });
      expect(account.email).toBe(person.email);
    } finally {
      await person.cleanup();
    }
  });

  it('refuses to erase yourself, and does not find a person from another organisation', async () => {
    const { agent } = await signIn(app, 'superuser@demo.example');
    const me = (await agent.get('/api/auth/me').expect(200)).body.membershipId as string;
    expect(me).toBeTruthy();
    await agent.post(erasePath(me)).send({ reason: 'Subject request' }).expect(403);

    const other = await createTestAccount(db, [STARTER_TENANT]);
    try {
      // Cross-tenant: a person in another organisation is not found, from either endpoint.
      await agent.get(exportPath(other.memberships[0]!)).expect(404);
      await agent.post(erasePath(other.memberships[0]!)).send({ reason: 'Subject request' }).expect(404);
      const account = await db.account.findUniqueOrThrow({ where: { id: other.account.id } });
      expect(account.email).toBe(other.email);
    } finally {
      await other.cleanup();
    }
  });
});

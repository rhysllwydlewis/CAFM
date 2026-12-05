import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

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
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const accounts = {
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    helpdesk: await createTestAccount(db, [mine.tenant.id], undefined, 'helpdesk'),
    technician: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'fm_manager'),
  };
  const [manager, helpdesk, technician, outsider] = await Promise.all(
    Object.values(accounts).map(async ({ email, password }) => (await signIn(app, email, password)).agent as Agent),
  );
  const made = (await manager!.post('/api/documents').send({ title: 'Fire risk assessment' }).expect(201)).body;
  return { mine, other, manager: manager!, helpdesk: helpdesk!, technician: technician!, outsider: outsider!, made };
}

const open = (path: string) => request(app.getHttpServer()).get(path);

describe('external document sharing', () => {
  it('shares the current file with an expiring link that can be withdrawn', async () => {
    const f = await fixture();
    const base = `/api/documents/${f.made.id}/shares`;
    // Nothing to share until there is a file.
    await f.manager.post(base).send({ recipient: 'Insurer' }).expect(422);
    await f.manager.put(`/api/documents/${f.made.id}/versions`).attach('file', pdf('first'), 'fra.pdf').expect(200);

    await f.manager.post(base).send({ recipient: '' }).expect(400);
    await f.manager.post(base).send({ recipient: 'Insurer', expiresInDays: 400 }).expect(400);
    const made = (await f.manager.post(base).send({ recipient: 'Insurer', expiresInDays: 3 }).expect(201)).body;
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(made.share).toMatchObject({ recipient: 'Insurer', state: 'active', downloadCount: 0 });

    // The list never shows the token, and only the hash is stored.
    const listed = (await f.manager.get(base).expect(200)).body;
    expect(JSON.stringify(listed)).not.toContain(made.token);
    const [row] = await owner.documentShare.findMany({ where: { id: made.share.id } });
    expect(row?.tokenHash).not.toBe(made.token);

    // Anyone with the link, no session, sees the details and gets the file.
    const view = (await open(`/api/shared-documents/${made.token}`).expect(200)).body;
    expect(view).toMatchObject({ title: 'Fire risk assessment', filename: 'fra.pdf', mediaType: 'application/pdf' });
    const file = await open(`/api/shared-documents/${made.token}/file`).expect(200);
    expect(file.body.toString()).toContain('first');
    expect(file.headers['content-disposition']).toMatch(/^attachment;/);
    expect(file.headers['cache-control']).toMatch(/no-store/);
    expect(file.headers['content-security-policy']).toMatch(/sandbox/);

    // A newer version is what the link serves, and the download is counted.
    await f.manager.put(`/api/documents/${f.made.id}/versions`).attach('file', pdf('second'), 'fra-v2.pdf').expect(200);
    const newer = await open(`/api/shared-documents/${made.token}/file`).expect(200);
    expect(newer.body.toString()).toContain('second');
    const after = (await f.manager.get(base).expect(200)).body;
    expect(after[0]).toMatchObject({ downloadCount: 2, state: 'active' });
    expect(after[0].lastDownloadAt).not.toBeNull();

    // Guessed or malformed links find nothing.
    await open('/api/shared-documents/short').expect(404);
    await open(`/api/shared-documents/${'a'.repeat(43)}`).expect(404);
    await open(`/api/shared-documents/${'a'.repeat(43)}/file`).expect(404);

    // Withdrawing stops it at once, and doing it again is harmless.
    await f.manager.delete(`${base}/${made.share.id}`).expect(200);
    const again = (await f.manager.delete(`${base}/${made.share.id}`).expect(200)).body;
    expect(again[0].state).toBe('revoked');
    await open(`/api/shared-documents/${made.token}`).expect(410);
    await open(`/api/shared-documents/${made.token}/file`).expect(410);

    // Links stop when they run out, when the document is archived and when the plan loses documents.
    const second = (await f.manager.post(base).send({ recipient: 'Auditor' }).expect(201)).body;
    await owner.documentShare.update({
      where: { id: second.share.id },
      data: { expiresAt: new Date(Date.now() - 1_000), createdAt: new Date(Date.now() - 86_400_000) },
    });
    await open(`/api/shared-documents/${second.token}`).expect(410);
    const third = (await f.manager.post(base).send({ recipient: 'Landlord' }).expect(201)).body;
    await open(`/api/shared-documents/${third.token}`).expect(200);
    await owner.document.update({ where: { id: f.made.id }, data: { status: 'archived' } });
    await open(`/api/shared-documents/${third.token}`).expect(404);
    await f.manager.post(base).send({ recipient: 'Nobody' }).expect(422);

    // Both the creation and the withdrawal are in the audit trail, without the token.
    const events = await owner.auditEvent.findMany({
      where: { tenantId: f.mine.tenant.id, action: { in: ['document.share_add', 'document.share_revoke'] } },
    });
    expect(events.map((e) => e.action).sort()).toEqual([
      'document.share_add',
      'document.share_add',
      'document.share_add',
      'document.share_revoke',
    ]);
    expect(JSON.stringify(events)).not.toContain(made.token);
  });

  it('limits who can share and keeps organisations apart', async () => {
    const f = await fixture();
    await f.manager.put(`/api/documents/${f.made.id}/versions`).attach('file', pdf('x'), 'x.pdf').expect(200);
    const base = `/api/documents/${f.made.id}/shares`;
    const made = (await f.manager.post(base).send({ recipient: 'Insurer' }).expect(201)).body;
    const share = made.share.id;

    // Reading the library is not enough, and a technician has no access at all.
    await f.helpdesk.get(base).expect(403);
    await f.helpdesk.post(base).send({ recipient: 'x' }).expect(403);
    await f.helpdesk.delete(`${base}/${share}`).expect(403);
    await f.technician.get(base).expect(403);
    await f.technician.post(base).send({ recipient: 'x' }).expect(403);
    await f.technician.delete(`${base}/${share}`).expect(403);

    // Another organisation cannot see, make or withdraw links on this document.
    await f.outsider.get(base).expect(404);
    await f.outsider.post(base).send({ recipient: 'x' }).expect(404);
    await f.outsider.delete(`${base}/${share}`).expect(404);
    expect((await f.manager.get(base).expect(200)).body[0].state).toBe('active');

    // The link is the only key, and another organisation's session does not matter to it.
    await open(`/api/shared-documents/${made.token}`).expect(200);
    const rows = await withTenant(db, f.other.tenant.id, (tx) => tx.documentShare.count());
    expect(rows).toBe(0);

    // A suspended organisation's links stop.
    await owner.tenant.update({ where: { id: f.mine.tenant.id }, data: { status: 'suspended' } });
    await open(`/api/shared-documents/${made.token}`).expect(404);
    await open(`/api/shared-documents/${made.token}/file`).expect(404);
  });

  it('caps the live links on one document', async () => {
    const f = await fixture();
    await f.manager.put(`/api/documents/${f.made.id}/versions`).attach('file', pdf('x'), 'x.pdf').expect(200);
    const base = `/api/documents/${f.made.id}/shares`;
    for (let i = 0; i < 20; i += 1)
      await f.manager
        .post(base)
        .send({ recipient: `Person ${i}` })
        .expect(201);
    await f.manager.post(base).send({ recipient: 'One too many' }).expect(422);
  });

  it('keeps live links listed however much withdrawn history there is', async () => {
    const f = await fixture();
    await f.manager.put(`/api/documents/${f.made.id}/versions`).attach('file', pdf('x'), 'x.pdf').expect(200);
    const base = `/api/documents/${f.made.id}/shares`;
    const live = (await f.manager.post(base).send({ recipient: 'Still live' }).expect(201)).body;
    const past = new Date(Date.now() - 86_400_000);
    await owner.documentShare.createMany({
      data: Array.from({ length: 105 }, (_, i) => ({
        tenantId: f.mine.tenant.id,
        documentId: f.made.id,
        recipient: `Old ${i}`,
        tokenHash: `old-${f.made.id}-${i}`,
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: past,
        createdAt: new Date(Date.now() + 1_000 + i),
      })),
    });
    const listed = (await f.manager.get(base).expect(200)).body;
    expect(listed.map((share: { id: string }) => share.id)).toContain(live.share.id);
    expect(listed).toHaveLength(101);
  });
});

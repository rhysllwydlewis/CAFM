import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

type Agent = ReturnType<typeof request.agent>;
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`);

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const accounts = {
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    second: await createTestAccount(db, [mine.tenant.id], undefined, 'compliance'),
    helpdesk: await createTestAccount(db, [mine.tenant.id], undefined, 'helpdesk'),
    technician: await createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'fm_manager'),
  };
  const [manager, second, helpdesk, technician, outsider] = await Promise.all(
    Object.values(accounts).map(async ({ email, password }) => (await signIn(app, email, password)).agent as Agent),
  );
  return {
    mine,
    other,
    manager: manager!,
    second: second!,
    helpdesk: helpdesk!,
    technician: technician!,
    outsider: outsider!,
  };
}

describe('document library', () => {
  it('keeps types, folders, documents, versions and links, and enforces the rules of a type', async () => {
    const f = await fixture();
    try {
      const folder = (await f.manager.post('/api/documents/folders').send({ name: 'Gas safety' }).expect(201)).body;
      await f.manager.post('/api/documents/folders').send({ name: 'gas safety' }).expect(422);
      const type = (
        await f.manager
          .post('/api/documents/types')
          .send({ key: 'gas_cert', name: 'Gas certificate', requireExpiry: true, requiredFields: ['reference'] })
          .expect(201)
      ).body;
      // The type's rules are enforced.
      const incomplete = await f.manager
        .post('/api/documents')
        .send({ title: 'Boiler house CP12', typeId: type.id, folderId: folder.id })
        .expect(422);
      expect(JSON.stringify(incomplete.body)).toMatch(/Reference is needed/);
      expect(JSON.stringify(incomplete.body)).toMatch(/expiry date is needed/);
      const made = (
        await f.manager
          .post('/api/documents')
          .send({
            title: 'Boiler house CP12',
            typeId: type.id,
            folderId: folder.id,
            reference: 'CP12-1',
            expiresOn: '2020-01-01',
          })
          .expect(201)
      ).body;
      expect(made.expiry).toBe('overdue');
      expect(made.versions).toEqual([]);

      // Versions are numbered and keep their files.
      const one = (
        await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('one'), 'cp12.pdf').expect(200)
      ).body;
      expect(one.versions.map((v: { number: number }) => v.number)).toEqual([1]);
      const two = (
        await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('two'), 'cp12-v2.pdf').expect(200)
      ).body;
      expect(two.versions.map((v: { number: number }) => v.number)).toEqual([2, 1]);
      expect(two.currentFilename).toBe('cp12-v2.pdf');
      const file = await f.helpdesk.get(`/api/documents/${made.id}/versions/${two.versions[1].id}/file`).expect(200);
      expect(file.body.toString()).toContain('one');
      await f.manager
        .put(`/api/documents/${made.id}/versions`)
        .attach('file', Buffer.from('not a pdf'), 'x.pdf')
        .expect(415);

      // Check-out locks the document against other people's changes.
      await f.manager.post(`/api/documents/${made.id}/check-out`).send({}).expect(201);
      await f.second.post(`/api/documents/${made.id}/check-out`).send({}).expect(422);
      await f.second.put(`/api/documents/${made.id}/versions`).attach('file', pdf('three'), 'cp12-v3.pdf').expect(422);
      const detail = (await f.helpdesk.get(`/api/documents/${made.id}`).expect(200)).body;
      expect(detail.checkedOutByName).toBeTruthy();
      await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('three'), 'cp12-v3.pdf').expect(200);
      // Uploading an earlier revision again makes it current again, and uploading the current one again is a replay.
      const restored = (
        await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('one'), 'cp12.pdf').expect(200)
      ).body;
      expect(restored.versions.map((v: { number: number }) => v.number)).toEqual([4, 3, 2, 1]);
      const replayed = (
        await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('one'), 'cp12.pdf').expect(200)
      ).body;
      expect(replayed.versions).toHaveLength(4);
      await f.second.post(`/api/documents/${made.id}/check-in`).send({}).expect(201);
      const released = (await f.manager.get(`/api/documents/${made.id}`).expect(200)).body;
      expect(released.checkedOutById).toBeNull();

      // Change with a version check, then archive.
      await f.manager
        .put(`/api/documents/${made.id}`)
        .send({
          title: 'CP12 boiler house',
          typeId: type.id,
          folderId: folder.id,
          reference: 'CP12-1',
          expiresOn: '2099-01-01',
          version: 1,
        })
        .expect(409);
      const changed = (
        await f.manager
          .put(`/api/documents/${made.id}`)
          .send({
            title: 'CP12 boiler house',
            typeId: type.id,
            folderId: folder.id,
            reference: 'CP12-1',
            expiresOn: '2099-01-01',
            version: released.version,
          })
          .expect(200)
      ).body;
      expect(changed.expiry).toBe('ok');

      // Links to records.
      const site = (
        await f.manager.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
      ).body;
      const linked = (
        await f.manager
          .post(`/api/documents/${made.id}/links`)
          .send({ recordType: 'location', recordId: site.id })
          .expect(201)
      ).body;
      expect(linked.links).toHaveLength(1);
      expect(linked.links[0].label).toBe('Main site');
      await f.manager
        .post(`/api/documents/${made.id}/links`)
        .send({ recordType: 'location', recordId: site.id })
        .expect(201);
      expect((await f.manager.get(`/api/documents/${made.id}`).expect(200)).body.links).toHaveLength(1);
      const forSite = (await f.helpdesk.get(`/api/documents/for/location/${site.id}`).expect(200)).body;
      expect(forSite.map((d: { id: string }) => d.id)).toEqual([made.id]);
      await f.manager.delete(`/api/documents/${made.id}/links/${linked.links[0].id}`).expect(200);

      // A folder with documents can't be removed.
      await f.manager.delete(`/api/documents/folders/${folder.id}`).expect(422);

      const archived = (
        await f.manager
          .put(`/api/documents/${made.id}`)
          .send({
            title: 'CP12 boiler house',
            typeId: type.id,
            folderId: folder.id,
            reference: 'CP12-1',
            expiresOn: '2099-01-01',
            version: changed.version,
            status: 'archived',
          })
          .expect(200)
      ).body;
      expect(archived.status).toBe('archived');
      expect((await f.manager.get('/api/documents').expect(200)).body).toEqual([]);
      expect((await f.manager.get('/api/documents?status=archived').expect(200)).body).toHaveLength(1);

      // Searching and "due soon" together narrow the list rather than replacing each other.
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      await f.manager
        .post('/api/documents')
        .send({ title: 'Fire alarm certificate', typeId: type.id, reference: 'FA-1', expiresOn: tomorrow })
        .expect(201);
      expect((await f.manager.get('/api/documents?q=boiler&due=1').expect(200)).body).toEqual([]);
      expect((await f.manager.get('/api/documents?q=fire&due=1').expect(200)).body).toHaveLength(1);
      await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('four'), 'x.pdf').expect(422);

      const audit = await db.auditEvent
        .findMany({ where: { tenantId: f.mine.tenant.id, entityType: 'document' } })
        .catch(() => []);
      void audit;
    } finally {
      await f.mine.cleanup();
      await f.other.cleanup();
    }
  });

  it('checks permissions and keeps organisations apart', async () => {
    const f = await fixture();
    try {
      const folder = (await f.manager.post('/api/documents/folders').send({ name: 'Private' }).expect(201)).body;
      const made = (await f.manager.post('/api/documents').send({ title: 'Ours', folderId: folder.id }).expect(201))
        .body;
      const type = (await f.manager.post('/api/documents/types').send({ key: 'ours', name: 'Ours' }).expect(201)).body;
      await f.manager.put(`/api/documents/${made.id}/versions`).attach('file', pdf('ours'), 'ours.pdf').expect(200);
      const detail = (await f.manager.get(`/api/documents/${made.id}`).expect(200)).body;
      const versionId = detail.versions[0].id;

      // People who may read but not manage.
      await f.helpdesk.get('/api/documents').expect(200);
      await f.helpdesk.post('/api/documents').send({ title: 'No' }).expect(403);
      await f.helpdesk.post('/api/documents/folders').send({ name: 'No' }).expect(403);
      await f.helpdesk.post('/api/documents/types').send({ key: 'no', name: 'No' }).expect(403);
      await f.helpdesk.put(`/api/documents/${made.id}`).send({ title: 'No', version: 1 }).expect(403);
      await f.helpdesk.post(`/api/documents/${made.id}/check-out`).send({}).expect(403);
      await f.helpdesk.put(`/api/documents/${made.id}/versions`).attach('file', pdf('x'), 'x.pdf').expect(403);
      await f.helpdesk
        .post(`/api/documents/${made.id}/links`)
        .send({ recordType: 'location', recordId: folder.id })
        .expect(403);
      // A technician has no access to the library at all.
      await f.technician.get('/api/documents').expect(403);
      await f.technician.get(`/api/documents/${made.id}/versions/${versionId}/file`).expect(403);
      await f.technician.get(`/api/documents/${made.id}/versions/${versionId}/preview`).expect(403);

      // A PDF previews in place; the download stays an attachment.
      const shown = await f.helpdesk.get(`/api/documents/${made.id}/versions/${versionId}/preview`).expect(200);
      expect(shown.headers['content-disposition']).toMatch(/^inline;/);
      expect(shown.headers['content-type']).toMatch(/application\/pdf/);
      expect(shown.headers['x-content-type-options']).toBe('nosniff');
      const saved = await f.helpdesk.get(`/api/documents/${made.id}/versions/${versionId}/file`).expect(200);
      expect(saved.headers['content-disposition']).toMatch(/^attachment;/);

      // Another organisation sees and changes nothing.
      expect((await f.outsider.get('/api/documents').expect(200)).body).toEqual([]);
      expect((await f.outsider.get('/api/documents/folders').expect(200)).body).toEqual([]);
      expect((await f.outsider.get('/api/documents/types').expect(200)).body).toEqual([]);
      await f.outsider.get(`/api/documents/${made.id}`).expect(404);
      await f.outsider.get(`/api/documents/${made.id}/versions/${versionId}/file`).expect(404);
      await f.outsider.get(`/api/documents/${made.id}/versions/${versionId}/preview`).expect(404);
      await f.outsider.put(`/api/documents/${made.id}`).send({ title: 'Mine now', version: 1 }).expect(404);
      await f.outsider.put(`/api/documents/types/${type.id}`).send({ name: 'Mine', version: 1 }).expect(404);
      await f.outsider.post(`/api/documents/${made.id}/check-out`).send({}).expect(404);
      await f.outsider.post(`/api/documents/${made.id}/check-in`).send({}).expect(404);
      await f.outsider.put(`/api/documents/${made.id}/versions`).attach('file', pdf('x'), 'x.pdf').expect(404);
      await f.outsider.put(`/api/documents/${made.id}/versions/${versionId}`).send({ note: 'x' }).expect(404);
      await f.outsider
        .post(`/api/documents/${made.id}/links`)
        .send({ recordType: 'location', recordId: folder.id })
        .expect(404);
      await f.outsider.delete(`/api/documents/folders/${folder.id}`).expect(404);
      await f.outsider.post('/api/documents').send({ title: 'Planted', folderId: folder.id }).expect(404);
      await f.outsider.post('/api/documents').send({ title: 'Planted', typeId: type.id }).expect(404);
      await f.outsider.post('/api/documents/folders').send({ name: 'Planted', parentId: folder.id }).expect(404);
      const unchanged = (await f.manager.get(`/api/documents/${made.id}`).expect(200)).body;
      expect(unchanged.title).toBe('Ours');
    } finally {
      await f.mine.cleanup();
      await f.other.cleanup();
    }
  });
});

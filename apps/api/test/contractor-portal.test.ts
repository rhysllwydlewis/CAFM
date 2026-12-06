import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const portal = '/api/contractor-portal';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
  await owner.$disconnect();
});

async function fixture() {
  const mine = await createTestTenant(db, 'professional');
  const other = await createTestTenant(db, 'professional');
  const accounts = {
    manager: await createTestAccount(db, [mine.tenant.id], undefined, 'fm_manager'),
    sparks: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    gas: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    loose: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'contractor'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent;
  const [manager, sparks, gas, loose, outsider] = await Promise.all(Object.values(accounts).map(logIn));
  const site = (
    await manager!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  const company = async (name: string, membership?: string) => {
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
    if (membership)
      await manager!
        .put(`/api/contractors/${made.id}/users`)
        .send({ membershipIds: [membership] })
        .expect(200);
    return made.id as string;
  };
  const sparksCo = await company('Sparks Electrical Ltd', accounts.sparks.memberships[0]);
  const gasCo = await company('Severn Gas Services', accounts.gas.memberships[0]);
  /** Raises a job and sends it to a company from the directory. */
  const job = async (companyId: string, locationId: string = site.id) => {
    const made = (
      await manager!
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Replace pump seal',
          description: 'Pump in the plant room is weeping.',
          locationId,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body;
    await manager!
      .post(`/api/work-orders/${made.id}/contractor`)
      .send({ version: made.version, contractorId: companyId })
      .expect(201);
    return made.id as string;
  };
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
    for (const account of Object.values(accounts)) await account.cleanup().catch(() => undefined);
  };
  return {
    tenant: mine.tenant,
    tenantId: mine.tenant.id,
    siteId: site.id as string,
    manager: manager!,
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

describe('contractor portal', () => {
  it('shows a company only its own jobs, and refuses everyone else', async () => {
    const f = await fixture();
    try {
      const mine = await f.job(f.sparksCo);
      const theirs = await f.job(f.gasCo);
      const seen = (await f.sparks.get(portal).expect(200)).body;
      expect(seen.company).toMatchObject({ name: 'Sparks Electrical Ltd', number: 'CTR-0001' });
      expect(seen.jobs.map((job: { id: string }) => job.id)).toEqual([mine]);
      expect(seen.counts).toMatchObject({ new: 1, accepted: 0, completed: 0 });
      expect(seen.jobs[0]).toMatchObject({ tab: 'new', canRespond: true, site: 'Main site' });
      expect((await f.gas.get(portal).expect(200)).body.jobs.map((job: { id: string }) => job.id)).toEqual([theirs]);
      // A contractor account that isn't with a company, a member of staff and another organisation get nothing.
      await f.loose.get(portal).expect(403);
      await f.manager.get(portal).expect(403);
      await f.outsider.get(portal).expect(403);
      await request(app.getHttpServer()).get(portal).expect(401);
    } finally {
      await f.cleanup();
    }
  });

  it('names the site a job is at, and where in it, with the access notes of both', async () => {
    const f = await fixture();
    try {
      await f.manager
        .patch(`/api/locations/${f.siteId}`)
        .send({ version: 1, restrictedAccess: 'Report to the lodge.' })
        .expect(200);
      const gate = (
        await f.manager
          .post('/api/locations')
          .send({
            code: 'PLANT',
            name: 'Plant room B1',
            kind: 'space',
            parentId: f.siteId,
            restrictedAccess: 'Key from facilities.',
          })
          .expect(201)
      ).body;
      const inRoom = await f.job(f.sparksCo, gate.id);
      const atSite = await f.job(f.sparksCo);
      const jobs = (await f.sparks.get(portal).expect(200)).body.jobs as {
        id: string;
        site: string;
        place: string | null;
        access: string | null;
      }[];
      expect(jobs.find((job) => job.id === inRoom)).toMatchObject({
        site: 'Main site',
        place: 'Plant room B1',
        access: 'Report to the lodge. Key from facilities.',
      });
      expect(jobs.find((job) => job.id === atSite)).toMatchObject({
        site: 'Main site',
        place: null,
        access: 'Report to the lodge.',
      });
    } finally {
      await f.cleanup();
    }
  });

  it('gives nothing to a tenant that has work orders switched off', async () => {
    const f = await fixture();
    try {
      const jobId = await f.job(f.sparksCo);
      await f.sparks.get(portal).expect(200);
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
      const photo = (
        await f.sparks
          .put(`${portal}/jobs/${jobId}/photos?phase=before`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' })
          .expect(200)
      ).body;
      await f.sparks.get(`${portal}/jobs/${jobId}/photos/${photo.id}`).expect(200);
      await owner.tenantEntitlement.create({ data: { tenantId: f.tenantId, feature: 'work_orders', enabled: false } });
      await f.sparks.get(portal).expect(403);
      await f.sparks.get(`${portal}/jobs/${jobId}/photos/${photo.id}`).expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('accepts a job, moves it on and records who did it', async () => {
    const f = await fixture();
    try {
      const id = await f.job(f.sparksCo);
      await f.sparks.post(`${portal}/jobs/${id}/accept`).send({}).expect(201);
      let job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job).toMatchObject({ status: 'accepted', tab: 'accepted', canRespond: false });
      // It can't be accepted twice, nor jumped to a status that isn't next.
      await f.sparks.post(`${portal}/jobs/${id}/accept`).send({}).expect(422);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'completed' }).expect(422);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'on_site' }).expect(201);
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'completed' }).expect(201);
      job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job).toMatchObject({ status: 'completed', tab: 'completed' });
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'paused' }).expect(400);
      const events = await owner.auditEvent.findMany({
        where: { entityId: id, action: 'work_order.status' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(events.at(-1)?.changes).toMatchObject({ via: 'contractor_portal', after: { status: 'completed' } });
    } finally {
      await f.cleanup();
    }
  });

  it('pauses an accepted job with a reason, and resumes it', async () => {
    const f = await fixture();
    try {
      const id = await f.job(f.sparksCo);
      await f.sparks.post(`${portal}/jobs/${id}/accept`).send({}).expect(201);
      let job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job.nextStatuses).toContain('paused');
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'paused' }).expect(400);
      await f.sparks
        .post(`${portal}/jobs/${id}/status`)
        .send({ status: 'paused', pauseReason: 'awaiting_parts' })
        .expect(201);
      job = (await f.sparks.get(portal).expect(200)).body.jobs[0];
      expect(job).toMatchObject({ status: 'paused', tab: 'awaiting', pauseReason: 'awaiting_parts' });
      await f.sparks.post(`${portal}/jobs/${id}/status`).send({ status: 'on_site' }).expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('never hides a job that is still to do behind finished ones, and counts every finished job', async () => {
    const f = await fixture();
    try {
      const finished: string[] = [];
      for (let i = 0; i < 52; i += 1) finished.push(await f.job(f.sparksCo));
      await owner.workOrder.updateMany({ where: { id: { in: finished } }, data: { status: 'completed' } });
      const waiting = await f.job(f.sparksCo);
      const seen = (await f.sparks.get(portal).expect(200)).body;
      expect(seen.counts).toMatchObject({ new: 1, completed: 52 });
      expect(seen.jobs.filter((job: { tab: string }) => job.tab === 'completed')).toHaveLength(50);
      expect(
        seen.jobs.filter((job: { tab: string }) => job.tab === 'new').map((job: { id: string }) => job.id),
      ).toEqual([waiting]);
    } finally {
      await f.cleanup();
    }
  });

  it('declines a new job with a reason and puts it back with the team', async () => {
    const f = await fixture();
    try {
      const id = await f.job(f.sparksCo);
      await f.sparks.post(`${portal}/jobs/${id}/decline`).send({}).expect(400);
      await f.sparks.post(`${portal}/jobs/${id}/decline`).send({ reason: 'No one free this week' }).expect(201);
      const row = await owner.workOrder.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: 'logged', contractorId: null });
      expect(await owner.workOrderContractor.count({ where: { workOrderId: id, revokedAt: null } })).toBe(0);
      expect((await f.sparks.get(portal).expect(200)).body.jobs).toHaveLength(0);
      const entries = await owner.workOrderEntry.findMany({ where: { workOrderId: id, kind: 'assignment' } });
      expect(entries.map(({ body }) => body)).toContain('Sparks Electrical Ltd declined: No one free this week');
      expect(
        await owner.notification.count({ where: { workOrderId: id, title: { contains: 'declined' } } }),
      ).toBeGreaterThan(0);
      // Once a job is started it can no longer be declined.
      const started = await f.job(f.sparksCo);
      await f.sparks.post(`${portal}/jobs/${started}/status`).send({ status: 'on_site' }).expect(201);
      await f.sparks.post(`${portal}/jobs/${started}/decline`).send({ reason: 'Changed my mind' }).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('never lets one company act on another company’s job, or another organisation’s', async () => {
    const f = await fixture();
    try {
      const theirs = await f.job(f.gasCo);
      await f.sparks.post(`${portal}/jobs/${theirs}/accept`).send({}).expect(404);
      await f.sparks.post(`${portal}/jobs/${theirs}/status`).send({ status: 'on_site' }).expect(404);
      await f.sparks.post(`${portal}/jobs/${theirs}/decline`).send({ reason: 'x' }).expect(404);
      await f.outsider.post(`${portal}/jobs/${theirs}/accept`).send({}).expect(403);
      await f.manager.post(`${portal}/jobs/${theirs}/accept`).send({}).expect(403);
      await f.sparks.post(`${portal}/jobs/${randomUUID()}/accept`).send({}).expect(404);
      expect(await owner.workOrder.findUniqueOrThrow({ where: { id: theirs } })).toMatchObject({ status: 'assigned' });
    } finally {
      await f.cleanup();
    }
  });

  it('lists documents that are running out or have run out', async () => {
    const f = await fixture();
    try {
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
      await f.manager
        .post(`/api/contractors/${f.sparksCo}/documents`)
        .send({ typeKey: 'niceic', issuedOn: day(-300), expiresOn: day(20), reference: 'N-1' })
        .expect(201);
      const seen = (await f.sparks.get(portal).expect(200)).body;
      expect(seen.notices).toHaveLength(1);
      expect(seen.notices[0]).toMatchObject({ status: 'expiring', expiresOn: day(20) });
      expect((await f.gas.get(portal).expect(200)).body.notices).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });
  it('sends a certificate to staff, who must accept it before it counts', async () => {
    const f = await fixture();
    try {
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
      await owner.contractor.update({
        where: { id: f.sparksCo },
        data: { requiredDocuments: ['public_liability'], status: 'suspended', suspendedReason: 'insurance' },
      });
      const detail = { typeKey: 'public_liability', issuedOn: day(-10), expiresOn: day(300), coverMinor: 500_000_000 };
      await f.sparks
        .post(`${portal}/documents`)
        .send({ ...detail, extra: 1 })
        .expect(400);
      const sent = (await f.sparks.post(`${portal}/documents`).send(detail).expect(201)).body;
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
      const files = `${portal}/documents/${sent.id}/attachments`;
      await f.sparks.put(files).attach('file', pdf, { filename: 'pl.pdf', contentType: 'application/pdf' }).expect(200);
      const seen = (await f.sparks.get(portal).expect(200)).body;
      expect(seen.submitted).toEqual([expect.objectContaining({ id: sent.id, fileCount: 1, expiresOn: day(300) })]);
      expect(seen.notices).toEqual([]);
      // Staff are told, and an unrelated change that rechecks the company does not count the certificate yet.
      expect(await owner.notification.count({ where: { tenantId: f.tenantId, title: { contains: 'sent a' } } })).toBe(
        1,
      );
      await f.manager
        .post(`/api/contractors/${f.sparksCo}/documents`)
        .send({ typeKey: 'chas', expiresOn: day(100) })
        .expect(201);
      expect(await owner.contractor.findUniqueOrThrow({ where: { id: f.sparksCo } })).toMatchObject({
        status: 'suspended',
      });
      const staff = (await f.manager.get(`/api/contractors/${f.sparksCo}`).expect(200)).body;
      expect(staff.documents.find((d: { id: string }) => d.id === sent.id)).toMatchObject({
        pendingCheck: true,
        coverMinor: null,
      });
      // Staff accept it: it counts, and the company is reinstated.
      await f.sparks.post(`/api/contractors/${f.sparksCo}/documents/${sent.id}/accept`).send({}).expect(403);
      await f.manager.post(`/api/contractors/${f.sparksCo}/documents/${sent.id}/accept`).send({}).expect(201);
      await f.manager.post(`/api/contractors/${f.sparksCo}/documents/${sent.id}/accept`).send({}).expect(409);
      expect(await owner.contractor.findUniqueOrThrow({ where: { id: f.sparksCo } })).toMatchObject({
        status: 'approved',
      });
      expect((await f.sparks.get(portal).expect(200)).body.submitted).toEqual([]);
      // An accepted document's scan is no longer the contractor's to change.
      await f.sparks
        .put(files)
        .attach('file', pdf, { filename: 'two.pdf', contentType: 'application/pdf' })
        .expect(422);
      const actions = (await owner.auditEvent.findMany({ where: { tenantId: f.tenantId } })).map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['contractor.document_submit', 'contractor.document_accept']));
    } finally {
      await f.cleanup();
    }
  });

  it('keeps one company, one organisation and staff out of another company’s certificates', async () => {
    const f = await fixture();
    try {
      const detail = { typeKey: 'chas', expiresOn: '2031-01-01' };
      const sent = (await f.sparks.post(`${portal}/documents`).send(detail).expect(201)).body;
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
      const upload = (agent: typeof f.gas) =>
        agent
          .put(`${portal}/documents/${sent.id}/attachments`)
          .attach('file', pdf, { filename: 'a.pdf', contentType: 'application/pdf' });
      await upload(f.gas).expect(404);
      await upload(f.outsider).expect(404);
      await upload(f.loose).expect(404);
      await upload(f.manager).expect(404);
      await f.gas.post(`${portal}/documents`).send({ typeKey: 'other' }).expect(400);
      await f.outsider.post(`${portal}/documents`).send(detail).expect(403);
      await f.manager.post(`${portal}/documents`).send(detail).expect(403);
      expect((await f.gas.get(portal).expect(200)).body.submitted).toEqual([]);
      expect(await owner.contractorDocument.count({ where: { contractorId: f.gasCo } })).toBe(0);
    } finally {
      await f.cleanup();
    }
  });
  it('lets a company photograph its own jobs, and no one else', async () => {
    const f = await fixture();
    try {
      const mine = await f.job(f.sparksCo);
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
      const photos = `${portal}/jobs/${mine}/photos`;
      const add = (agent: typeof f.gas, url = photos, phase = 'before') =>
        agent
          .put(`${url}?phase=${phase}&caption=Pump`)
          .attach('file', png, { filename: 'a.png', contentType: 'image/png' });
      await f.sparks.post(`${portal}/jobs/${mine}/accept`).send({}).expect(201);
      const saved = (await add(f.sparks).expect(200)).body;
      expect(saved).toMatchObject({ phase: 'before', caption: 'Pump' });
      expect((await f.sparks.get(photos).expect(200)).body).toEqual([expect.objectContaining({ id: saved.id })]);
      const file = await f.sparks.get(`${photos}/${saved.id}`).expect(200);
      expect(file.headers['content-type']).toBe('image/png');
      // Staff see the same photo on the job.
      expect((await f.manager.get(`/api/work-orders/${mine}/photos`).expect(200)).body).toHaveLength(1);
      // Another company, another organisation, a contractor with no company and staff are all turned away.
      for (const agent of [f.gas, f.outsider, f.loose, f.manager]) await add(agent).expect(404);
      await f.gas.get(photos).expect(404);
      await f.gas.get(`${photos}/${saved.id}`).expect(404);
      await f.outsider.get(photos).expect(403);
      await f.sparks.put(`${photos}?phase=sideways`).attach('file', png, { filename: 'a.png' }).expect(400);
      await f.sparks
        .put(`${photos}?phase=after`)
        .attach('file', Buffer.from('not a photo'), { filename: 'a.txt' })
        .expect(415);
      expect(await owner.recordAttachment.count({ where: { workOrderId: mine } })).toBe(1);
      // Other files kept on the job (a signature's drawing, say) are not photos, so the portal can't fetch them.
      const other = await owner.recordAttachment.create({
        data: {
          tenantId: f.tenantId,
          workOrderId: mine,
          filename: 'sig.png',
          mediaType: 'image/png',
          byteLength: png.length,
          checksum: 'x',
        },
      });
      await f.sparks.get(`${photos}/${other.id}`).expect(404);
      await owner.recordAttachment.delete({ where: { id: other.id } });
      // A finished job takes no new photos.
      await owner.workOrder.update({ where: { id: mine }, data: { status: 'closed' } });
      await add(f.sparks, photos, 'after').expect(422);
      const actions = (await owner.auditEvent.findMany({ where: { tenantId: f.tenantId } })).map((e) => e.action);
      expect(actions).toContain('attachment.upload');
    } finally {
      await f.cleanup();
    }
  });
});

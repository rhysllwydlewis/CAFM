import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, seedCompliance } from '@fmstead/db';
import { COMPLIANCE_UK_LIBRARY, addDays, localDate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const today = localDate(new Date(), 'Europe/London');
const types = '/api/compliance/types';
const requirements = '/api/compliance/requirements';
const remedials = '/api/compliance/remedials';

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

async function fixture(plan = 'starter') {
  const mine = await createTestTenant(db, plan);
  const other = await createTestTenant(db, plan);
  const [admin, officer, auditor, reporter, outsider] = await Promise.all([
    createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    createTestAccount(db, [mine.tenant.id], undefined, 'compliance'),
    createTestAccount(db, [mine.tenant.id], undefined, 'auditor'),
    createTestAccount(db, [mine.tenant.id], undefined, 'requester'),
    createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  ]);
  const logIn = async (a: { email: string; password: string }) => (await signIn(app, a.email, a.password)).agent;
  const [adminA, officerA, auditorA, reporterA, outsiderA] = await Promise.all(
    [admin, officer, auditor, reporter, outsider].map(logIn),
  );
  const site = (
    await adminA!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  const theirSite = (
    await outsiderA!.post('/api/locations').send({ code: 'THEIRS', name: 'Their site', kind: 'site' }).expect(201)
  ).body;
  const cleanup = async () => {
    await mine.cleanup();
    await other.cleanup();
  };
  return {
    adminA: adminA!,
    officerA: officerA!,
    auditorA: auditorA!,
    reporterA: reporterA!,
    outsiderA: outsiderA!,
    site,
    theirSite,
    admin,
    cleanup,
  };
}

const typeBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Gas safety',
  discipline: 'Gas',
  legislation: 'Gas Safety (Installation and Use) Regulations 1998',
  jurisdictions: [],
  appliesTo: 'location',
  frequencyMonths: 12,
  warnDays: 60,
  resultScheme: 'pass_fail',
  ...overrides,
});

describe('compliance register', () => {
  it('builds a requirement from a type and works out its status from the certificate', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      const req = (
        await f.officerA
          .post(requirements)
          .send({ typeId: type.id, locationId: f.site.id, firstDueOn: addDays(today, 90) })
          .expect(201)
      ).body;
      expect(req.status).toBe('due_soon');
      expect(req.statusReason).toBe('no_certificate');

      const issued = (
        await f.officerA
          .post(`${requirements}/${req.id}/certificates`)
          .send({ issuedOn: today, result: 'pass', reference: 'GS-1' })
          .expect(201)
      ).body;
      // Twelve months from issue, so well outside the 60-day warning.
      expect(issued.status).toBe('compliant');
      expect(issued.latestCertificate.reference).toBe('GS-1');

      const expired = (
        await f.officerA
          .post(`${requirements}/${req.id}/certificates`)
          .send({ issuedOn: addDays(today, -400), expiresOn: addDays(today, -35), result: 'pass' })
          .expect(201)
      ).body;
      // The newest certificate by issue date still governs: the one issued today.
      expect(expired.status).toBe('compliant');
      expect(expired.certificates).toHaveLength(2);

      const failed = (
        await f.officerA
          .post(`${requirements}/${req.id}/certificates`)
          .send({ issuedOn: today, result: 'fail' })
          .expect(201)
      ).body;
      expect(failed.status).toBe('overdue');
      expect(failed.statusReason).toBe('failed');
    } finally {
      await f.cleanup();
    }
  });

  it('turns defects into remedial actions with severity-based due dates, and shows compliant with actions', async () => {
    const f = await fixture();
    try {
      const type = (
        await f.officerA
          .post(types)
          .send(typeBody({ name: 'EICR', discipline: 'Electrical', resultScheme: 'severity', frequencyMonths: 60 }))
          .expect(201)
      ).body;
      const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201))
        .body;
      const done = (
        await f.officerA
          .post(`${requirements}/${req.id}/certificates`)
          .send({
            issuedOn: today,
            result: 'satisfactory',
            remedials: [
              { title: 'Exposed conductor in plant room', severity: 'c1' },
              { title: 'Missing cover plate', severity: 'c3' },
            ],
          })
          .expect(201)
      ).body;
      expect(done.status).toBe('compliant_with_actions');
      expect(done.openRemedials).toBe(2);
      const c1 = done.remedials.find((r: { severity: string }) => r.severity === 'c1');
      const c3 = done.remedials.find((r: { severity: string }) => r.severity === 'c3');
      expect(c1.dueOn).toBe(today);
      expect(c3.dueOn).toBe(addDays(today, 180));

      const list = (await f.auditorA.get(`${remedials}?state=open`).expect(200)).body;
      expect(list).toHaveLength(2);
      expect(list[0].requirement.typeName).toBe('EICR');

      for (const r of done.remedials) {
        await f.officerA.put(`${remedials}/${r.id}`).send({ status: 'done', version: r.version }).expect(200);
      }
      const after = (await f.officerA.get(`${requirements}/${req.id}`).expect(200)).body;
      expect(after.status).toBe('compliant');
      expect((await f.officerA.get(`${remedials}?state=open`).expect(200)).body).toHaveLength(0);
      expect((await f.officerA.get(`${remedials}?state=closed`).expect(200)).body).toHaveLength(2);
    } finally {
      await f.cleanup();
    }
  });

  it('lists who can be made responsible: only this organisation, only people who can read compliance', async () => {
    const f = await fixture();
    try {
      const list = (await f.officerA.get(`${requirements}/responsible-options`).expect(200)).body as {
        id: string;
        name: string;
      }[];
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list.every((p) => typeof p.name === 'string')).toBe(true);
      const theirs = (await f.outsiderA.get(`${requirements}/responsible-options`).expect(200)).body as {
        id: string;
      }[];
      expect(theirs.some((p) => list.some((m) => m.id === p.id))).toBe(false);
      const person = list[0]!;
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      await f.officerA
        .post(requirements)
        .send({ typeId: type.id, locationId: f.site.id, responsibleId: person.id })
        .expect(201);
      await f.auditorA.get(`${requirements}/responsible-options`).expect(403);
      await f.reporterA.get(`${requirements}/responsible-options`).expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a result the type cannot record, a future certificate, duplicates and a missing reason', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201))
        .body;
      await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(409);
      await f.officerA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, result: 'satisfactory' })
        .expect(422);
      await f.officerA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: addDays(today, 30), result: 'pass' })
        .expect(422);
      await f.officerA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, expiresOn: addDays(today, -1), result: 'pass' })
        .expect(400);
      await f.officerA.put(`${requirements}/${req.id}`).send({ notApplicable: true, version: req.version }).expect(400);
      const na = (
        await f.officerA
          .put(`${requirements}/${req.id}`)
          .send({ notApplicable: true, notApplicableWhy: 'No gas on site', version: req.version })
          .expect(200)
      ).body;
      expect(na.status).toBe('not_applicable');
      await f.officerA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, result: 'pass' })
        .expect(422);
      await f.officerA
        .put(`${requirements}/${req.id}`)
        .send({ notApplicable: false, version: req.version })
        .expect(409);
    } finally {
      await f.cleanup();
    }
  });

  it('checks asset types against an asset at the same location', async () => {
    const f = await fixture();
    try {
      const type = (
        await f.officerA
          .post(types)
          .send(typeBody({ name: 'LOLER lift', appliesTo: 'asset', frequencyMonths: 6 }))
          .expect(201)
      ).body;
      const asset = (
        await f.adminA.post('/api/assets').send({ name: 'Passenger lift', locationId: f.site.id }).expect(201)
      ).body;
      await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(422);
      const other = (
        await f.adminA.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201)
      ).body;
      await f.officerA
        .post(requirements)
        .send({ typeId: type.id, locationId: other.id, assetId: asset.id })
        .expect(422);
      const ok = (
        await f.officerA
          .post(requirements)
          .send({ typeId: type.id, locationId: f.site.id, assetId: asset.id })
          .expect(201)
      ).body;
      expect(ok.asset.name).toBe('Passenger lift');
      const place = (
        await f.officerA
          .post(types)
          .send(typeBody({ name: 'Fire risk assessment', discipline: 'Fire' }))
          .expect(201)
      ).body;
      await f.officerA
        .post(requirements)
        .send({ typeId: place.id, locationId: f.site.id, assetId: asset.id })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses dates that are not real days instead of moving them', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      const base = { typeId: type.id, locationId: f.site.id };
      for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31']) {
        await f.officerA
          .post(requirements)
          .send({ ...base, firstDueOn: bad })
          .expect(400);
      }
      await f.officerA
        .post(requirements)
        .send({ ...base, firstDueOn: '2028-02-29' })
        .expect(201);
      await f.officerA.post(requirements).send({ typeId: type.id }).expect(400);
      const other = (
        await f.adminA.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201)
      ).body;
      const second = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: other.id }).expect(201))
        .body;
      const cert = `${requirements}/${second.id}/certificates`;
      await f.officerA.post(cert).send({ issuedOn: '2026-02-30', result: 'pass' }).expect(400);
      await f.officerA.post(cert).send({ issuedOn: '2026-02-01', expiresOn: '2026-13-01', result: 'pass' }).expect(400);
      await f.officerA
        .post(cert)
        .send({ issuedOn: today, result: 'pass', remedials: [{ title: 'x', severity: 'c3', dueOn: '2026-06-31' }] })
        .expect(400);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a malformed filter in the register list', async () => {
    const f = await fixture();
    try {
      await f.officerA.get(`${requirements}?locationId=not-an-id`).expect(400);
      await f.officerA.get(`${requirements}?typeId=1`).expect(400);
      await f.officerA.get(`${requirements}?status=sorted`).expect(422);
      await f.officerA.get(`${requirements}?locationId=${f.site.id}`).expect(200);
    } finally {
      await f.cleanup();
    }
  });

  it('moves an asset’s requirements with it when the asset moves to another place', async () => {
    const f = await fixture();
    try {
      const type = (
        await f.officerA
          .post(types)
          .send(typeBody({ name: 'LOLER lift', appliesTo: 'asset', frequencyMonths: 6 }))
          .expect(201)
      ).body;
      const asset = (await f.adminA.post('/api/assets').send({ name: 'Lift', locationId: f.site.id }).expect(201)).body;
      const annex = (
        await f.adminA.post('/api/locations').send({ code: 'ANNEX', name: 'Annex', kind: 'site' }).expect(201)
      ).body;
      const req = (
        await f.officerA
          .post(requirements)
          .send({ typeId: type.id, locationId: f.site.id, assetId: asset.id })
          .expect(201)
      ).body;
      await f.adminA
        .patch(`/api/assets/${asset.id}`)
        .send({ locationId: annex.id, version: asset.version })
        .expect(200);
      const after = (await f.officerA.get(`${requirements}/${req.id}`).expect(200)).body;
      expect(after.location.id).toBe(annex.id);
      expect(after.version).toBe(req.version + 1);
      expect((await f.officerA.get(`${requirements}?locationId=${annex.id}`).expect(200)).body).toHaveLength(1);
      expect((await f.officerA.get(`${requirements}?locationId=${f.site.id}`).expect(200)).body).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  });

  it('retires a type only when nothing uses it, and stops stale edits', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      await f.officerA.post(types).send(typeBody()).expect(409);
      await f.officerA
        .put(`${types}/${type.id}`)
        .send({ ...typeBody({ warnDays: 30 }), version: 99 })
        .expect(409);
      const updated = (
        await f.officerA
          .put(`${types}/${type.id}`)
          .send({ ...typeBody({ warnDays: 30 }), version: type.version })
          .expect(200)
      ).body;
      expect(updated.warnDays).toBe(30);
      const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201))
        .body;
      await f.officerA.delete(`${types}/${type.id}`).expect(422);
      await f.officerA.delete(`${requirements}/${req.id}`).expect(200);
      await f.officerA.delete(`${types}/${type.id}`).expect(200);
      expect((await f.officerA.get(types).expect(200)).body).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  });
});

describe('compliance permissions and plan', () => {
  it('lets an auditor read but not change, and keeps requesters out', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201))
        .body;
      await f.auditorA.get(types).expect(200);
      await f.auditorA.get(requirements).expect(200);
      await f.auditorA.get(`${requirements}/${req.id}`).expect(200);
      await f.auditorA.get(remedials).expect(200);
      await f.auditorA
        .post(types)
        .send(typeBody({ name: 'Other' }))
        .expect(403);
      await f.auditorA
        .put(`${types}/${type.id}`)
        .send({ ...typeBody(), version: 1 })
        .expect(403);
      await f.auditorA.delete(`${types}/${type.id}`).expect(403);
      await f.auditorA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(403);
      await f.auditorA.put(`${requirements}/${req.id}`).send({ notApplicable: false, version: 1 }).expect(403);
      await f.auditorA.delete(`${requirements}/${req.id}`).expect(403);
      await f.auditorA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, result: 'pass' })
        .expect(403);
      await f.auditorA.post(`${requirements}/${req.id}/remedials`).send({ title: 'x', severity: 'c3' }).expect(403);
      for (const url of [types, requirements, `${requirements}/${req.id}`, remedials]) {
        await f.reporterA.get(url).expect(403);
      }
      await f.reporterA
        .post(types)
        .send(typeBody({ name: 'Other' }))
        .expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('is off for a plan without compliance certificates', async () => {
    const f = await fixture('free');
    try {
      await f.adminA.get(types).expect(403);
      await f.adminA.get(requirements).expect(403);
      await f.adminA.get(remedials).expect(403);
      await f.adminA.post(types).send(typeBody()).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

describe('compliance across organisations', () => {
  it('never shows or changes another organisation’s records', async () => {
    const f = await fixture();
    try {
      const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
      const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201))
        .body;
      const cert = (
        await f.officerA
          .post(`${requirements}/${req.id}/certificates`)
          .send({ issuedOn: today, result: 'pass', remedials: [{ title: 'Fix it', severity: 'c2' }] })
          .expect(201)
      ).body;
      const remedial = cert.remedials[0];

      // Their lists are empty.
      expect((await f.outsiderA.get(types).expect(200)).body).toEqual([]);
      expect((await f.outsiderA.get(requirements).expect(200)).body).toEqual([]);
      expect((await f.outsiderA.get(remedials).expect(200)).body).toEqual([]);
      // Reading, changing or removing my records by id is a 404.
      await f.outsiderA.get(`${requirements}/${req.id}`).expect(404);
      await f.outsiderA
        .put(`${requirements}/${req.id}`)
        .send({ notApplicable: false, version: req.version })
        .expect(404);
      await f.outsiderA.delete(`${requirements}/${req.id}`).expect(404);
      await f.outsiderA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, result: 'pass' })
        .expect(404);
      await f.outsiderA.post(`${requirements}/${req.id}/remedials`).send({ title: 'x', severity: 'c3' }).expect(404);
      await f.outsiderA
        .put(`${remedials}/${remedial.id}`)
        .send({ status: 'done', version: remedial.version })
        .expect(404);
      await f.outsiderA
        .put(`${types}/${type.id}`)
        .send({ ...typeBody(), version: type.version })
        .expect(404);
      await f.outsiderA.delete(`${types}/${type.id}`).expect(404);
      // They can't point a requirement at my type or my location, or use their location with my type.
      await f.outsiderA.post(requirements).send({ typeId: type.id, locationId: f.theirSite.id }).expect(404);
      const theirType = (
        await f.outsiderA
          .post(types)
          .send(typeBody({ name: 'Theirs' }))
          .expect(201)
      ).body;
      await f.outsiderA.post(requirements).send({ typeId: theirType.id, locationId: f.site.id }).expect(404);
      // Nothing of mine changed.
      const after = (await f.officerA.get(`${requirements}/${req.id}`).expect(200)).body;
      expect(after.version).toBe(req.version);
      expect(after.remedials[0].status).toBe('open');
    } finally {
      await f.cleanup();
    }
  });
});

describe('the UK type library', () => {
  const library = '/api/compliance/types/library';

  it('lists the library, installs it once and skips what the organisation already has', async () => {
    const f = await fixture();
    try {
      const listed = (await f.officerA.get(library).expect(200)).body;
      expect(listed).toHaveLength(COMPLIANCE_UK_LIBRARY.length);
      expect(listed.every((e: { installed: boolean }) => !e.installed)).toBe(true);

      const some = (
        await f.officerA
          .post(`${library}/install`)
          .send({ keys: ['gas_safety', 'eicr'] })
          .expect(201)
      ).body;
      expect(some.added).toBe(2);
      const all = (await f.officerA.post(`${library}/install`).send({}).expect(201)).body;
      expect(all.skipped).toBe(2);
      expect(all.added).toBe(COMPLIANCE_UK_LIBRARY.length - 2);
      expect((await f.officerA.get(types).expect(200)).body).toHaveLength(COMPLIANCE_UK_LIBRARY.length);
      expect((await f.officerA.get(library).expect(200)).body.every((e: { installed: boolean }) => e.installed)).toBe(
        true,
      );
      expect((await f.officerA.post(`${library}/install`).send({}).expect(201)).body.added).toBe(0);
      await f.officerA
        .post(`${library}/install`)
        .send({ keys: ['nope'] })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('does not install a renamed entry again, and survives two installs at once', async () => {
    const f = await fixture();
    try {
      await f.officerA
        .post(`${library}/install`)
        .send({ keys: ['pat'] })
        .expect(201);
      const pat = (await f.officerA.get(types).expect(200)).body[0];
      await f.officerA
        .put(`${types}/${pat.id}`)
        .send({ ...typeBody({ name: 'Our own PAT name' }), version: pat.version })
        .expect(200);
      expect(
        (
          await f.officerA
            .post(`${library}/install`)
            .send({ keys: ['pat'] })
            .expect(201)
        ).body.added,
      ).toBe(0);
      const both = await Promise.all([
        f.officerA.post(`${library}/install`).send({}),
        f.officerA.post(`${library}/install`).send({}),
      ]);
      expect(both.map((r) => r.status)).toEqual([201, 201]);
      expect(both[0]!.body.added + both[1]!.body.added).toBe(COMPLIANCE_UK_LIBRARY.length - 1);
      expect((await f.officerA.get(types).expect(200)).body).toHaveLength(COMPLIANCE_UK_LIBRARY.length);
    } finally {
      await f.cleanup();
    }
  });

  it('needs the manage permission to install, and stays inside the organisation', async () => {
    const f = await fixture();
    try {
      await f.auditorA.get(library).expect(200);
      await f.auditorA.post(`${library}/install`).send({}).expect(403);
      await f.reporterA.get(library).expect(403);
      await f.reporterA.post(`${library}/install`).send({}).expect(403);
      await f.officerA
        .post(`${library}/install`)
        .send({ keys: ['pat'] })
        .expect(201);
      // The other organisation's copy is untouched, and its library shows nothing installed.
      expect((await f.outsiderA.get(types).expect(200)).body).toEqual([]);
      expect((await f.outsiderA.get(library).expect(200)).body.some((e: { installed: boolean }) => e.installed)).toBe(
        false,
      );
    } finally {
      await f.cleanup();
    }
  });
});

describe('the demo compliance register', () => {
  it('shows every status for the compliance officer, with the library installed', async () => {
    const { agent } = await signIn(app, 'compliance@demo.example');
    const list = (await agent.get(requirements).expect(200)).body as { status: string }[];
    const seen = new Set(list.map((row) => row.status));
    for (const status of ['compliant', 'compliant_with_actions', 'due_soon', 'overdue', 'not_applicable']) {
      expect(seen, status).toContain(status);
    }
    expect((await agent.get(types).expect(200)).body).toHaveLength(COMPLIANCE_UK_LIBRARY.length);
  });

  it('reseeds after a seeded type was retired and installed again', async () => {
    const { agent } = await signIn(app, 'compliance@demo.example');
    const list = (await agent.get(types).expect(200)).body as {
      id: string;
      name: string;
      templateKey: string | null;
    }[];
    const lightning = list.find((type) => type.templateKey === 'lightning_protection');
    expect(lightning).toBeDefined();
    await agent.delete(`${types}/${lightning!.id}`).expect(200);
    await agent
      .post(`${types}/library/install`)
      .send({ keys: ['lightning_protection'] })
      .expect(201);
    const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      await expect(seedCompliance(owner)).resolves.toBeUndefined();
    } finally {
      await owner.$disconnect();
    }
    const after = (await agent.get(types).expect(200)).body as unknown[];
    expect(after).toHaveLength(COMPLIANCE_UK_LIBRARY.length);
  });
});

describe('certificate files', () => {
  const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

  async function certificate(f: Awaited<ReturnType<typeof fixture>>) {
    const type = (await f.officerA.post(types).send(typeBody()).expect(201)).body;
    const req = (await f.officerA.post(requirements).send({ typeId: type.id, locationId: f.site.id }).expect(201)).body;
    const issued = (
      await f.officerA
        .post(`${requirements}/${req.id}/certificates`)
        .send({ issuedOn: today, result: 'pass', reference: 'GS-1' })
        .expect(201)
    ).body;
    return {
      path: `/api/compliance/certificates/${issued.certificates[0].id}/attachments`,
      requirement: `${requirements}/${req.id}`,
    };
  }

  it('keeps a scan with the certificate, once however many times it is sent, and serves it back safely', async () => {
    const f = await fixture();
    try {
      const { path, requirement } = await certificate(f);
      const send = () => f.officerA.put(path).attach('file', pdf, 'Gas safety record.pdf').expect(200);
      const [first, replay] = await Promise.all([send(), send()]);
      expect(replay.body.id).toBe(first.body.id);
      expect(first.body).toMatchObject({ filename: 'Gas safety record.pdf', mediaType: 'application/pdf' });
      await f.officerA.put(path).attach('file', png, 'photo.png').expect(200);
      await f.officerA.put(path).attach('file', Buffer.from('<svg/>'), 'no.svg').expect(415);
      await f.officerA.put(path).attach('file', Buffer.alloc(0), 'empty.pdf').expect(400);
      const listed = (await f.officerA.get(path).expect(200)).body as { filename: string }[];
      expect(listed.map((file) => file.filename).sort()).toEqual(['Gas safety record.pdf', 'photo.png']);
      // The register can tell a certificate with its evidence kept from one without.
      expect((await f.officerA.get(requirement).expect(200)).body.certificates[0].fileCount).toBe(2);

      const download = await f.auditorA.get(`${path}/${first.body.id}`).expect(200);
      expect(download.body).toEqual(pdf);
      expect(download.headers['content-disposition']).toContain(
        "attachment; filename*=UTF-8''Gas%20safety%20record.pdf",
      );
      expect(download.headers['cache-control']).toBe('private, no-store');
      expect(download.headers['x-content-type-options']).toBe('nosniff');
    } finally {
      await f.cleanup();
    }
  });

  it('stops adding files once the requirement is off the register, but keeps the ones it has', async () => {
    const f = await fixture();
    try {
      const { path, requirement } = await certificate(f);
      const kept = (await f.officerA.put(path).attach('file', pdf, 'a.pdf').expect(200)).body;
      await f.officerA.delete(requirement).expect(200);
      await f.officerA.put(path).attach('file', pdf, 'b.pdf').expect(422);
      expect((await f.officerA.get(path).expect(200)).body).toHaveLength(1);
      await f.officerA.get(`${path}/${kept.id}`).expect(200);
    } finally {
      await f.cleanup();
    }
  });

  it('lets an auditor read the files but not add one, and keeps requesters out', async () => {
    const f = await fixture();
    try {
      const { path } = await certificate(f);
      const file = (await f.officerA.put(path).attach('file', pdf, 'a.pdf').expect(200)).body;
      await f.auditorA.get(path).expect(200);
      await f.auditorA.put(path).attach('file', pdf, 'b.pdf').expect(403);
      await f.reporterA.get(path).expect(403);
      await f.reporterA.get(`${path}/${file.id}`).expect(403);
      await f.reporterA.put(path).attach('file', pdf, 'c.pdf').expect(403);
    } finally {
      await f.cleanup();
    }
  });

  it('never shows or accepts a file on another organisation’s certificate', async () => {
    const f = await fixture();
    try {
      const { path } = await certificate(f);
      const file = (await f.officerA.put(path).attach('file', pdf, 'a.pdf').expect(200)).body;
      await f.outsiderA.get(path).expect(404);
      await f.outsiderA.get(`${path}/${file.id}`).expect(404);
      await f.outsiderA.put(path).attach('file', pdf, 'theirs.pdf').expect(404);
      // A made-up certificate id answers the same way.
      const missing = '/api/compliance/certificates/00000000-0000-4000-8000-000000000000/attachments';
      await f.officerA.get(missing).expect(404);
      expect((await f.officerA.get(path).expect(200)).body).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('is off for a plan without compliance certificates', async () => {
    const f = await fixture('free');
    try {
      const path = '/api/compliance/certificates/00000000-0000-4000-8000-000000000000/attachments';
      await f.adminA.get(path).expect(403);
      await f.adminA.put(path).attach('file', pdf, 'a.pdf').expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

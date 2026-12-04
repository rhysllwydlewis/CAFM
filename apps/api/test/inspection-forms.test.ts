import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { addDays, inspectionTemplateSchema, localDate } from '@fmstead/shared';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const templates = '/api/inspections/templates';
const inspections = '/api/inspections';
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const today = localDate(new Date(), 'Europe/London');

beforeAll(async () => {
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

async function fixture(plan = 'professional') {
  const mine = await createTestTenant(db, plan);
  const other = await createTestTenant(db, plan);
  const [officer, tech, requester, outsider] = await Promise.all([
    createTestAccount(db, [mine.tenant.id], undefined, 'compliance'),
    createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    createTestAccount(db, [mine.tenant.id], undefined, 'requester'),
    createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  ]);
  const admin = await createTestAccount(db, [mine.tenant.id], undefined, 'super_user');
  const logIn = async (a: { email: string; password: string }) => (await signIn(app, a.email, a.password)).agent;
  const [adminA, officerA, techA, requesterA, outsiderA] = await Promise.all(
    [admin, officer, tech, requester, outsider].map(logIn),
  );
  const site = (
    await adminA!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  await adminA!
    .put('/api/locations/access/' + tech.memberships[0])
    .send({ locationIds: [site.id] })
    .expect(200);
  return {
    adminA: adminA!,
    officerA: officerA!,
    techA: techA!,
    requesterA: requesterA!,
    outsiderA: outsiderA!,
    site,
    tenantId: mine.tenant.id,
    techMembershipId: tech.memberships[0]!,
    officerMembershipId: officer.memberships[0]!,
    cleanup: async () => {
      await mine.cleanup();
      await other.cleanup();
    },
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

const question = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: `Question ${key}`,
  kind: 'pass_fail',
  ...extra,
});
const form = (items: unknown[], overrides: Record<string, unknown> = {}) => ({
  name: 'Fire door check',
  scoring: 'pass_fail',
  passMarkPercent: 80,
  sections: [{ title: 'Doors', items }],
  ...overrides,
});

describe('draft and publish', () => {
  it('keeps a draft apart from the published form until it is published as the next version', async () => {
    const f = await fixture();
    try {
      const created = (
        await f.officerA
          .post(templates)
          .send(form([question('closes')]))
          .expect(201)
      ).body;
      expect(created).toMatchObject({ version: 1, draft: null });

      const draft = (
        await f.officerA
          .put(`${templates}/${created.id}/draft`)
          .send({
            ...form([question('closes'), question('seals', { kind: 'yes_no' })], { name: 'Fire door check v2' }),
            version: 1,
          })
          .expect(200)
      ).body;
      // The published form is untouched, and the draft carries the edit.
      expect(draft).toMatchObject({ version: 1, name: 'Fire door check' });
      expect(draft.sections[0].items).toHaveLength(1);
      expect(draft.draft).toMatchObject({ name: 'Fire door check v2' });
      expect(draft.draft.sections[0].items).toHaveLength(2);

      // Someone who can only carry out inspections never sees the draft.
      const seen = (await f.techA.get(templates).expect(200)).body.find((t: { id: string }) => t.id === created.id);
      expect(seen.draft).toBeNull();
      const managed = (await f.officerA.get(templates).expect(200)).body.find(
        (t: { id: string }) => t.id === created.id,
      );
      expect(managed.draft.name).toBe('Fire door check v2');

      // An inspection started now still uses the published form.
      const before = (
        await f.officerA.post(inspections).send({ templateId: created.id, locationId: f.site.id }).expect(201)
      ).body;

      await f.officerA.post(`${templates}/${created.id}/publish`).send({ version: 7 }).expect(409);
      const published = (await f.officerA.post(`${templates}/${created.id}/publish`).send({ version: 1 }).expect(201))
        .body;
      expect(published).toMatchObject({ version: 2, name: 'Fire door check v2', draft: null });
      expect(published.sections[0].items).toHaveLength(2);
      await f.officerA.post(`${templates}/${created.id}/publish`).send({ version: 2 }).expect(422);

      // The inspection started earlier keeps the form it was started from.
      const detail = (await f.officerA.get(`${inspections}/${before.id}`).expect(200)).body;
      expect(detail.sections[0].items).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a draft that is not a valid form, a stale one and a clash of names, and can discard one', async () => {
    const f = await fixture();
    try {
      const a = (
        await f.officerA
          .post(templates)
          .send(form([question('a')]))
          .expect(201)
      ).body;
      await f.officerA
        .post(templates)
        .send(form([question('a')], { name: 'Taken' }))
        .expect(201);
      const put = (body: object) => f.officerA.put(`${templates}/${a.id}/draft`).send(body);
      await put({ ...form([question('a', { kind: 'choice' })]), version: 1 }).expect(400);
      await put({ ...form([question('a')]), version: 9 }).expect(409);
      await f.officerA.delete(`${templates}/${a.id}/draft`).expect(422);

      await put({ ...form([question('a')], { name: 'Taken' }), version: 1 }).expect(200);
      await f.officerA.post(`${templates}/${a.id}/publish`).send({ version: 1 }).expect(409);
      await f.officerA.delete(`${templates}/${a.id}/draft`).expect(200);
      expect(
        (await f.officerA.get(templates).expect(200)).body.find((t: { id: string }) => t.id === a.id).draft,
      ).toBeNull();

      // Publishing an edit straight away replaces a saved draft.
      await put({ ...form([question('a')], { name: 'Draft name' }), version: 1 }).expect(200);
      await f.officerA
        .put(`${templates}/${a.id}`)
        .send({ ...form([question('a')], { name: 'Direct' }), version: 1 })
        .expect(200);
      const now = (await f.officerA.get(templates).expect(200)).body.find((t: { id: string }) => t.id === a.id);
      expect(now).toMatchObject({ name: 'Direct', version: 2, draft: null });
    } finally {
      await f.cleanup();
    }
  });

  it('keeps drafts to people who manage inspections, and out of other organisations', async () => {
    const f = await fixture();
    try {
      const a = (
        await f.officerA
          .post(templates)
          .send(form([question('a')]))
          .expect(201)
      ).body;
      const body = { ...form([question('a')]), version: 1 };
      await f.techA.put(`${templates}/${a.id}/draft`).send(body).expect(403);
      await f.techA.delete(`${templates}/${a.id}/draft`).expect(403);
      await f.techA.post(`${templates}/${a.id}/publish`).send({ version: 1 }).expect(403);
      await f.requesterA.put(`${templates}/${a.id}/draft`).send(body).expect(403);
      await f.outsiderA.put(`${templates}/${a.id}/draft`).send(body).expect(404);
      await f.outsiderA.delete(`${templates}/${a.id}/draft`).expect(404);
      await f.outsiderA.post(`${templates}/${a.id}/publish`).send({ version: 1 }).expect(404);
    } finally {
      await f.cleanup();
    }
  });
});

describe('carrying out the new kinds of question', () => {
  const items = [
    question('doors', {
      rules: [
        {
          when: 'fail',
          requirePhoto: true,
          requireNote: true,
          raise: { priority: 'urgent', category: 'Fire doors' },
          notify: true,
        },
      ],
    }),
    question('why', { kind: 'text', showIf: { key: 'doors', equals: 'fail' } }),
    question('colour', { kind: 'choice', options: ['Red', 'Green'], required: false }),
    question('temp', {
      kind: 'temperature',
      min: 5,
      max: 20,
      unit: '°C',
      rules: [{ when: 'out_of_range', requireNote: true }],
    }),
    question('when', { kind: 'date', required: false }),
    question('tag', { kind: 'asset_scan', required: false }),
    question('sign', { kind: 'signature' }),
  ];

  async function start(f: Fixture) {
    const template = (await f.officerA.post(templates).send(form(items)).expect(201)).body;
    const inspection = (
      await f.officerA
        .post(inspections)
        .send({ templateId: template.id, locationId: f.site.id, assigneeId: f.techMembershipId })
        .expect(201)
    ).body;
    return { path: `${inspections}/${inspection.id}`, version: inspection.version as number };
  }
  const save = (f: Fixture, path: string, version: number, answers: unknown[]) =>
    f.techA.put(`${path}/answers`).send({ version, answers });

  it('refuses answers a question cannot hold', async () => {
    const f = await fixture();
    try {
      const { path, version } = await start(f);
      await save(f, path, version, [{ key: 'colour', value: 'Blue' }]).expect(422);
      await save(f, path, version, [{ key: 'temp', value: 'pass' }]).expect(422);
      await save(f, path, version, [{ key: 'when', note: '2026-02-30' }]).expect(422);
      await save(f, path, version, [{ key: 'when', note: 'next week' }]).expect(422);
      // Shaped like a date but not one: refused, not a server error.
      await save(f, path, version, [{ key: 'when', note: '2026-13-01' }]).expect(422);
      await save(f, path, version, [{ key: 'when', note: '2026-01-32' }]).expect(422);
      await save(f, path, version, [{ key: 'sign', value: 'pass' }]).expect(422);
      await save(f, path, version, [{ key: 'tag', number: 3 }]).expect(422);
      const ok = await save(f, path, version, [
        { key: 'colour', value: 'Red' },
        { key: 'when', note: '2026-12-01' },
        { key: 'tag', note: 'AST-TAG-1' },
      ]).expect(200);
      expect(ok.body.answers.map((a: { key: string }) => a.key).sort()).toEqual(['colour', 'tag', 'when']);
    } finally {
      await f.cleanup();
    }
  });

  it('needs the photo, note and signature the form asks for, then raises the action and tells the managers', async () => {
    const f = await fixture();
    try {
      const { path, version } = await start(f);
      let v = (
        await save(f, path, version, [
          { key: 'doors', value: 'fail' },
          { key: 'temp', number: 30 },
        ]).expect(200)
      ).body.version;
      // The hidden-then-shown question, the photo and note the rule wants, the reading's note and the signature.
      const blocked = await f.techA.post(`${path}/complete`).send({ version: v }).expect(422);
      expect(blocked.body.missing.sort()).toEqual(['doors', 'sign', 'temp', 'why']);

      const files = (key: string) => `${path}/items/${key}/attachments`;
      const photo = (await f.techA.put(files('doors')).attach('file', png, 'door.png').expect(200)).body;
      const signature = (await f.techA.put(files('sign')).attach('file', png, 'signature.png').expect(200)).body;
      await f.techA.put(files('doors')).attach('file', Buffer.from('<svg/>'), 'x.svg').expect(415);
      await f.techA.put(`${path}/items/nope/attachments`).attach('file', png, 'a.png').expect(404);
      expect((await f.techA.get(files('doors')).expect(200)).body).toHaveLength(1);
      expect((await f.techA.get(files('doors') + '/' + photo.id).expect(200)).body).toEqual(png);

      // A removed photo is needed again.
      await f.techA.delete(files('sign') + '/' + signature.id).expect(200);
      expect((await f.techA.get(files('sign')).expect(200)).body).toEqual([]);
      await f.techA.put(files('sign')).attach('file', png, 'signature.png').expect(200);

      v = (
        await save(f, path, v, [
          { key: 'doors', value: 'fail', note: 'Sticks on the frame' },
          { key: 'why', note: 'Swollen by damp' },
          { key: 'temp', number: 30, note: 'Boiler room was hot' },
        ]).expect(200)
      ).body.version;
      const detail = (await f.techA.get(path).expect(200)).body;
      expect(Object.keys(detail.files).sort()).toEqual(['doors', 'sign']);
      const done = (await f.techA.post(`${path}/complete`).send({ version: v }).expect(201)).body;
      expect(done).toMatchObject({ status: 'completed', outcome: 'fail' });

      // The rule raised an urgent action, due the next day, with its category.
      const after = (await f.techA.get(path).expect(200)).body;
      expect(after.actions).toHaveLength(1);
      expect(after.actions[0]).toMatchObject({ itemKey: 'doors', priority: 'urgent', dueOn: addDays(today, 1) });
      expect(after.actions[0].description).toBe('Category: Fire doors. Sticks on the frame');

      // The managers who can see the place were told, and the person who completed it was not.
      const notices = await withTenant(db, f.tenantId, (tx) =>
        tx.notification.findMany({ where: { tenantId: f.tenantId, eventKey: { startsWith: 'inspection.rule:' } } }),
      );
      const told = notices.map((n) => n.recipientId);
      expect(told).toContain(f.officerMembershipId);
      expect(told).not.toContain(f.techMembershipId);
      expect(notices.every((n) => n.body.includes('Question doors'))).toBe(true);
      // A reading outside its range with no notify rule tells nobody about it.
      expect(notices.some((n) => n.body.includes('Question temp'))).toBe(false);

      // Once completed the files can't be changed.
      await f.techA.put(files('doors')).attach('file', png, 'late.png').expect(422);
      await f.techA.delete(files('doors') + '/' + photo.id).expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('skips a question that is hidden, and a reading inside its range sets nothing off', async () => {
    const f = await fixture();
    try {
      const { path, version } = await start(f);
      const v = (
        await save(f, path, version, [
          { key: 'doors', value: 'pass' },
          { key: 'temp', number: 12 },
        ]).expect(200)
      ).body.version;
      await f.techA.put(`${path}/items/sign/attachments`).attach('file', png, 's.png').expect(200);
      const done = (await f.techA.post(`${path}/complete`).send({ version: v }).expect(201)).body;
      expect(done).toMatchObject({ outcome: 'pass' });
      expect((await f.techA.get(path).expect(200)).body.actions).toEqual([]);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps the files of an inspection to the people who can see it, and out of other organisations', async () => {
    const f = await fixture();
    try {
      const { path } = await start(f);
      const files = `${path}/items/doors/attachments`;
      const file = (await f.techA.put(files).attach('file', png, 'door.png').expect(200)).body;
      await f.requesterA.get(files).expect(403);
      await f.requesterA.put(files).attach('file', png, 'x.png').expect(403);
      await f.outsiderA.get(files).expect(404);
      await f.outsiderA.get(`${files}/${file.id}`).expect(404);
      await f.outsiderA.put(files).attach('file', png, 'x.png').expect(404);
      await f.outsiderA.delete(`${files}/${file.id}`).expect(404);
      expect((await f.techA.get(files).expect(200)).body).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  });

  it('refuses a file for a question the form does not have, and more than 20 for one question', async () => {
    const f = await fixture();
    try {
      const { path } = await start(f);
      await f.techA.put(`${path}/items/nothing/attachments`).attach('file', png, 'x.png').expect(404);
      const files = `${path}/items/doors/attachments`;
      for (let i = 0; i < 20; i += 1) {
        // Each photo has its own name, so none of them is taken for a repeat of an earlier one.
        await f.techA.put(files).attach('file', png, `door-${i}.png`).expect(200);
      }
      const refused = await f.techA.put(files).attach('file', png, 'door-20.png');
      expect(refused.status).toBe(422);
      expect((await f.techA.get(files).expect(200)).body).toHaveLength(20);
    } finally {
      await f.cleanup();
    }
  });

  it('treats a question keyed like an object property as plain data', async () => {
    const f = await fixture();
    try {
      const template = (
        await f.officerA
          .post(templates)
          .send(
            form([
              question('constructor', { kind: 'photo', required: false }),
              question('__proto__', { kind: 'photo', required: false }),
            ]),
          )
          .expect(201)
      ).body;
      const inspection = (
        await f.officerA
          .post(inspections)
          .send({ templateId: template.id, locationId: f.site.id, assigneeId: f.techMembershipId })
          .expect(201)
      ).body;
      const path = `${inspections}/${inspection.id}`;
      await f.techA.put(`${path}/items/constructor/attachments`).attach('file', png, 'a.png').expect(200);
      await f.techA.put(`${path}/items/__proto__/attachments`).attach('file', png, 'b.png').expect(200);
      const detail = (await f.techA.get(path).expect(200)).body;
      expect(Object.keys(detail.files).sort()).toEqual(['__proto__', 'constructor']);
    } finally {
      await f.cleanup();
    }
  });

  it('tells only the managers who could open the inspection, not one limited to their own records', async () => {
    const f = await fixture();
    try {
      // A manager whose role sees only the inspections given to them, with the place open to them.
      await withTenant(db, f.tenantId, (tx) =>
        tx.role.create({
          data: {
            tenantId: f.tenantId,
            key: 'own_manager',
            name: 'Own records manager',
            permissions: ['inspections.read', 'inspections.manage', 'inspections.perform', 'locations.read'],
            scope: 'own',
          },
        }),
      );
      const ownManager = await createTestAccount(db, [f.tenantId], undefined, 'own_manager');
      // The place is open to them, so only their data scope keeps this inspection (given to someone else) from them.
      await f.adminA
        .put('/api/locations/access/' + ownManager.memberships[0])
        .send({ locationIds: [f.site.id] })
        .expect(200);
      try {
        const { path, version } = await start(f);
        let v = (await save(f, path, version, [{ key: 'doors', value: 'fail' }]).expect(200)).body.version;
        await f.techA.put(`${path}/items/doors/attachments`).attach('file', png, 'd.png').expect(200);
        await f.techA.put(`${path}/items/sign/attachments`).attach('file', png, 's.png').expect(200);
        v = (
          await save(f, path, v, [
            { key: 'doors', value: 'fail', note: 'Sticks' },
            { key: 'why', note: 'Damp' },
            { key: 'temp', number: 12 },
          ]).expect(200)
        ).body.version;
        await f.techA.post(`${path}/complete`).send({ version: v }).expect(201);
        const told = (
          await withTenant(db, f.tenantId, (tx) =>
            tx.notification.findMany({ where: { tenantId: f.tenantId, eventKey: { startsWith: 'inspection.rule:' } } }),
          )
        ).map((n) => n.recipientId);
        expect(told).toContain(f.officerMembershipId);
        expect(told).not.toContain(ownManager.memberships[0]);
      } finally {
        await withTenant(db, f.tenantId, (tx) => tx.notification.deleteMany({ where: { tenantId: f.tenantId } }));
        await ownManager.cleanup();
      }
    } finally {
      await f.cleanup();
    }
  });

  it('is off for a plan without inspections', async () => {
    const f = await fixture('free');
    try {
      const missing = '00000000-0000-4000-8000-000000000000';
      await f.officerA.get(`${inspections}/${missing}/items/doors/attachments`).expect(403);
      await f.officerA.put(`${templates}/${missing}/draft`).send({}).expect(403);
      await f.officerA.post(`${templates}/${missing}/publish`).send({ version: 1 }).expect(403);
    } finally {
      await f.cleanup();
    }
  });
});

describe('the demo forms', () => {
  it('are all valid under the current rules, including the fire safety walkaround', async () => {
    const { agent } = await signIn(app, 'compliance@demo.example');
    const list = (await agent.get(templates).expect(200)).body as {
      name: string;
      scoring: string;
      passMarkPercent: number;
      sections: unknown;
    }[];
    expect(list.map((form) => form.name)).toContain('Monthly fire safety walkaround');
    for (const { name, scoring, passMarkPercent, sections } of list) {
      const parsed = inspectionTemplateSchema.safeParse({ name, scoring, passMarkPercent, sections });
      expect(parsed.success, name + ': ' + JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  });
});

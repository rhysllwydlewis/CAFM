import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@fmstead/db';
import { createTestAccount, createTestTenant, ownerDb, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const owner = ownerDb();
const portal = '/api/contractor-portal/rfqs';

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
    gas: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    loose: await createTestAccount(db, [mine.tenant.id], undefined, 'contractor'),
    outsider: await createTestAccount(db, [other.tenant.id], undefined, 'fm_manager'),
    executive: await createTestAccount(db, [mine.tenant.id], undefined, 'executive'),
  };
  const logIn = async ({ email, password }: { email: string; password: string }) =>
    (await signIn(app, email, password)).agent as Agent;
  const [manager, helpdesk, sparks, gas, loose, outsider, executive] = await Promise.all(
    Object.values(accounts).map(logIn),
  );
  const company = async (name: string, membership?: string, approve = true) => {
    const made = (
      await manager!
        .post('/api/contractors')
        .send({ name, trades: ['Electrical'], contactEmail: 'office@x.example', requiredDocuments: [] })
        .expect(201)
    ).body;
    if (approve) {
      await manager!
        .post(`/api/contractors/${made.id}/approve`)
        .send({ version: made.version, note: 'ok' })
        .expect(201);
    }
    if (membership) {
      await manager!
        .put(`/api/contractors/${made.id}/users`)
        .send({ membershipIds: [membership] })
        .expect(200);
    }
    return made.id as string;
  };
  const sparksCo = await company('Sparks Electrical Ltd', accounts.sparks.memberships[0]);
  const gasCo = await company('Severn Gas Services', accounts.gas.memberships[0]);
  const newcomer = await company('Newcomer Ltd', undefined, false);
  const spare = await company('Spare Ltd');
  const rfq = async (contractorIds = [sparksCo, gasCo], extra: object = {}) =>
    (
      await manager!
        .post('/api/rfqs')
        .send({ title: 'Replace the boiler', scope: 'Supply and fit a new boiler.', contractorIds, ...extra })
        .expect(201)
    ).body;
  const open = async (made: { id: string; version: number }) =>
    (await manager!.post(`/api/rfqs/${made.id}/open`).send({ version: made.version }).expect(201)).body;
  const lines = (unitMinor: number) => [
    { description: 'Boiler', quantity: 1, unitMinor },
    { description: 'Fitting, per hour', quantity: 4, unitMinor: 5000 },
  ];
  return {
    mine,
    other,
    manager: manager!,
    helpdesk: helpdesk!,
    executive: executive!,
    sparks: sparks!,
    gas: gas!,
    loose: loose!,
    outsider: outsider!,
    sparksCo,
    gasCo,
    newcomer,
    spare,
    rfq,
    open,
    lines,
  };
}

describe('requests for quotes', () => {
  it('runs from request to award, and compares the quotes', async () => {
    const f = await fixture();
    const draft = await f.rfq();
    expect(draft).toMatchObject({ status: 'draft', number: expect.stringMatching(/^RFQ-/) });
    expect(draft.invitations).toHaveLength(2);
    // A draft is not yet visible to the companies.
    expect((await f.sparks.get(portal).expect(200)).body).toEqual([]);
    await f.sparks.get(`${portal}/${draft.id}`).expect(404);
    const opened = await f.open(draft);
    expect(opened.status).toBe('open');
    expect((await f.sparks.get(portal).expect(200)).body).toHaveLength(1);

    const sparksQuote = (
      await f.sparks
        .put(`${portal}/${draft.id}/quote`)
        .send({ leadTimeDays: 14, warrantyMonths: 12, lines: f.lines(200000) })
        .expect(200)
    ).body;
    // The total is worked out from the lines.
    expect(sparksQuote.quote.totalMinor).toBe(200000 + 4 * 5000);
    expect(sparksQuote.invitation).toBe('quoted');
    await f.gas
      .put(`${portal}/${draft.id}/quote`)
      .send({ leadTimeDays: 7, warrantyMonths: 24, lines: f.lines(180000) })
      .expect(200);
    // A quote is replaced, not added to.
    await f.sparks
      .put(`${portal}/${draft.id}/quote`)
      .send({ leadTimeDays: 14, warrantyMonths: 12, lines: f.lines(190000) })
      .expect(200);

    const seen = (await f.manager.get(`/api/rfqs/${draft.id}`).expect(200)).body;
    expect(seen.quotes).toHaveLength(2);
    // The replaced quote has its new lines only, and the version moved on with each change to the quotes.
    for (const quote of seen.quotes) expect(quote.lines).toHaveLength(2);
    expect(seen.version).toBeGreaterThan(opened.version + 2);
    const gasQuote = seen.quotes.find(
      (quote: { contractorName: string }) => quote.contractorName === 'Severn Gas Services',
    );
    expect(gasQuote).toMatchObject({ lowest: true, fastest: true, longestWarranty: true, totalMinor: 200000 });
    const sparks = seen.quotes.find((quote: { contractorName: string }) => quote.contractorName.startsWith('Sparks'));
    expect(sparks).toMatchObject({ lowest: false, totalMinor: 210000, lines: expect.any(Array) });
    expect((await f.manager.get('/api/rfqs').expect(200)).body[0]).toMatchObject({ quoted: 2, lowestMinor: 200000 });

    const stale = await f.manager.post(`/api/rfqs/${draft.id}/award`).send({ version: 1, quoteId: gasQuote.id });
    expect(stale.status).toBe(409);
    const awarded = (
      await f.manager
        .post(`/api/rfqs/${draft.id}/award`)
        .send({ version: seen.version, quoteId: gasQuote.id, note: 'Best price and warranty' })
        .expect(201)
    ).body;
    expect(awarded).toMatchObject({ status: 'awarded', awardedQuoteId: gasQuote.id });
    expect(awarded.quotes.map((quote: { status: string }) => quote.status).sort()).toEqual(['awarded', 'not_awarded']);
    // Nothing more can be done once awarded.
    await f.sparks
      .put(`${portal}/${draft.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(422);
    await f.manager.post(`/api/rfqs/${draft.id}/cancel`).send({ version: awarded.version }).expect(422);
    const audits = await owner.auditEvent.findMany({ where: { tenantId: f.mine.tenant.id, entityId: draft.id } });
    expect(audits.map((event) => event.action)).toEqual(
      expect.arrayContaining(['rfq.create', 'rfq.open', 'rfq.quote', 'rfq.quote_replace', 'rfq.award']),
    );
  });

  it('keeps each company to its own request and its own quote', async () => {
    const f = await fixture();
    const made = await f.open(await f.rfq([f.sparksCo]));
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 3, lines: f.lines(1000) })
      .expect(200);
    // Not asked: the request does not exist for the company.
    await f.gas.get(`${portal}/${made.id}`).expect(404);
    await f.gas
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 3, lines: f.lines(1) })
      .expect(404);
    await f.gas.post(`${portal}/${made.id}/decline`).send({}).expect(404);
    expect((await f.gas.get(portal).expect(200)).body).toEqual([]);
    // A contractor account with no company is refused.
    await f.loose.get(portal).expect(403);
    // The company sees its own quote only, with no comparison fields.
    const mine = (await f.sparks.get(`${portal}/${made.id}`).expect(200)).body;
    expect(mine.quote.totalMinor).toBe(1000 + 20000);
    expect(mine.quote).not.toHaveProperty('lowest');
    expect(JSON.stringify(mine)).not.toContain('Severn');
  });

  it('refuses people without the permission, and bad requests', async () => {
    const f = await fixture();
    const body = { title: 'T', scope: 'S', contractorIds: [f.sparksCo] };
    await f.helpdesk.post('/api/rfqs').send(body).expect(403);
    await f.sparks.post('/api/rfqs').send(body).expect(403);
    await f.manager.get(portal).expect(403);
    await f.manager
      .post('/api/rfqs')
      .send({ ...body, contractorIds: [] })
      .expect(400);
    await f.manager
      .post('/api/rfqs')
      .send({ ...body, contractorIds: [f.sparksCo, f.sparksCo] })
      .expect(400);
    // A company still being onboarded can't be asked.
    await f.manager
      .post('/api/rfqs')
      .send({ ...body, contractorIds: [f.newcomer] })
      .expect(422);
    await f.manager
      .post('/api/rfqs')
      .send({ ...body, workOrderId: '00000000-0000-4000-8000-000000000000' })
      .expect(422);
    await f.manager
      .post('/api/rfqs')
      .send({ ...body, closesAt: '2020-01-01T00:00:00Z' })
      .expect(422);
    const made = await f.rfq();
    // A quote can't go in before the request is sent.
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(404);
    const opened = await f.open(made);
    await f.manager.post(`/api/rfqs/${made.id}/open`).send({ version: opened.version }).expect(422);
    await f.sparks.put(`${portal}/${made.id}/quote`).send({ leadTimeDays: 1, lines: [] }).expect(400);
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: [{ description: 'Huge', quantity: 100000, unitMinor: 100000000 }] })
      .expect(422);
    await f.manager.post(`/api/rfqs/${made.id}/award`).send({ version: opened.version, quoteId: made.id }).expect(422);
  });

  it('lets a company turn a request down, and stops it quoting after', async () => {
    const f = await fixture();
    const made = await f.open(await f.rfq());
    const declined = (await f.gas.post(`${portal}/${made.id}/decline`).send({ note: 'Fully booked' }).expect(201)).body;
    expect(declined).toMatchObject({ invitation: 'declined', canQuote: false });
    await f.gas
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(422);
    const seen = (await f.manager.get(`/api/rfqs/${made.id}`).expect(200)).body;
    expect(seen.invitations.find((entry: { status: string }) => entry.status === 'declined')).toMatchObject({
      declineNote: 'Fully booked',
    });
    // A company that has quoted can't then turn it down.
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(200);
    await f.sparks.post(`${portal}/${made.id}/decline`).send({}).expect(422);
  });

  it('stops quotes after the closing time, and cancels', async () => {
    const f = await fixture();
    const made = await f.open(await f.rfq([f.sparksCo], { closesAt: new Date(Date.now() + 3_600_000).toISOString() }));
    await owner.rfq.update({ where: { id: made.id }, data: { closesAt: new Date(Date.now() - 1000) } });
    const view = (await f.sparks.get(`${portal}/${made.id}`).expect(200)).body;
    expect(view.canQuote).toBe(false);
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(422);
    const detail = (await f.manager.get(`/api/rfqs/${made.id}`).expect(200)).body;
    const cancelled = (
      await f.manager.post(`/api/rfqs/${made.id}/cancel`).send({ version: detail.version }).expect(201)
    ).body;
    expect(cancelled.status).toBe('cancelled');
  });

  it('refuses an award to a company that has since been suspended', async () => {
    const f = await fixture();
    const made = await f.open(await f.rfq([f.sparksCo]));
    const quoted = (
      await f.sparks
        .put(`${portal}/${made.id}/quote`)
        .send({ leadTimeDays: 1, lines: f.lines(1) })
        .expect(200)
    ).body;
    await owner.contractor.update({
      where: { id: f.sparksCo },
      data: { status: 'suspended', suspendedReason: 'manual' },
    });
    const detail = (await f.manager.get(`/api/rfqs/${made.id}`).expect(200)).body;
    await f.manager
      .post(`/api/rfqs/${made.id}/award`)
      .send({ version: detail.version, quoteId: detail.quotes[0].id })
      .expect(422);
    await f.sparks
      .put(`${portal}/${made.id}/quote`)
      .send({ leadTimeDays: 1, lines: f.lines(1) })
      .expect(422);
    expect(quoted.quote.id).toBeTruthy();
  });

  it('hides a linked work order from someone who may not see work orders', async () => {
    const f = await fixture();
    const site = (
      await f.manager.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
    ).body;
    const job = (
      await f.manager
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Replace boiler',
          description: 'The boiler has failed.',
          locationId: site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body;
    const made = await f.rfq(undefined, { workOrderId: job.id });
    expect((await f.manager.get(`/api/rfqs/${made.id}`).expect(200)).body.workOrder).toMatchObject({ id: job.id });
    expect((await f.executive.get(`/api/rfqs/${made.id}`).expect(200)).body.workOrder).toBeNull();
    const listed = (await f.executive.get('/api/rfqs').expect(200)).body;
    expect(listed.find((row: { id: string }) => row.id === made.id).workOrder).toBeNull();
  });

  it('emails the companies when a request opens and when it is awarded, and notes the work order', async () => {
    const f = await fixture();
    const site = (
      await f.manager.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
    ).body;
    const job = (
      await f.manager
        .post('/api/work-orders')
        .send({
          submissionId: randomUUID(),
          title: 'Replace boiler',
          description: 'The boiler has failed.',
          locationId: site.id,
          impact: 1,
          urgency: 1,
        })
        .expect(201)
    ).body;
    const draft = await f.rfq(undefined, { workOrderId: job.id });
    const mailFor = async (subject: string) =>
      (await owner.outboxMessage.findMany({ where: { tenantId: f.mine.tenant.id, topic: 'email.send' } })).filter(
        (message) => JSON.stringify(message.payload).includes(subject),
      );
    // Nothing is sent while it is a draft.
    expect(await mailFor(draft.number)).toHaveLength(0);
    const opened = await f.open(draft);
    expect(await mailFor(`Request for quote ${draft.number}`)).toHaveLength(2);
    for (const co of [f.sparks, f.gas]) {
      await co
        .put(`${portal}/${draft.id}/quote`)
        .send({ leadTimeDays: 7, lines: f.lines(1000) })
        .expect(200);
    }
    const seen = (await f.manager.get(`/api/rfqs/${draft.id}`).expect(200)).body;
    await f.manager
      .post(`/api/rfqs/${draft.id}/award`)
      .send({ version: seen.version, quoteId: seen.quotes[0].id })
      .expect(201);
    expect(await mailFor('your quote was accepted')).toHaveLength(1);
    expect(await mailFor('your quote was not taken up')).toHaveLength(1);
    const notes = await owner.workOrderEntry.findMany({ where: { workOrderId: job.id, kind: 'system' } });
    expect(notes.map((entry) => entry.body)).toEqual([expect.stringContaining(`${draft.number} awarded to`)]);
    expect(opened.status).toBe('open');
  });

  it('refuses another organisation on every route', async () => {
    const f = await fixture();
    const made = await f.open(await f.rfq());
    const detail = (await f.manager.get(`/api/rfqs/${made.id}`).expect(200)).body;
    expect((await f.outsider.get('/api/rfqs').expect(200)).body).toEqual([]);
    await f.outsider.get(`/api/rfqs/${made.id}`).expect(404);
    await f.outsider.post(`/api/rfqs/${made.id}/open`).send({ version: detail.version }).expect(404);
    await f.outsider.post(`/api/rfqs/${made.id}/cancel`).send({ version: detail.version }).expect(404);
    await f.outsider.post(`/api/rfqs/${made.id}/award`).send({ version: detail.version, quoteId: made.id }).expect(404);
    await f.outsider
      .post('/api/rfqs')
      .send({ title: 'T', scope: 'S', contractorIds: [f.sparksCo] })
      .expect(422);
    // Its own contractor account, in another organisation, finds nothing.
    const stranger = await createTestAccount(db, [f.other.tenant.id], undefined, 'contractor');
    const agent = (await signIn(app, stranger.email, stranger.password)).agent as Agent;
    await agent.get(`${portal}/${made.id}`).expect(403);
  });
});

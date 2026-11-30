import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient, withTenant } from '@fmstead/db';
import { createTestAccount, createTestTenant, signIn, startApp } from './helpers';

let app: NestExpressApplication;
const db = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
const rounds = '/api/inspections/rounds';
const runs = '/api/inspections/rounds/runs';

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
  const [admin, tech, otherTech, requester, outsider] = await Promise.all([
    createTestAccount(db, [mine.tenant.id], undefined, 'super_user'),
    createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    createTestAccount(db, [mine.tenant.id], undefined, 'technician'),
    createTestAccount(db, [mine.tenant.id], undefined, 'requester'),
    createTestAccount(db, [other.tenant.id], undefined, 'super_user'),
  ]);
  const logIn = async (a: { email: string; password: string }) => (await signIn(app, a.email, a.password)).agent;
  const [adminA, techA, otherTechA, requesterA, outsiderA] = await Promise.all(
    [admin, tech, otherTech, requester, outsider].map(logIn),
  );
  const site = (
    await adminA!.post('/api/locations').send({ code: 'MAIN', name: 'Main site', kind: 'site' }).expect(201)
  ).body;
  for (const t of [tech, otherTech]) {
    await adminA!
      .put('/api/locations/access/' + t.memberships[0])
      .send({ locationIds: [site.id] })
      .expect(200);
  }
  return {
    adminA: adminA!,
    techA: techA!,
    otherTechA: otherTechA!,
    requesterA: requesterA!,
    outsiderA: outsiderA!,
    site,
    techMembershipId: tech.memberships[0]!,
    tenantId: mine.tenant.id,
    cleanup: async () => {
      await mine.cleanup();
      await other.cleanup();
    },
  };
}

const roundBody = (siteId: string, overrides: Record<string, unknown> = {}) => ({
  name: 'Evening walk',
  locationId: siteId,
  checkpoints: [
    { label: 'Plant room door', required: true },
    { label: 'Car park gate', required: true },
    { label: 'Roof hatch (if safe)', required: false },
  ],
  ...overrides,
});

describe('building rounds', () => {
  it('creates a round with stable checkpoint codes and shows codes only to managers', async () => {
    const f = await fixture();
    try {
      const made = (await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(201)).body;
      expect(made.checkpoints).toHaveLength(3);
      expect(made.checkpoints.map((c: { position: number }) => c.position)).toEqual([0, 1, 2]);
      const codes = made.checkpoints.map((c: { code: string }) => c.code);
      expect(new Set(codes).size).toBe(3);
      expect(codes.every((c: string) => c.length >= 16)).toBe(true);

      const walkerView = (await f.techA.get(`${rounds}/${made.id}`).expect(200)).body;
      expect(walkerView.checkpoints).toHaveLength(3);
      expect(walkerView.checkpoints[0].code).toBeUndefined();
      expect((await f.techA.get(rounds).expect(200)).body[0]).toMatchObject({
        name: 'Evening walk',
        checkpointCount: 3,
      });

      // A name is unique, and a round needs a checkpoint.
      await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(409);
      await f.adminA
        .post(rounds)
        .send(roundBody(f.site.id, { name: 'Empty', checkpoints: [] }))
        .expect(400);
      await f.adminA
        .post(rounds)
        .send(roundBody(f.site.id, { name: 'Odd', checkpoints: [{ label: 'x', extra: 1 }] }))
        .expect(400);
      // The person it is given to must be able to carry out inspections.
      await f.adminA
        .post(rounds)
        .send(roundBody(f.site.id, { name: 'Wrong person', assigneeId: crypto.randomUUID() }))
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('keeps a checkpoint code when the round is edited and retires a checkpoint left out', async () => {
    const f = await fixture();
    try {
      const made = (await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(201)).body;
      const [first, second, third] = made.checkpoints;
      const edited = (
        await f.adminA
          .put(`${rounds}/${made.id}`)
          .send({
            ...roundBody(f.site.id, {
              checkpoints: [
                { id: second.id, label: 'Car park gate (north)', required: true },
                { id: first.id, label: first.label, required: true },
                { label: 'Bin store', required: true },
              ],
            }),
            version: 1,
            active: true,
          })
          .expect(200)
      ).body;
      const live = edited.checkpoints.filter((c: { active: boolean }) => c.active);
      expect(live.map((c: { label: string }) => c.label)).toEqual([
        'Car park gate (north)',
        'Plant room door',
        'Bin store',
      ]);
      expect(live[0].code).toBe(second.code);
      expect(live[1].code).toBe(first.code);
      const retired = edited.checkpoints.find((c: { id: string }) => c.id === third.id);
      expect(retired.active).toBe(false);
      expect((await f.techA.get(`${rounds}/${made.id}`).expect(200)).body.checkpoints).toHaveLength(3);

      // A stale version, and a checkpoint from another round, are refused.
      await f.adminA
        .put(`${rounds}/${made.id}`)
        .send({ ...roundBody(f.site.id), version: 1, active: true })
        .expect(409);
      await f.adminA
        .put(`${rounds}/${made.id}`)
        .send({
          ...roundBody(f.site.id, { checkpoints: [{ id: crypto.randomUUID(), label: 'Not mine' }] }),
          version: 2,
          active: true,
        })
        .expect(422);
    } finally {
      await f.cleanup();
    }
  });

  it('walks a round: scans by code, refuses a foreign or repeated code, and needs every required stop', async () => {
    const f = await fixture();
    try {
      const made = (await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(201)).body;
      const other = (
        await f.adminA
          .post(rounds)
          .send(roundBody(f.site.id, { name: 'Morning walk' }))
          .expect(201)
      ).body;
      const [a, b, optional] = made.checkpoints;
      const run = (await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201)).body;
      expect(run).toMatchObject({ status: 'in_progress', requiredCount: 2, requiredScanned: 0 });
      // Starting again returns the walk already open.
      expect((await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201)).body.id).toBe(run.id);

      // A label from another round is not accepted, and nor is an unknown code.
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code: other.checkpoints[0].code }).expect(422);
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code: 'not-a-real-code-0000' }).expect(404);

      // The code can be sent with the prefix a label carries.
      const first = (
        await f.techA
          .post(`${runs}/${run.id}/scans`)
          .send({ method: 'qr', code: `fmstead:chk:${a.code}` })
          .expect(201)
      ).body;
      expect(first.requiredScanned).toBe(1);
      // A repeat changes nothing.
      const again = (await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'nfc', code: a.code }).expect(201))
        .body;
      expect(again.scans).toHaveLength(1);
      expect(again.scans[0].method).toBe('qr');
      // ...except that a problem reported on a repeat is kept, so it cannot be lost after a clean scan.
      const raised = (
        await f.techA
          .post(`${runs}/${run.id}/scans`)
          .send({ method: 'qr', code: a.code, outcome: 'issue', note: 'Door will not latch' })
          .expect(201)
      ).body;
      expect(raised.scans).toHaveLength(1);
      expect(raised.scans[0]).toMatchObject({ outcome: 'issue', note: 'Door will not latch', method: 'qr' });
      expect(raised.issueCount).toBe(1);

      // Finishing early lists what is missing.
      const early = await f.techA.post(`${runs}/${run.id}/complete`).send({ version: 1 }).expect(422);
      expect(early.body.code).toBe('round_incomplete');
      expect(early.body.missing).toEqual([{ id: b.id, label: b.label }]);

      // A typed-in checkpoint needs a note, and an issue needs a note.
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'manual', checkpointId: b.id }).expect(400);
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'nfc', code: b.code, outcome: 'issue' }).expect(400);
      const flagged = (
        await f.techA
          .post(`${runs}/${run.id}/scans`)
          .send({ method: 'manual', checkpointId: b.id, outcome: 'issue', note: 'Label torn off; gate chain loose' })
          .expect(201)
      ).body;
      expect(flagged).toMatchObject({ requiredScanned: 2, issueCount: 2 });

      // Someone else cannot finish this walk, and a stale version is refused.
      await f.otherTechA.post(`${runs}/${run.id}/complete`).send({ version: 1 }).expect(404);
      await f.techA.post(`${runs}/${run.id}/complete`).send({ version: 9 }).expect(409);
      const done = (
        await f.techA.post(`${runs}/${run.id}/complete`).send({ version: 1, note: 'All quiet' }).expect(201)
      ).body;
      expect(done).toMatchObject({ status: 'completed', endedNote: 'All quiet' });
      expect(done.endedAt).toBeTruthy();

      // A finished walk is read-only.
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code: optional.code }).expect(422);
      await f.techA.post(`${runs}/${run.id}/abandon`).send({ version: 2 }).expect(422);

      // The walk is on record, and the round shows when it was last walked.
      expect((await f.techA.get(`${runs}/${run.id}`).expect(200)).body.scans).toHaveLength(2);
      expect((await f.techA.get(`${runs}?mine=1&status=completed`).expect(200)).body).toHaveLength(1);
      expect((await f.otherTechA.get(runs).expect(200)).body).toEqual([]);
      expect((await f.adminA.get(runs).expect(200)).body).toHaveLength(1);
      expect((await f.adminA.get(`${rounds}/${made.id}`).expect(200)).body.lastWalkedAt).toBe(done.endedAt);
      await f.adminA.get(`${runs}?status=sideways`).expect(400);

      const audited = await withTenant(db, f.tenantId, (tx) =>
        tx.auditEvent.findMany({ where: { action: { startsWith: 'round_run.' } }, select: { action: true } }),
      );
      expect(audited.map((e) => e.action).sort()).toEqual([
        'round_run.complete',
        'round_run.scan_flagged',
        'round_run.scan_flagged',
        'round_run.start',
      ]);
    } finally {
      await f.cleanup();
    }
  });

  it('abandons a walk, keeps its scans, and walks the edited round fresh', async () => {
    const f = await fixture();
    try {
      const made = (await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(201)).body;
      const run = (await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201)).body;
      await f.techA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code: made.checkpoints[0].code }).expect(201);
      const stopped = (
        await f.techA.post(`${runs}/${run.id}/abandon`).send({ version: 1, note: 'Called away' }).expect(201)
      ).body;
      expect(stopped).toMatchObject({ status: 'abandoned', endedNote: 'Called away' });
      expect(stopped.scans).toHaveLength(1);

      // Retiring a stop does not change a walk that already started with it.
      const second = (await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201)).body;
      expect(second.id).not.toBe(run.id);
      await f.adminA
        .put(`${rounds}/${made.id}`)
        .send({
          ...roundBody(f.site.id, { checkpoints: [{ id: made.checkpoints[0].id, label: 'Plant room door' }] }),
          version: 1,
          active: true,
        })
        .expect(200);
      expect((await f.techA.get(`${runs}/${second.id}`).expect(200)).body.checkpoints).toHaveLength(3);
      // The walk keeps the stops it started with, so a stop retired since can still be scanned on it.
      await f.techA
        .post(`${runs}/${second.id}/scans`)
        .send({ method: 'qr', code: made.checkpoints[1].code })
        .expect(201);
    } finally {
      await f.cleanup();
    }
  });

  it('limits a round given to someone, and refuses starting a switched-off round', async () => {
    const f = await fixture();
    try {
      const made = (
        await f.adminA
          .post(rounds)
          .send(roundBody(f.site.id, { assigneeId: f.techMembershipId }))
          .expect(201)
      ).body;
      await f.otherTechA.post(`${rounds}/${made.id}/runs`).send({}).expect(404);
      await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201);
      await f.adminA
        .put(`${rounds}/${made.id}`)
        .send({ ...roundBody(f.site.id, { assigneeId: f.techMembershipId }), version: 1, active: false })
        .expect(200);
      await f.adminA.post(`${rounds}/${made.id}/runs`).send({}).expect(404);
    } finally {
      await f.cleanup();
    }
  });

  it('checks permissions, the plan and other organisations on every endpoint', async () => {
    const f = await fixture();
    const starter = await fixture('starter');
    try {
      const made = (await f.adminA.post(rounds).send(roundBody(f.site.id)).expect(201)).body;
      const run = (await f.techA.post(`${rounds}/${made.id}/runs`).send({}).expect(201)).body;
      const code = made.checkpoints[0].code;

      // Walkers cannot design rounds.
      await f.techA
        .post(rounds)
        .send(roundBody(f.site.id, { name: 'No' }))
        .expect(403);
      await f.techA
        .put(`${rounds}/${made.id}`)
        .send({ ...roundBody(f.site.id), version: 1, active: true })
        .expect(403);
      await f.techA.get(`${rounds}/assignees`).expect(403);
      // Requesters have no access at all.
      for (const call of [
        f.requesterA.get(`${rounds}/assignees`),
        f.requesterA.get(rounds),
        f.requesterA.get(`${rounds}/${made.id}`),
        f.requesterA.get(runs),
        f.requesterA.get(`${runs}/${run.id}`),
        f.requesterA.post(`${rounds}/${made.id}/runs`).send({}),
        f.requesterA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code }),
        f.requesterA.post(`${runs}/${run.id}/complete`).send({ version: 1 }),
        f.requesterA.post(`${runs}/${run.id}/abandon`).send({ version: 1 }),
        f.requesterA.post(rounds).send(roundBody(f.site.id, { name: 'No' })),
      ]) {
        expect((await call).status).toBe(403);
      }
      // Another organisation sees nothing and can change nothing.
      expect((await f.outsiderA.get(rounds).expect(200)).body).toEqual([]);
      expect((await f.outsiderA.get(runs).expect(200)).body).toEqual([]);
      const mine = (await f.adminA.get(`${rounds}/assignees`).expect(200)).body as { id: string }[];
      expect(mine.map((row) => row.id)).toContain(f.techMembershipId);
      const theirs = (await f.outsiderA.get(`${rounds}/assignees`).expect(200)).body as { id: string }[];
      expect(theirs.map((row) => row.id)).not.toContain(f.techMembershipId);
      for (const call of [
        f.outsiderA.get(`${rounds}/${made.id}`),
        f.outsiderA.get(`${runs}/${run.id}`),
        f.outsiderA.put(`${rounds}/${made.id}`).send({ ...roundBody(f.site.id), version: 1, active: true }),
        f.outsiderA.post(`${rounds}/${made.id}/runs`).send({}),
        f.outsiderA.post(`${runs}/${run.id}/scans`).send({ method: 'qr', code }),
        f.outsiderA.post(`${runs}/${run.id}/complete`).send({ version: 1 }),
        f.outsiderA.post(`${runs}/${run.id}/abandon`).send({ version: 1 }),
      ]) {
        expect((await call).status).toBe(404);
      }
      // A round in another organisation cannot use this place.
      await f.outsiderA
        .post(rounds)
        .send(roundBody(f.site.id, { name: 'Cross' }))
        .expect(404);
      // A label from this organisation never resolves in another one's walk.
      const theirSite = (
        await f.outsiderA.post('/api/locations').send({ code: 'T', name: 'Theirs', kind: 'site' }).expect(201)
      ).body;
      const theirRound = (await f.outsiderA.post(rounds).send(roundBody(theirSite.id)).expect(201)).body;
      const theirRun = (await f.outsiderA.post(`${rounds}/${theirRound.id}/runs`).send({}).expect(201)).body;
      await f.outsiderA.post(`${runs}/${theirRun.id}/scans`).send({ method: 'qr', code }).expect(404);
      await f.outsiderA
        .post(`${runs}/${theirRun.id}/scans`)
        .send({ method: 'manual', checkpointId: made.checkpoints[0].id, note: 'x' })
        .expect(404);
      // The feature needs a plan that includes it.
      await starter.adminA.get(rounds).expect(403);
      await starter.adminA.get(runs).expect(403);
      await starter.adminA.get(`${rounds}/assignees`).expect(403);
      await starter.adminA.post(`${rounds}/${made.id}/runs`).send({}).expect(403);
    } finally {
      await f.cleanup();
      await starter.cleanup();
    }
  });
});

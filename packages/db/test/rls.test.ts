/**
 * Proves row-level security holds for the application role (cafm_app), which
 * is what the API connects as. Needs a migrated and seeded database.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient, seedId, withAccount, withTenant, type Tx } from '../src';

const url = process.env.APP_DATABASE_URL;
if (!url) throw new Error('APP_DATABASE_URL is required for the RLS tests');
const db = new PrismaClient({ datasourceUrl: url });
afterAll(() => db.$disconnect());

const demo = seedId('tenant:demo-estates');
const starter = seedId('tenant:starter-demo');

it('isolates location records, paths and site grants and rejects a cross-tenant parent', async () => {
  const site = seedId('location:demo-estates:CDF');
  expect(await db.location.count()).toBe(0);
  expect(await db.locationPath.count()).toBe(0);
  expect(await db.membershipSite.count()).toBe(0);
  const demoSite = await withTenant(db, demo, (tx) => tx.location.findUnique({ where: { id: site } }));
  expect(demoSite?.code).toBe('CDF');
  const starterRows = await withTenant(db, starter, async (tx) => ({
    locations: await tx.location.findMany(),
    paths: await tx.locationPath.findMany(),
    grants: await tx.membershipSite.findMany(),
  }));
  expect(starterRows.locations.map(({ code }) => code)).toEqual(['ST-WH']);
  expect(starterRows.paths).toHaveLength(1);
  expect(starterRows.grants).toEqual([]);
  await expect(
    withTenant(db, starter, (tx) =>
      tx.location.create({
        data: { tenantId: starter, parentId: site, code: 'OUTSIDE', name: 'Outside', kind: 'space' },
      }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
});

it('isolates assets and classes, and rejects a cross-tenant location, parent or class', async () => {
  const boilerClass = seedId('asset-class:demo-estates:BOILER');
  expect(await db.asset.count()).toBe(0);
  expect(await db.assetClass.count()).toBe(0);
  const demoAssets = await withTenant(db, demo, (tx) => tx.asset.findMany({ include: { class: true } }));
  expect(demoAssets).toHaveLength(10);
  const boilerAsset = demoAssets.find(({ number }) => number === 'AST-00003');
  expect(boilerAsset).toMatchObject({ name: 'Boiler 2', class: { code: 'BOILER' } });
  const boiler = boilerAsset!.id;
  const starterRows = await withTenant(db, starter, async (tx) => ({
    assets: await tx.asset.findMany(),
    classes: await tx.assetClass.findMany(),
    demoAsset: await tx.asset.findUnique({ where: { id: boiler } }),
  }));
  expect(starterRows.assets.map(({ name }) => name)).toEqual(['Dock leveller 1']);
  expect(starterRows.classes).toHaveLength(13);
  expect(starterRows.demoAsset).toBeNull();
  const starterSite = seedId('location:starter-demo:ST-WH');
  const demoSite = seedId('location:demo-estates:CDF');
  const create = (data: { locationId?: string; parentId?: string; classId?: string }) =>
    withTenant(db, starter, (tx) =>
      tx.asset.create({
        data: { tenantId: starter, locationId: starterSite, number: 'X-1', name: 'Outside', ...data },
      }),
    );
  await expect(create({ locationId: demoSite })).rejects.toThrow(/Foreign key constraint/);
  await expect(create({ parentId: boiler })).rejects.toThrow(/Foreign key constraint/);
  await expect(create({ classId: boilerClass })).rejects.toThrow(/Foreign key constraint/);
});

it('isolates what assets serve, and refuses links across organisations, to nothing, to two things or to itself', async () => {
  expect(await db.assetServes.count()).toBe(0);
  const demoLinks = await withTenant(db, demo, (tx) => tx.assetServes.findMany({ include: { asset: true } }));
  expect(demoLinks.length).toBeGreaterThanOrEqual(5);
  expect(demoLinks.some(({ asset }) => asset.name === 'LTHW heating system')).toBe(true);
  expect(await withTenant(db, starter, (tx) => tx.assetServes.count())).toBe(0);

  const starterAsset = await withTenant(db, starter, (tx) => tx.asset.findFirstOrThrow());
  const demoAsset = demoLinks[0]!.assetId;
  const demoSite = seedId('location:demo-estates:CDF');
  const link = (data: Record<string, unknown>) =>
    withTenant(db, starter, (tx) =>
      tx.assetServes.create({ data: { tenantId: starter, assetId: starterAsset.id, ...data } as never }),
    );
  await expect(link({ locationId: demoSite })).rejects.toThrow(/Foreign key constraint/);
  await expect(link({ servedAssetId: demoAsset })).rejects.toThrow(/Foreign key constraint/);
  await expect(link({})).rejects.toThrow(/asset_serves_one_target/);
  await expect(
    link({ locationId: seedId('location:starter-demo:ST-WH'), servedAssetId: starterAsset.id }),
  ).rejects.toThrow(/asset_serves_one_target|asset_serves_not_self/);
  await expect(link({ servedAssetId: starterAsset.id })).rejects.toThrow(/asset_serves_not_self/);

  // A place can be named once per asset.
  const site = seedId('location:starter-demo:ST-WH');
  await withTenant(db, starter, (tx) =>
    tx.assetServes.create({ data: { tenantId: starter, assetId: starterAsset.id, locationId: site } }),
  );
  try {
    await expect(link({ locationId: site })).rejects.toThrow(/Unique constraint/);
  } finally {
    await withTenant(db, starter, (tx) => tx.assetServes.deleteMany({ where: { assetId: starterAsset.id } }));
  }
});

it('refuses locations the database rules forbid, whatever the API checks', async () => {
  const make = (code: string, data: Record<string, unknown>) =>
    withTenant(db, starter, (tx) =>
      tx.location.create({ data: { tenantId: starter, code, name: 'Rule', kind: 'site', ...data } }),
    );
  await expect(make('RULE-1', { kind: 'campus' })).rejects.toThrow(/location_kind_check/);
  await expect(make('RULE-2', { status: 'demolished' })).rejects.toThrow(/location_status_check/);
  await expect(make('RULE-3', { version: 0 })).rejects.toThrow(/location_version_check/);
  await expect(make('RULE-4', { name: '  ' })).rejects.toThrow(/location_text_check/);
  await expect(make('  ', {})).rejects.toThrow(/location_text_check/);
});

it('refuses assets the database rules forbid, whatever the API checks', async () => {
  const site = seedId('location:starter-demo:ST-WH');
  const make = (n: number, data: Record<string, unknown>) =>
    withTenant(db, starter, (tx) =>
      tx.asset.create({ data: { tenantId: starter, locationId: site, number: `RULE-${n}`, name: 'Rule', ...data } }),
    );
  await expect(make(1, { status: 'broken' })).rejects.toThrow(/asset_status_check/);
  await expect(make(2, { criticality: 'urgent' })).rejects.toThrow(/asset_criticality_check/);
  await expect(make(3, { condition: 'E' })).rejects.toThrow(/asset_condition_check/);
  await expect(make(4, { replacementCostMinor: -1 })).rejects.toThrow(/asset_cost_check/);
  await expect(make(5, { currency: 'pounds' })).rejects.toThrow(/asset_currency_check/);
  await expect(make(6, { expectedLifeYears: 0 })).rejects.toThrow(/asset_life_check/);
  // A reference is never reused within a tenant.
  await expect(make(7, { number: 'AST-00001' })).rejects.toThrow(/Unique constraint/);
});

describe('row-level security on membership', () => {
  it('connects as a role that cannot bypass RLS', async () => {
    const [row] = await db.$queryRaw<{ rolbypassrls: boolean; rolsuper: boolean }[]>`
      SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user`;
    expect(row).toEqual({ rolbypassrls: false, rolsuper: false });
  });

  it('returns nothing when no tenant is set (fails closed)', async () => {
    expect(await db.membership.count()).toBe(0);
  });

  it('returns only the current tenant’s rows', async () => {
    const rows = await withTenant(db, starter, (tx) => tx.membership.findMany());
    expect(rows.length).toBeGreaterThan(0);
    expect(new Set(rows.map((r) => r.tenantId))).toEqual(new Set([starter]));
  });

  it('cannot read another tenant’s row even by id', async () => {
    const demoRow = seedId('membership:demo-estates:superuser');
    const found = await withTenant(db, starter, (tx) => tx.membership.findUnique({ where: { id: demoRow } }));
    expect(found).toBeNull();
  });

  it('cannot write a row into another tenant', async () => {
    const write = withTenant(db, starter, (tx) =>
      tx.membership.create({
        data: { tenantId: demo, accountId: seedId('account:starter'), role: 'requester', licence: 'requester' },
      }),
    );
    await expect(write).rejects.toThrow(/row-level security/);
  });

  it('cannot move a row into another tenant', async () => {
    const id = seedId('membership:starter-demo:starter');
    const move = withTenant(db, starter, (tx) => tx.membership.update({ where: { id }, data: { tenantId: demo } }));
    await expect(move).rejects.toThrow(/row-level security/);
  });

  it('lets an account see only its own memberships during sign-in', async () => {
    const rows = await withAccount(db, seedId('account:technician'), (tx) => tx.membership.findMany());
    expect(rows.map((r) => r.id)).toEqual([seedId('membership:demo-estates:technician')]);
  });

  it('never lets the sign-in (account) context change memberships', async () => {
    const accountId = seedId('account:technician');
    const changed = await withAccount(db, accountId, async (tx) => ({
      updated: (await tx.membership.updateMany({ where: { accountId }, data: { role: 'super_user' } })).count,
      deleted: (await tx.membership.deleteMany({ where: { accountId } })).count,
    }));
    expect(changed).toEqual({ updated: 0, deleted: 0 });
    const insert = withAccount(db, accountId, (tx) =>
      tx.membership.create({ data: { tenantId: starter, accountId, role: 'super_user', licence: 'full' } }),
    );
    await expect(insert).rejects.toThrow(/row-level security/);
  });

  it('cannot read or change the migration history', async () => {
    await expect(db.$queryRaw`SELECT count(*) FROM "_prisma_migrations"`).rejects.toThrow(/permission denied/);
  });

  it('does not leak the tenant context to the next transaction', async () => {
    await withTenant(db, demo, (tx) => tx.membership.count());
    expect(await db.membership.count()).toBe(0);
  });

  it('rejects a tenant id that is not a UUID', async () => {
    await expect(withTenant(db, "x' OR 1=1 --", (tx) => tx.membership.count())).rejects.toThrow(/UUID/);
  });
});

describe('row-level security on access, audit and outbox tables', () => {
  it('roles are isolated per tenant', async () => {
    const roles = await withTenant(db, starter, (tx) => tx.role.findMany());
    expect(roles.length).toBeGreaterThan(0);
    expect(new Set(roles.map((r) => r.tenantId))).toEqual(new Set([starter]));
    const write = withTenant(db, starter, (tx) =>
      tx.role.create({ data: { tenantId: demo, key: 'custom_x', name: 'X', permissions: [] } }),
    );
    await expect(write).rejects.toThrow(/row-level security/);
  });

  it('audit events are append-only for the app', async () => {
    const event = await withTenant(db, starter, (tx) =>
      tx.auditEvent.create({ data: { tenantId: starter, action: 'test.rls', entityType: 'test' } }),
    );
    const update = withTenant(db, starter, (tx) =>
      tx.auditEvent.update({ where: { id: event.id }, data: { action: 'forged' } }),
    );
    await expect(update).rejects.toThrow(/permission denied/);
    const remove = withTenant(db, starter, (tx) => tx.auditEvent.deleteMany({ where: { id: event.id } }));
    await expect(remove).rejects.toThrow(/permission denied/);
  });

  it('the outbox can only be claimed and completed through its functions', async () => {
    const msg = await withTenant(db, starter, (tx) =>
      tx.outboxMessage.create({ data: { tenantId: starter, topic: 'test.rls', payload: { n: 1 } } }),
    );
    const edit = withTenant(db, starter, (tx) =>
      tx.outboxMessage.update({ where: { id: msg.id }, data: { topic: 'x' } }),
    );
    await expect(edit).rejects.toThrow(/permission denied/);
    // Claimed across tenants without any tenant set, then completed.
    const claimed = await db.$queryRaw<{ id: string; attempts: number }[]>`SELECT id, attempts FROM claim_outbox(100)`;
    expect(claimed.find((c) => c.id === msg.id)?.attempts).toBe(1);
    await db.$executeRaw`SELECT complete_outbox(${msg.id}::uuid, NULL)`;
    const again = await db.$queryRaw<{ id: string }[]>`SELECT id FROM claim_outbox(100)`;
    expect(again.find((c) => c.id === msg.id)).toBeUndefined();
  });

  it('audit events and entitlement overrides are visible only to their own organisation', async () => {
    const event = await withTenant(db, starter, (tx) =>
      tx.auditEvent.create({ data: { tenantId: starter, action: 'test.rls.isolation', entityType: 'test' } }),
    );
    const seen = (tx: Tx) => tx.auditEvent.findMany({ where: { id: event.id } });
    expect(await withTenant(db, starter, seen)).toHaveLength(1);
    expect(await withTenant(db, demo, seen)).toEqual([]);
    expect(await seen(db)).toEqual([]);
    // Overrides are written by the owner role (the platform CLI); the app reads only its own organisation's.
    const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
    try {
      const row = await owner.tenantEntitlement.create({
        data: { tenantId: starter, feature: 'rls_isolation_check', enabled: true },
      });
      const found = (tx: Tx) => tx.tenantEntitlement.findMany({ where: { id: row.id } });
      expect(await withTenant(db, starter, found)).toHaveLength(1);
      expect(await withTenant(db, demo, found)).toEqual([]);
      expect(await found(db)).toEqual([]);
      await owner.tenantEntitlement.delete({ where: { id: row.id } });
    } finally {
      await owner.$disconnect();
    }
  });

  it('entitlement overrides are read-only for the app', async () => {
    const write = withTenant(db, starter, (tx) =>
      tx.tenantEntitlement.create({ data: { tenantId: starter, feature: 'space', enabled: true } }),
    );
    await expect(write).rejects.toThrow(/permission denied/);
  });
});

describe('every tenant table is protected', () => {
  // Platform tables with an optional tenant_id that are deliberately not RLS-scoped
  // (ADR 0004: accounts, sessions and sign-in events are global). Adding to this
  // list needs a reason in review.
  const PLATFORM_TABLES = ['auth_event', 'captured_email', 'session'];

  it('isolates retention policies and legal holds, and allows one active hold per record', async () => {
    const dataType = `rls-${randomUUID()}`;
    const entityId = randomUUID();
    const policy = await withTenant(db, demo, (tx) =>
      tx.retentionPolicy.create({ data: { tenantId: demo, dataType, retentionDays: 400 } }),
    );
    const hold = await withTenant(db, demo, (tx) =>
      tx.legalHold.create({ data: { tenantId: demo, entityType: 'asset', entityId, reason: 'rls test' } }),
    );
    try {
      expect(await withTenant(db, starter, (tx) => tx.retentionPolicy.count({ where: { dataType } }))).toBe(0);
      expect(await withTenant(db, starter, (tx) => tx.legalHold.count({ where: { entityId } }))).toBe(0);
      expect(
        await withTenant(db, starter, (tx) =>
          tx.legalHold.updateMany({ where: { id: hold.id }, data: { reason: 'x' } }),
        ),
      ).toEqual({ count: 0 });
      expect(await withTenant(db, starter, (tx) => tx.legalHold.deleteMany({ where: { id: hold.id } }))).toEqual({
        count: 0,
      });
      expect(
        await withTenant(db, starter, (tx) => tx.retentionPolicy.deleteMany({ where: { id: policy.id } })),
      ).toEqual({ count: 0 });
      await expect(
        withTenant(db, starter, (tx) =>
          tx.legalHold.create({ data: { tenantId: demo, entityType: 'asset', entityId, reason: 'z' } }),
        ),
      ).rejects.toThrow(/row-level security/);
      await expect(
        withTenant(db, demo, (tx) =>
          tx.legalHold.create({ data: { tenantId: demo, entityType: 'asset', entityId, reason: 'again' } }),
        ),
      ).rejects.toThrow(/Unique constraint/);
      await expect(
        withTenant(db, demo, (tx) =>
          tx.retentionPolicy.create({ data: { tenantId: demo, dataType, retentionDays: 1 } }),
        ),
      ).rejects.toThrow(/Unique constraint/);
    } finally {
      await withTenant(db, demo, async (tx) => {
        await tx.legalHold.deleteMany({ where: { id: hold.id } });
        await tx.retentionPolicy.deleteMany({ where: { id: policy.id } });
      });
    }
  });

  it('has row-level security on every table with a tenant_id column', async () => {
    const rows = await db.$queryRaw<{ table_name: string; rls: boolean }[]>`
      SELECT c.table_name, cl.relrowsecurity AS rls
      FROM information_schema.columns c
      JOIN pg_class cl ON cl.relname = c.table_name
      JOIN pg_namespace n ON n.oid = cl.relnamespace AND n.nspname = c.table_schema
      WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id'`;
    const unprotected = rows.filter((r) => !r.rls && !PLATFORM_TABLES.includes(r.table_name)).map((r) => r.table_name);
    expect(rows.length).toBeGreaterThan(5);
    expect(unprotected).toEqual([]);
  });

  it('invites are isolated per tenant and only findable by exact token hash', async () => {
    const invite = await withTenant(db, demo, (tx) =>
      tx.invite.create({
        data: {
          tenantId: demo,
          email: 'rls@test.example',
          role: 'requester',
          licence: 'requester',
          tokenHash: `rls-${Date.now()}`,
          expiresAt: new Date(Date.now() + 60_000),
        },
      }),
    );
    expect(await withTenant(db, starter, (tx) => tx.invite.findUnique({ where: { id: invite.id } }))).toBeNull();
    const found = await db.$queryRaw<{ tenant_id: string }[]>`SELECT tenant_id FROM find_invite(${invite.tokenHash})`;
    expect(found).toEqual([{ tenant_id: demo }]);
    expect(await db.$queryRaw<unknown[]>`SELECT * FROM find_invite('nope')`).toEqual([]);
    await withTenant(db, demo, (tx) => tx.invite.delete({ where: { id: invite.id } }));
  });
});

it('isolates Helpdesk catalogue, requests and notifications and denies a cross-tenant location', async () => {
  const [types, requests, notices] = await Promise.all([
    db.requestType.count(),
    db.serviceRequest.count(),
    db.notification.count(),
  ]);
  expect([types, requests, notices]).toEqual([0, 0, 0]);
  expect(await withTenant(db, demo, (tx) => tx.serviceRequest.count())).toBeGreaterThan(0);
  const starterType = await withTenant(db, starter, (tx) => tx.requestType.findFirstOrThrow());
  const foreignLocation = seedId('location:demo-estates:CDF');
  await expect(
    withTenant(db, starter, (tx) =>
      tx.serviceRequest.create({
        data: {
          tenantId: starter,
          number: 'REQ-T1',
          title: 'Outside',
          description: 'Outside',
          locationId: foreignLocation,
          typeId: starterType.id,
          status: 'new',
          channel: 'portal',
          impact: 2,
          urgency: 2,
          priority: 3,
          submissionKey: 'foreign-location',
          submissionHash: 'test',
        },
      }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  expect(await withTenant(db, starter, (tx) => tx.notification.count())).toBe(0);
});

it('isolates work orders and their timeline and refuses foreign locations, requests and people', async () => {
  expect([await db.workOrder.count(), await db.workOrderEntry.count()]).toEqual([0, 0]);
  const [jobs, entries] = await withTenant(db, demo, (tx) =>
    Promise.all([tx.workOrder.count(), tx.workOrderEntry.count()]),
  );
  expect(jobs).toBeGreaterThan(0);
  expect(entries).toBeGreaterThan(0);
  expect(await withTenant(db, starter, (tx) => Promise.all([tx.workOrder.count(), tx.workOrderEntry.count()]))).toEqual(
    [0, 0],
  );

  const base = {
    tenantId: starter,
    title: 'Outside',
    description: 'Outside',
    impact: 2,
    urgency: 2,
    priority: 3,
    submissionHash: 'test',
  };
  const starterLocation = await withTenant(db, starter, (tx) => tx.location.findFirstOrThrow());
  const demoRequest = seedId('request:demo-estates:REQ-10480');
  const demoTechnician = seedId('membership:demo-estates:technician');
  const make = (data: object) =>
    withTenant(db, starter, (tx) =>
      tx.workOrder.create({
        data: {
          ...base,
          number: 'WO-T-' + randomUUID().slice(0, 8),
          submissionKey: randomUUID(),
          locationId: starterLocation.id,
          ...data,
        } as never,
      }),
    );
  await expect(make({ locationId: seedId('location:demo-estates:CDF') })).rejects.toThrow(/Foreign key constraint/);
  await expect(make({ requestId: demoRequest })).rejects.toThrow(/Foreign key constraint/);
  await expect(make({ assigneeId: demoTechnician })).rejects.toThrow(/Foreign key constraint/);
  // The database refuses states the API never produces.
  await expect(make({ status: 'Not a key' })).rejects.toThrow(/work_order_status_valid/);
  await expect(make({ status: 'paused' })).rejects.toThrow(/work_order_pause_valid/);
  await expect(make({ priority: 9 })).rejects.toThrow(/work_order_levels_valid/);
  await expect(make({ title: '   ' })).rejects.toThrow(/work_order_text_valid/);

  // A notification cannot point at another organisation's job either.
  const someone = await withTenant(db, starter, (tx) => tx.membership.findFirstOrThrow());
  await expect(
    withTenant(db, starter, (tx) =>
      tx.notification.create({
        data: {
          tenantId: starter,
          workOrderId: seedId('work-order:demo-estates:WO-10412'),
          recipientId: someone.id,
          eventKey: 'foreign-' + randomUUID(),
          title: 'Foreign',
          body: 'Foreign',
        },
      }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  // A notification points at one thing at most.
  await expect(
    withTenant(db, demo, (tx) =>
      tx.notification.create({
        data: {
          tenantId: demo,
          workOrderId: seedId('work-order:demo-estates:WO-10412'),
          requestId: seedId('request:demo-estates:REQ-10480'),
          eventKey: 'two-targets-' + randomUUID(),
          title: 'Two',
          body: 'Two',
        },
      }),
    ),
  ).rejects.toThrow(/notification_one_target/);
  // A job in one organisation cannot be written to from another, nor can a timeline entry point at it.
  const demoJob = await withTenant(db, demo, (tx) => tx.workOrder.findFirstOrThrow());
  await expect(
    withTenant(db, starter, (tx) =>
      tx.workOrderEntry.create({ data: { tenantId: starter, workOrderId: demoJob.id, kind: 'comment', body: 'Hi' } }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  expect(
    await withTenant(db, starter, (tx) => tx.workOrder.updateMany({ where: { id: demoJob.id }, data: { title: 'x' } })),
  ).toEqual({ count: 0 });
});

it('isolates work order costs and refuses figures the API never produces', async () => {
  expect(await db.workOrderCost.count()).toBe(0);
  // Other tests add costs to jobs of their own, so look at the seeded boiler job.
  const boiler = { workOrderId: seedId('work-order:demo-estates:WO-10412') };
  const [costs, total] = await withTenant(db, demo, async (tx) => [
    await tx.workOrderCost.count({ where: boiler }),
    (await tx.workOrderCost.aggregate({ where: boiler, _sum: { amountMinor: true } }))._sum.amountMinor,
  ]);
  expect(costs).toBe(3);
  // The demo boiler job: 2.5 hours at £46.00, a £48.90 valve and a £22.50 sealing kit.
  expect(total).toBe(18_640);
  expect(await withTenant(db, starter, (tx) => tx.workOrderCost.count())).toBe(0);

  const job = await withTenant(db, demo, (tx) =>
    tx.workOrder.findUniqueOrThrow({ where: { id: seedId('work-order:demo-estates:WO-10412') } }),
  );
  expect(job).toMatchObject({ currency: 'GBP', nteMinor: 75_000 });
  const cost = (tenantId: string, data: object = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.workOrderCost.create({
        data: {
          tenantId,
          workOrderId: job.id,
          kind: 'expense',
          description: 'Parking',
          quantityMilli: 1000,
          unitCostMinor: 650,
          amountMinor: 650,
          incurredOn: new Date('2026-11-23T00:00:00Z'),
          ...data,
        } as never,
      }),
    );
  // A cost cannot be put on another organisation's job.
  await expect(cost(starter)).rejects.toThrow(/Foreign key constraint/);
  expect(
    await withTenant(db, starter, (tx) => tx.workOrderCost.deleteMany({ where: { workOrderId: job.id } })),
  ).toEqual({ count: 0 });
  // Nor can the database hold a negative amount, an unknown kind, labour with no type, or an overrun with no reason.
  await expect(cost(demo, { amountMinor: -1 })).rejects.toThrow(/work_order_cost_amounts_valid/);
  await expect(cost(demo, { quantityMilli: 0 })).rejects.toThrow(/work_order_cost_amounts_valid/);
  await expect(cost(demo, { amountMinor: 1_000_000_001 })).rejects.toThrow(/work_order_cost_amounts_valid/);
  await expect(cost(demo, { kind: 'bribe' })).rejects.toThrow(/work_order_cost_kind_valid/);
  await expect(cost(demo, { kind: 'labour' })).rejects.toThrow(/work_order_cost_labour_valid/);
  await expect(cost(demo, { labourType: 'on_site' })).rejects.toThrow(/work_order_cost_labour_valid/);
  await expect(cost(demo, { overNte: true })).rejects.toThrow(/work_order_cost_override_valid/);
  await expect(cost(demo, { overNteReason: 'Agreed' })).rejects.toThrow(/work_order_cost_override_valid/);
  await expect(cost(demo, { description: '  ' })).rejects.toThrow(/work_order_cost_text_valid/);
  await expect(
    withTenant(db, demo, (tx) => tx.workOrder.updateMany({ where: { id: job.id }, data: { currency: 'pounds' } })),
  ).rejects.toThrow(/work_order_currency_valid/);
  await expect(
    withTenant(db, demo, (tx) => tx.workOrder.updateMany({ where: { id: job.id }, data: { nteMinor: -1 } })),
  ).rejects.toThrow(/work_order_nte_valid/);
});

it('isolates checklists, sign-offs and job photos and refuses answers the API never produces', async () => {
  for (const count of [
    db.checklistTemplate.count(),
    db.workOrderChecklist.count(),
    db.workOrderChecklistItem.count(),
    db.workOrderSignature.count(),
  ]) {
    expect(await count).toBe(0);
  }
  const boilerJob = seedId('work-order:demo-estates:WO-10412');
  const checklist = seedId('work-order-checklist:demo-estates:boiler');
  // The demo boiler job has the plant room checklist, all answered, and the organisation keeps three templates.
  const seen = await withTenant(db, demo, async (tx) => ({
    templates: await tx.checklistTemplate.count({ where: { active: true } }),
    steps: await tx.workOrderChecklistItem.count({ where: { checklistId: checklist } }),
    waiting: await tx.workOrderChecklistItem.count({ where: { checklistId: checklist, required: true, answer: null } }),
  }));
  expect(seen).toEqual({ templates: 3, steps: 5, waiting: 0 });
  expect(
    await withTenant(db, starter, async (tx) => [
      await tx.checklistTemplate.count(),
      await tx.workOrderChecklist.count(),
      await tx.workOrderChecklistItem.count(),
    ]),
  ).toEqual([0, 0, 0]);
  expect(
    await withTenant(db, starter, (tx) =>
      tx.workOrderChecklistItem.updateMany({ where: { checklistId: checklist }, data: { label: 'x' } }),
    ),
  ).toEqual({ count: 0 });

  // A checklist cannot be put on another organisation's job, nor a step on another organisation's checklist.
  await expect(
    withTenant(db, starter, (tx) =>
      tx.workOrderChecklist.create({ data: { tenantId: starter, workOrderId: boilerJob, title: 'Theirs' } }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  const step = (tenantId: string, data: object = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.workOrderChecklistItem.create({
        data: { tenantId, checklistId: checklist, position: 99, kind: 'tick', label: 'Extra', ...data } as never,
      }),
    );
  await expect(step(starter)).rejects.toThrow(/Foreign key constraint/);
  // Nor can the database hold an answer that does not fit its kind, an unanswered step with a time, or a failure
  // with no reason.
  const answered = new Date('2026-11-23T10:00:00Z');
  await expect(step(demo, { kind: 'tickle' })).rejects.toThrow(/work_order_checklist_item_kind_valid/);
  await expect(step(demo, { kind: 'tick', answer: 'yes', answeredAt: answered })).rejects.toThrow(
    /work_order_checklist_item_answer_valid/,
  );
  await expect(step(demo, { kind: 'pass_fail', answer: 'maybe', answeredAt: answered })).rejects.toThrow(
    /work_order_checklist_item_answer_valid/,
  );
  await expect(step(demo, { kind: 'pass_fail', answer: 'fail', answeredAt: answered })).rejects.toThrow(
    /work_order_checklist_item_answer_valid/,
  );
  await expect(step(demo, { kind: 'number', answer: '1,4', answeredAt: answered })).rejects.toThrow(
    /work_order_checklist_item_answer_valid/,
  );
  await expect(step(demo, { kind: 'tick', answer: 'done' })).rejects.toThrow(/work_order_checklist_item_answer_valid/);
  await expect(step(demo, { kind: 'tick', answeredAt: answered })).rejects.toThrow(
    /work_order_checklist_item_answer_valid/,
  );
  await expect(step(demo, { kind: 'tick', unit: 'bar' })).rejects.toThrow(/work_order_checklist_item_text_valid/);
  await expect(step(demo, { label: ' ' })).rejects.toThrow(/work_order_checklist_item_text_valid/);
  await expect(
    withTenant(db, demo, (tx) =>
      tx.workOrderChecklist.create({ data: { tenantId: demo, workOrderId: boilerJob, title: 'X', gate: 'sometimes' } }),
    ),
  ).rejects.toThrow(/work_order_checklist_gate_valid/);
  await expect(
    withTenant(db, demo, (tx) => tx.checklistTemplate.create({ data: { tenantId: demo, name: 'Empty', items: [] } })),
  ).rejects.toThrow(/checklist_template_items_valid/);
  await expect(
    withTenant(db, demo, (tx) =>
      tx.workOrderSignature.create({
        data: { tenantId: demo, workOrderId: boilerJob, role: 'witness', signerName: 'X', attachmentId: randomUUID() },
      }),
    ),
  ).rejects.toThrow(/work_order_signature_role_valid/);

  // A file belongs to exactly one record, and only a job's photo has a phase and a caption.
  const file = (data: object) =>
    withTenant(db, demo, (tx) =>
      tx.recordAttachment.create({
        data: {
          tenantId: demo,
          filename: 'a.png',
          mediaType: 'image/png',
          byteLength: 1,
          checksum: 'x',
          ...data,
        } as never,
      }),
    );
  await expect(file({ workOrderId: boilerJob, assetId: seedId('asset:demo-estates:boiler-2') })).rejects.toThrow(
    /record_attachment_parent_check/,
  );
  await expect(file({ workOrderId: boilerJob, phase: 'during' })).rejects.toThrow(/record_attachment_phase_valid/);
  await expect(file({ workOrderId: boilerJob, caption: 'x'.repeat(151) })).rejects.toThrow(
    /record_attachment_caption_valid/,
  );
  await expect(file({ requestId: randomUUID(), phase: 'before' })).rejects.toThrow(/record_attachment_/);
  // An inspection's file names the question it answers, and only an inspection's file does.
  await expect(file({ inspectionId: randomUUID() })).rejects.toThrow(/record_attachment_inspection_item_check/);
  await expect(file({ workOrderId: boilerJob, inspectionItemKey: 'doors' })).rejects.toThrow(
    /record_attachment_inspection_item_check/,
  );
  await expect(file({ inspectionId: randomUUID(), inspectionItemKey: 'k'.repeat(41) })).rejects.toThrow(
    /record_attachment_inspection_item_check/,
  );
  await expect(
    file({ workOrderId: boilerJob, inspectionId: randomUUID(), inspectionItemKey: 'doors' }),
  ).rejects.toThrow(/record_attachment_parent_check/);
  // A certificate's file can't also belong to another record.
  await expect(
    file({ complianceCertificateId: randomUUID(), assetId: seedId('asset:demo-estates:boiler-2') }),
  ).rejects.toThrow(/record_attachment_parent_check/);
});

it('isolates planned maintenance and refuses schedules the API never produces', async () => {
  for (const count of [db.ppmTaskTemplate.count(), db.ppmSchedule.count(), db.ppmScheduleAsset.count()]) {
    expect(await count).toBe(0);
  }
  // The demo estate has its maintenance library and schedules, and no other organisation sees them.
  const seen = await withTenant(db, demo, async (tx) => ({
    templates: await tx.ppmTaskTemplate.count({ where: { active: true } }),
    schedules: await tx.ppmSchedule.count({
      where: { number: { in: ['PPM-0142', 'PPM-0143', 'PPM-0144', 'PPM-0145', 'PPM-0146'] } },
    }),
    boilerAssets: await tx.ppmScheduleAsset.count({ where: { schedule: { number: 'PPM-0142' } } }),
  }));
  expect(seen.templates).toBeGreaterThanOrEqual(4);
  expect(seen).toMatchObject({ schedules: 5, boilerAssets: 2 });
  expect(
    await withTenant(db, starter, async (tx) => [
      await tx.ppmTaskTemplate.count(),
      await tx.ppmSchedule.count(),
      await tx.ppmScheduleAsset.count(),
    ]),
  ).toEqual([0, 0, 0]);
  const boiler = seedId('ppm-schedule:demo-estates:boiler');
  expect(
    await withTenant(db, starter, (tx) => tx.ppmSchedule.updateMany({ where: { id: boiler }, data: { title: 'x' } })),
  ).toEqual({ count: 0 });
  expect(
    await withTenant(db, starter, (tx) => tx.ppmScheduleAsset.deleteMany({ where: { scheduleId: boiler } })),
  ).toEqual({ count: 0 });

  const base = {
    title: 'Check',
    freqType: 'calendar',
    calendarUnit: 'month',
    interval: 1,
    startsOn: new Date('2026-12-01T00:00:00Z'),
    durationMinutes: 60,
  };
  const schedule = (tenantId: string, data: object = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.ppmSchedule.create({
        data: { tenantId, number: 'PPM-' + randomUUID().slice(0, 8), ...base, ...data } as never,
      }),
    );
  // A schedule can't point at another organisation's task, or put an asset from another organisation on it.
  const task = seedId('ppm-template:demo-estates:boiler');
  await expect(schedule(starter, { templateId: task })).rejects.toThrow(/Foreign key constraint/);
  const boilerAsset = (
    await withTenant(db, demo, (tx) => tx.ppmScheduleAsset.findFirstOrThrow({ where: { scheduleId: boiler } }))
  ).assetId;
  const starterSchedule = await schedule(starter);
  await expect(
    withTenant(db, starter, (tx) =>
      tx.ppmScheduleAsset.create({ data: { tenantId: starter, scheduleId: starterSchedule.id, assetId: boilerAsset } }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  await withTenant(db, starter, (tx) => tx.ppmSchedule.delete({ where: { id: starterSchedule.id } }));
  // Nor can the database hold a frequency that makes no sense, a meter schedule that is not floating, an unknown
  // criticality or a lead time outside the limits.
  const frequency = /ppm_schedule_frequency_valid/;
  await expect(schedule(demo, { calendarUnit: 'fortnight' })).rejects.toThrow(frequency);
  await expect(schedule(demo, { interval: 0 })).rejects.toThrow(frequency);
  await expect(schedule(demo, { interval: null })).rejects.toThrow(frequency);
  await expect(schedule(demo, { meterName: 'Run hours' })).rejects.toThrow(frequency);
  await expect(
    schedule(demo, {
      freqType: 'meter',
      calendarUnit: null,
      interval: null,
      meterName: 'Run hours',
      meterInterval: '100',
    }),
  ).rejects.toThrow(frequency);
  await expect(
    schedule(demo, {
      freqType: 'meter',
      calendarUnit: null,
      interval: null,
      meterName: 'Run hours',
      meterInterval: '0',
      mode: 'floating',
    }),
  ).rejects.toThrow(frequency);
  await expect(schedule(demo, { mode: 'sometimes' })).rejects.toThrow(/ppm_schedule_mode_valid/);
  await expect(schedule(demo, { criticality: 'vital' })).rejects.toThrow(/ppm_schedule_criticality_valid/);
  await expect(schedule(demo, { leadDays: 400 })).rejects.toThrow(/ppm_schedule_lead_valid/);
  await expect(schedule(demo, { durationMinutes: 1 })).rejects.toThrow(/ppm_schedule_duration_valid/);
  await expect(schedule(demo, { priority: 5 })).rejects.toThrow(/ppm_schedule_priority_valid/);
  await expect(schedule(demo, { estimatedCostMinor: -1 })).rejects.toThrow(/ppm_schedule_cost_valid/);
  await expect(schedule(demo, { currency: 'pounds' })).rejects.toThrow(/ppm_schedule_currency_valid/);
  await expect(schedule(demo, { title: ' ' })).rejects.toThrow(/ppm_schedule_text_valid/);
  const template = (data: object) =>
    withTenant(db, demo, (tx) =>
      tx.ppmTaskTemplate.create({
        data: { tenantId: demo, name: 'T ' + randomUUID(), durationMinutes: 60, steps: [], ...data } as never,
      }),
    );
  await expect(template({ criticality: 'vital' })).rejects.toThrow(/ppm_task_template_criticality_valid/);
  await expect(template({ durationMinutes: 1 })).rejects.toThrow(/ppm_task_template_duration_valid/);
  await expect(template({ steps: {} })).rejects.toThrow(/ppm_task_template_steps_valid/);
  await expect(template({ name: ' ' })).rejects.toThrow(/ppm_task_template_text_valid/);
  // A job has both its PPM row and its due day, or neither.
  await expect(
    withTenant(db, demo, (tx) =>
      tx.workOrder.updateMany({
        where: { id: seedId('work-order:demo-estates:WO-10412') },
        data: { scheduledFor: new Date('2026-12-01T00:00:00Z') },
      }),
    ),
  ).rejects.toThrow(/work_order_ppm_valid/);
});

it('isolates contractor links, hides them from other organisations and looks one up only by its exact hash', async () => {
  expect(await db.workOrderContractor.count()).toBe(0);
  const job = await withTenant(db, demo, (tx) => tx.workOrder.findFirstOrThrow());
  const hash = 'test-hash-' + randomUUID();
  const link = await withTenant(db, demo, (tx) =>
    tx.workOrderContractor.create({
      data: {
        tenantId: demo,
        workOrderId: job.id,
        name: 'Sparks',
        email: 'jobs@sparks.test',
        tokenHash: hash,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.workOrderContractor.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.workOrderContractor.updateMany({ where: { id: link.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.workOrderContractor.create({
          data: {
            tenantId: starter,
            workOrderId: job.id,
            name: 'Sparks',
            email: 'jobs@sparks.test',
            tokenHash: 'other-' + randomUUID(),
            expiresAt: new Date(Date.now() + 86_400_000),
          },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.workOrderContractor.create({
          data: {
            tenantId: demo,
            workOrderId: job.id,
            name: 'Sparks',
            email: 'no-at-sign',
            tokenHash: 'bad-' + randomUUID(),
            expiresAt: new Date(Date.now() + 86_400_000),
          },
        }),
      ),
    ).rejects.toThrow(/work_order_contractor_email_valid/);
    // Outside any organisation the link is found only by its exact hash, and nothing can be listed.
    expect(
      await db.$queryRaw<{ tenant_id: string }[]>`SELECT tenant_id FROM find_work_order_contractor(${hash})`,
    ).toEqual([{ tenant_id: demo }]);
    expect(await db.$queryRaw<unknown[]>`SELECT * FROM find_work_order_contractor('nope')`).toEqual([]);
    expect(await db.$queryRaw<unknown[]>`SELECT * FROM find_work_order_contractor('')`).toEqual([]);
  } finally {
    await withTenant(db, demo, (tx) => tx.workOrderContractor.delete({ where: { id: link.id } }));
  }
});

it('isolates asset operational records and refuses foreign parents', async () => {
  const counts = async (tx: Tx) =>
    Promise.all([
      tx.assetTag.count(),
      tx.assetMeter.count(),
      tx.assetMeterReading.count(),
      tx.assetWarranty.count(),
      tx.warrantyClaim.count(),
      tx.recordAttachment.count(),
      tx.attachmentContent.count(),
    ]);
  expect(await counts(db)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(await withTenant(db, starter, counts)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  const demoCounts = await withTenant(db, demo, counts);
  expect(demoCounts.every((count) => count > 0)).toBe(true);
  const assetId = await withTenant(db, demo, async (tx) => (await tx.assetTag.findFirstOrThrow()).assetId);
  const warrantyId = seedId('warranty:demo-estates:boiler-2');
  await expect(
    withTenant(db, starter, (tx) =>
      tx.assetTag.create({ data: { tenantId: starter, assetId, kind: 'barcode', code: 'CROSS-TENANT' } }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  await expect(
    withTenant(db, starter, (tx) =>
      tx.warrantyClaim.create({
        data: { tenantId: starter, warrantyId, reference: 'CROSS-TENANT', status: 'closed', filedOn: new Date() },
      }),
    ),
  ).rejects.toThrow(/Foreign key constraint/);
  await expect(
    withTenant(db, starter, (tx) =>
      tx.attachmentContent.create({
        data: { tenantId: starter, id: seedId('asset-attachment:demo-estates:boiler-2'), data: Uint8Array.of(1) },
      }),
    ),
  ).rejects.toThrow(/Foreign key constraint|Unique constraint/);
});

it('isolates the phone change log and refuses outcomes the API never produces', async () => {
  const member = await withTenant(db, demo, (tx) => tx.membership.findFirstOrThrow({ where: { role: 'technician' } }));
  const row = (tenantId: string, extra: object = {}) => ({
    tenantId,
    memberId: member.id,
    key: randomUUID(),
    kind: 'note',
    requestHash: 'h',
    outcome: 'applied',
    ...extra,
  });
  const made = await withTenant(db, demo, (tx) => tx.mobileMutation.create({ data: row(demo) }));
  expect(await withTenant(db, starter, (tx) => tx.mobileMutation.count())).toBe(0);
  expect(await withTenant(db, starter, (tx) => tx.mobileMutation.deleteMany({ where: { id: made.id } }))).toEqual({
    count: 0,
  });
  // A change cannot be logged against another organisation's member.
  await expect(withTenant(db, starter, (tx) => tx.mobileMutation.create({ data: row(starter) }))).rejects.toThrow(
    /Foreign key constraint/,
  );
  await expect(
    withTenant(db, demo, (tx) => tx.mobileMutation.create({ data: row(demo, { outcome: 'maybe' }) })),
  ).rejects.toThrow(/mobile_mutation_outcome_valid/);
  await expect(
    withTenant(db, demo, (tx) => tx.mobileMutation.create({ data: row(demo, { kind: 'delete' }) })),
  ).rejects.toThrow(/mobile_mutation_kind_valid/);
  await withTenant(db, demo, (tx) => tx.mobileMutation.deleteMany({ where: { id: made.id } }));
});

it('isolates labour rates and recorded time and refuses what the API never produces', async () => {
  const boilerJob = seedId('work-order:demo-estates:WO-10412');
  const technician = seedId('membership:demo-estates:technician');
  // The demo organisation has its three rates and the technician's time on the boiler job. Another sees none.
  const seen = await withTenant(db, demo, async (tx) => ({
    rates: await tx.labourRate.count(),
    time: await tx.workOrderTime.count({ where: { workOrderId: boilerJob } }),
    posted: await tx.workOrderCost.count({ where: { time: { workOrderId: boilerJob } } }),
  }));
  expect(seen).toEqual({ rates: 3, time: 1, posted: 1 });
  expect(
    await withTenant(db, starter, async (tx) => [await tx.labourRate.count(), await tx.workOrderTime.count()]),
  ).toEqual([0, 0]);
  expect(await withTenant(db, starter, (tx) => tx.labourRate.updateMany({ data: { rateMinor: 1 } }))).toEqual({
    count: 0,
  });
  expect(await withTenant(db, starter, (tx) => tx.workOrderTime.deleteMany({}))).toEqual({ count: 0 });

  const rate = (tenantId: string, extra: object = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.labourRate.create({ data: { tenantId, labourType: 'travel', roleKey: 'x', rateMinor: 100, ...extra } }),
    );
  await expect(rate(demo, { labourType: 'holiday' })).rejects.toThrow(/labour_rate_type_valid/);
  await expect(rate(demo, { rateMinor: -1 })).rejects.toThrow(/labour_rate_amount_valid/);
  await expect(rate(demo, { rateMinor: 40_000_001 })).rejects.toThrow(/labour_rate_amount_valid/);
  await expect(rate(demo, { currency: 'pounds' })).rejects.toThrow(/labour_rate_currency_valid/);
  await expect(rate(demo, { labourType: 'on_site', roleKey: '' })).rejects.toThrow(/Unique constraint/);

  const time = (tenantId: string, extra: object = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.workOrderTime.create({
        data: {
          tenantId,
          workOrderId: boilerJob,
          memberId: technician,
          labourType: 'on_site',
          minutes: 30,
          workedOn: new Date('2026-01-02T00:00:00Z'),
          submission: randomUUID(),
          ...extra,
        },
      }),
    );
  // Time cannot be put on another organisation's job.
  await expect(time(starter)).rejects.toThrow(/Foreign key constraint/);
  await expect(time(demo, { minutes: 0 })).rejects.toThrow(/work_order_time_minutes_valid/);
  await expect(time(demo, { minutes: 1441 })).rejects.toThrow(/work_order_time_minutes_valid/);
  await expect(time(demo, { labourType: 'holiday' })).rejects.toThrow(/work_order_time_type_valid/);
  await expect(time(demo, { rateMinor: -5 })).rejects.toThrow(/work_order_time_rate_valid/);
  await expect(time(demo, { rateMinor: 40_000_001 })).rejects.toThrow(/work_order_time_rate_valid/);
});

it('isolates teams and their members, and rejects a cross-tenant member', async () => {
  expect(await db.team.count()).toBe(0);
  expect(await db.teamMember.count()).toBe(0);
  const demoTeams = await withTenant(db, demo, (tx) => tx.team.findMany({ include: { members: true } }));
  expect(demoTeams.length).toBeGreaterThan(0);
  const starterRows = await withTenant(db, starter, async (tx) => ({
    teams: await tx.team.findMany(),
    members: await tx.teamMember.findMany(),
    demoTeam: await tx.team.findUnique({ where: { id: demoTeams[0]!.id } }),
  }));
  expect(starterRows).toEqual({ teams: [], members: [], demoTeam: null });
  await expect(
    withTenant(db, starter, async (tx) => {
      const team = await tx.team.create({ data: { tenantId: starter, name: 'Starter team' } });
      await tx.teamMember.create({
        data: {
          tenantId: starter,
          teamId: team.id,
          membershipId: seedId('membership:demo-estates:technician'),
        },
      });
    }),
  ).rejects.toThrow(/Foreign key constraint/);
});

it('isolates import batches and refuses a cross-tenant write', async () => {
  expect(await db.importBatch.count()).toBe(0);
  const row = { entityType: 'location', rowCount: 1, createdBy: randomUUID() };
  const batch = await withTenant(db, demo, (tx) => tx.importBatch.create({ data: { tenantId: demo, ...row } }));
  try {
    const seen = await withTenant(db, starter, async (tx) => ({
      all: await tx.importBatch.count(),
      one: await tx.importBatch.findUnique({ where: { id: batch.id } }),
      changed: (await tx.importBatch.updateMany({ where: { id: batch.id }, data: { status: 'rolled_back' } })).count,
    }));
    expect(seen).toEqual({ all: 0, one: null, changed: 0 });
    await expect(
      withTenant(db, starter, (tx) => tx.importBatch.create({ data: { tenantId: demo, ...row } })),
    ).rejects.toThrow();
    expect((await withTenant(db, demo, (tx) => tx.importBatch.findUnique({ where: { id: batch.id } })))?.status).toBe(
      'applied',
    );
  } finally {
    await withTenant(db, demo, (tx) => tx.importBatch.deleteMany({ where: { id: batch.id } }));
  }
});

it('isolates module settings and terminology between organisations', async () => {
  expect(await db.moduleSetting.count()).toBe(0);
  expect(await db.termOverride.count()).toBe(0);
  const key = `rls-${randomUUID()}`;
  await withTenant(db, demo, async (tx) => {
    await tx.moduleSetting.create({ data: { tenantId: demo, moduleKey: key, enabled: false, label: 'Hidden' } });
    await tx.termOverride.create({ data: { tenantId: demo, termKey: key, singular: 'Job', plural: 'Jobs' } });
  });
  try {
    const seen = await withTenant(db, starter, async (tx) => ({
      modules: await tx.moduleSetting.count({ where: { moduleKey: key } }),
      terms: await tx.termOverride.count({ where: { termKey: key } }),
    }));
    expect(seen).toEqual({ modules: 0, terms: 0 });
    // Another organisation can't change them, or write one into the demo organisation.
    const changed = await withTenant(db, starter, (tx) =>
      tx.moduleSetting.updateMany({ where: { moduleKey: key }, data: { enabled: true } }),
    );
    expect(changed.count).toBe(0);
    await expect(
      withTenant(db, starter, (tx) =>
        tx.termOverride.create({ data: { tenantId: demo, termKey: `${key}-x`, singular: 'A', plural: 'As' } }),
      ),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.moduleSetting.deleteMany({ where: { moduleKey: key } });
      await tx.termOverride.deleteMany({ where: { termKey: key } });
    });
  }
});

it('isolates branding between organisations', async () => {
  expect(await db.tenantBranding.count()).toBe(0);
  await withTenant(db, demo, (tx) =>
    tx.tenantBranding.upsert({
      where: { tenantId: demo },
      create: { tenantId: demo, accentColour: '#136676' },
      update: { accentColour: '#136676' },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.tenantBranding.count())).toBe(0);
    const changed = await withTenant(db, starter, (tx) =>
      tx.tenantBranding.updateMany({ data: { accentColour: '#000000' } }),
    );
    expect(changed.count).toBe(0);
    await expect(
      withTenant(db, starter, (tx) => tx.tenantBranding.create({ data: { tenantId: demo } })),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, (tx) => tx.tenantBranding.deleteMany({}));
  }
});

it('isolates security settings between organisations', async () => {
  expect(await db.tenantSecurity.count()).toBe(0);
  await withTenant(db, demo, (tx) =>
    tx.tenantSecurity.upsert({
      where: { tenantId: demo },
      create: { tenantId: demo, passwordMinLength: 16 },
      update: { passwordMinLength: 16 },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.tenantSecurity.count())).toBe(0);
    const changed = await withTenant(db, starter, (tx) =>
      tx.tenantSecurity.updateMany({ data: { passwordMinLength: 12 } }),
    );
    expect(changed.count).toBe(0);
    await expect(
      withTenant(db, starter, (tx) => tx.tenantSecurity.create({ data: { tenantId: demo } })),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, (tx) => tx.tenantSecurity.deleteMany({}));
  }
});

it('isolates saved list views and refuses a view owned by another organisation’s member', async () => {
  expect(await db.savedView.count()).toBe(0);
  const config = { layout: 'list', filters: {}, sort: null, group: null, columns: [] };
  const demoMember = await withTenant(db, demo, (tx) => tx.membership.findFirstOrThrow({ select: { id: true } }));
  const name = `rls-${randomUUID()}`;
  const view = (tenantId: string, ownerId: string, entity = 'assets', visibility = 'private') =>
    withTenant(db, tenantId, (tx) =>
      tx.savedView.create({ data: { tenantId, ownerId, entity, name, visibility, config } }),
    );
  const created = await view(demo, demoMember.id);
  try {
    // Another organisation sees nothing, can't change it, and can't write one into the demo organisation.
    expect(await withTenant(db, starter, (tx) => tx.savedView.count({ where: { name } }))).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.savedView.updateMany({ where: { id: created.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.savedView.deleteMany({ where: { id: created.id } }))).toEqual({
      count: 0,
    });
    await expect(view(starter, demoMember.id)).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, starter, (tx) =>
        tx.savedView.create({ data: { tenantId: demo, ownerId: demoMember.id, entity: 'assets', name: 'z', config } }),
      ),
    ).rejects.toThrow(/row-level security/);
    // One name per owner and list.
    await expect(view(demo, demoMember.id)).rejects.toThrow(/Unique constraint/);
  } finally {
    await withTenant(db, demo, (tx) => tx.savedView.deleteMany({ where: { id: created.id } }));
  }
});

it('has row-level security on every table with a tenant_id, except the three recorded in doc 05', async () => {
  // A table that carries tenant_id but has row security off is a way for one organisation to read another's rows.
  // Three are exempt on purpose (docs/plan/05-data-model.md, "Tables without row-level security"). Any new one must
  // either get policies, or be added to that list with its reason and to this one.
  const rows = await db.$queryRaw<{ table: string }[]>`
    SELECT c.relname AS "table"
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attname = 'tenant_id'
      AND a.attnum > 0 AND NOT a.attisdropped AND NOT c.relrowsecurity
    ORDER BY 1`;
  expect(rows.map((r) => r.table)).toEqual(['auth_event', 'captured_email', 'session']);
});

it('has at least one policy on every table that has row-level security switched on', async () => {
  const rows = await db.$queryRaw<{ table: string }[]>`
    SELECT c.relname AS "table"
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
    ORDER BY 1`;
  // Row security on with no policy denies everything: a table that nothing can read or write.
  expect(rows.map((r) => r.table)).toEqual([]);
});

it('isolates the compliance register and refuses rows the API never produces', async () => {
  for (const count of [
    db.complianceType.count(),
    db.complianceRequirement.count(),
    db.complianceCertificate.count(),
    db.complianceRemedial.count(),
  ]) {
    expect(await count).toBe(0);
  }
  const site = seedId('location:demo-estates:CDF');
  const type = (data: object = {}) =>
    withTenant(db, demo, (tx) =>
      tx.complianceType.create({
        data: {
          tenantId: demo,
          name: 'Check ' + randomUUID(),
          discipline: 'Fire',
          jurisdictions: [],
          ...data,
        } as never,
      }),
    );
  const made = await type();
  const requirement = await withTenant(db, demo, (tx) =>
    tx.complianceRequirement.create({ data: { tenantId: demo, typeId: made.id, locationId: site } }),
  );
  const certificate = await withTenant(db, demo, (tx) =>
    tx.complianceCertificate.create({
      data: { tenantId: demo, requirementId: requirement.id, issuedOn: new Date('2026-11-01'), result: 'pass' },
    }),
  );
  const remedial = await withTenant(db, demo, (tx) =>
    tx.complianceRemedial.create({
      data: {
        tenantId: demo,
        requirementId: requirement.id,
        certificateId: certificate.id,
        title: 'Fix',
        severity: 'c2',
        dueOn: new Date('2026-12-01'),
      },
    }),
  );
  try {
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.complianceType.count(),
        await tx.complianceRequirement.count(),
        await tx.complianceCertificate.count(),
        await tx.complianceRemedial.count(),
      ]),
    ).toEqual([0, 0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.complianceType.updateMany({ where: { id: made.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    expect(
      await withTenant(db, starter, (tx) => tx.complianceRemedial.deleteMany({ where: { id: remedial.id } })),
    ).toEqual({ count: 0 });
    // And it can't write a row for the demo estate, or point at its type or location.
    await expect(
      withTenant(db, starter, (tx) =>
        tx.complianceType.create({ data: { tenantId: demo, name: 'x', discipline: 'x' } }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(db, starter, (tx) =>
        tx.complianceRequirement.create({ data: { tenantId: starter, typeId: made.id, locationId: site } }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);

    // The database refuses what the API never produces.
    await expect(type({ appliesTo: 'room' })).rejects.toThrow(/compliance_type_applies_to_valid/);
    await expect(type({ resultScheme: 'stars' })).rejects.toThrow(/compliance_type_result_scheme_valid/);
    await expect(type({ frequencyMonths: 0 })).rejects.toThrow(/compliance_type_frequency_valid/);
    await expect(type({ warnDays: 400 })).rejects.toThrow(/compliance_type_warn_valid/);
    await expect(type({ jurisdictions: ['mars'] })).rejects.toThrow(/compliance_type_jurisdictions_valid/);
    await expect(type({ name: ' ' })).rejects.toThrow(/compliance_type_text_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.complianceRequirement.updateMany({ where: { id: requirement.id }, data: { notApplicable: true } }),
      ),
    ).rejects.toThrow(/compliance_requirement_na_valid/);
    const certificateOf = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.complianceCertificate.create({
          data: {
            tenantId: demo,
            requirementId: requirement.id,
            issuedOn: new Date('2026-11-01'),
            result: 'pass',
            ...data,
          } as never,
        }),
      );
    await expect(certificateOf({ result: 'great' })).rejects.toThrow(/compliance_certificate_result_valid/);
    await expect(certificateOf({ expiresOn: new Date('2026-10-01') })).rejects.toThrow(
      /compliance_certificate_dates_valid/,
    );
    const remedialOf = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.complianceRemedial.create({
          data: {
            tenantId: demo,
            requirementId: requirement.id,
            title: 'x',
            severity: 'c3',
            dueOn: new Date('2026-12-01'),
            ...data,
          } as never,
        }),
      );
    await expect(remedialOf({ severity: 'c4' })).rejects.toThrow(/compliance_remedial_severity_valid/);
    await expect(remedialOf({ status: 'maybe' })).rejects.toThrow(/compliance_remedial_status_valid/);
    await expect(remedialOf({ title: ' ' })).rejects.toThrow(/compliance_remedial_text_valid/);
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.complianceRequirement.delete({ where: { id: requirement.id } });
      await tx.complianceType.delete({ where: { id: made.id } });
    });
  }
});

it('isolates inspection forms, inspections and answers and refuses rows the API never produces', async () => {
  for (const count of [db.inspectionTemplate.count(), db.inspection.count(), db.inspectionAnswer.count()]) {
    expect(await count).toBe(0);
  }
  const site = seedId('location:demo-estates:CDF');
  const form = await withTenant(db, demo, (tx) =>
    tx.inspectionTemplate.create({
      data: { tenantId: demo, name: `RLS form ${randomUUID()}`, sections: [{ title: 'A', items: [] }] },
    }),
  );
  const inspect = (tenantId: string, data: Record<string, unknown> = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.inspection.create({
        data: {
          tenantId,
          number: `RLS-${randomUUID()}`,
          templateId: form.id,
          templateName: form.name,
          sections: [],
          scoring: 'pass_fail',
          passMarkPercent: 80,
          locationId: site,
          createdById: randomUUID(),
          ...data,
        } as never,
      }),
    );
  try {
    // Another organisation cannot see, change, or build on the form.
    expect(await withTenant(db, starter, (tx) => tx.inspectionTemplate.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.inspectionTemplate.updateMany({ where: { id: form.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    await expect(inspect(starter)).rejects.toThrow();
    await expect(inspect(demo, { status: 'finished' })).rejects.toThrow(/inspection_status_valid/);
    await expect(inspect(demo, { status: 'completed' })).rejects.toThrow(/inspection_completed_valid/);
    const row = await inspect(demo);
    expect(await withTenant(db, starter, (tx) => tx.inspection.count())).toBe(0);
    // The API checks an answer against its question, so the column only holds a short, non-empty value.
    for (const value of ['', 'x'.repeat(61)]) {
      await expect(
        withTenant(db, demo, (tx) =>
          tx.inspectionAnswer.create({
            data: { tenantId: demo, inspectionId: row.id, itemKey: 'a', value, answeredById: randomUUID() },
          }),
        ),
      ).rejects.toThrow(/inspection_answer_value_valid/);
    }
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.inspection.deleteMany({ where: { templateId: form.id } });
      await tx.inspectionTemplate.delete({ where: { id: form.id } });
    });
  }
});

it('isolates inspection schedules and actions and refuses rows the API never produces', async () => {
  for (const count of [db.inspectionSchedule.count(), db.inspectionAction.count()]) {
    expect(await count).toBe(0);
  }
  const site = seedId('location:demo-estates:CDF');
  const form = await withTenant(db, demo, (tx) =>
    tx.inspectionTemplate.create({
      data: { tenantId: demo, name: `RLS form ${randomUUID()}`, sections: [{ title: 'A', items: [] }] },
    }),
  );
  const schedule = (tenantId: string, data: Record<string, unknown> = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.inspectionSchedule.create({
        data: {
          tenantId,
          name: `RLS schedule ${randomUUID()}`,
          templateId: form.id,
          locationId: site,
          unit: 'week',
          intervalCount: 1,
          startOn: new Date('2027-01-04T00:00:00Z'),
          createdById: randomUUID(),
          ...data,
        } as never,
      }),
    );
  let inspectionId: string | undefined;
  let scheduleId: string | undefined;
  try {
    await expect(schedule(starter)).rejects.toThrow();
    await expect(schedule(demo, { unit: 'fortnight' })).rejects.toThrow(/inspection_schedule_unit_valid/);
    await expect(schedule(demo, { intervalCount: 0 })).rejects.toThrow(/inspection_schedule_interval_valid/);
    await expect(schedule(demo, { leadDays: 200 })).rejects.toThrow(/inspection_schedule_lead_valid/);
    await expect(schedule(demo, { endsOn: new Date('2026-12-01T00:00:00Z') })).rejects.toThrow(
      /inspection_schedule_ends_valid/,
    );
    const row = await schedule(demo);
    scheduleId = row.id;
    expect(await withTenant(db, starter, (tx) => tx.inspectionSchedule.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.inspectionSchedule.updateMany({ where: { id: row.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    const inspection = await withTenant(db, demo, (tx) =>
      tx.inspection.create({
        data: {
          tenantId: demo,
          number: `RLS-${randomUUID()}`,
          templateId: form.id,
          templateName: form.name,
          sections: [],
          scoring: 'pass_fail',
          passMarkPercent: 80,
          locationId: site,
          scheduleId: row.id,
          scheduledOn: new Date('2027-01-04T00:00:00Z'),
          createdById: randomUUID(),
        },
      }),
    );
    inspectionId = inspection.id;
    // One inspection for each schedule and day.
    await expect(
      withTenant(db, demo, (tx) =>
        tx.inspection.create({
          data: {
            tenantId: demo,
            number: `RLS-${randomUUID()}`,
            templateId: form.id,
            templateName: form.name,
            sections: [],
            scoring: 'pass_fail',
            passMarkPercent: 80,
            locationId: site,
            scheduleId: row.id,
            scheduledOn: new Date('2027-01-04T00:00:00Z'),
            createdById: randomUUID(),
          },
        }),
      ),
    ).rejects.toThrow();
    const action = (tenantId: string, data: Record<string, unknown> = {}) =>
      withTenant(db, tenantId, (tx) =>
        tx.inspectionAction.create({
          data: {
            tenantId,
            inspectionId: inspection.id,
            title: 'Put right',
            dueOn: new Date('2027-01-18T00:00:00Z'),
            createdById: randomUUID(),
            ...data,
          } as never,
        }),
      );
    await expect(action(starter)).rejects.toThrow();
    await expect(action(demo, { priority: 'critical' })).rejects.toThrow(/inspection_action_priority_valid/);
    await expect(action(demo, { status: 'stuck' })).rejects.toThrow(/inspection_action_status_valid/);
    await expect(action(demo, { status: 'done' })).rejects.toThrow(/inspection_action_closed_valid/);
    await expect(action(demo, { title: ' ' })).rejects.toThrow(/inspection_action_title_valid/);
    await action(demo, { itemKey: 'a' });
    await expect(action(demo, { itemKey: 'a' })).rejects.toThrow();
    expect(await withTenant(db, starter, (tx) => tx.inspectionAction.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.inspectionAction.updateMany({ data: { title: 'x' } }))).toEqual({
      count: 0,
    });
  } finally {
    await withTenant(db, demo, async (tx) => {
      if (inspectionId) await tx.inspection.delete({ where: { id: inspectionId } });
      if (scheduleId) await tx.inspectionSchedule.delete({ where: { id: scheduleId } });
      await tx.inspectionTemplate.delete({ where: { id: form.id } });
    });
  }
});

it('isolates building rounds, checkpoints, walks and scans and refuses rows the API never produces', async () => {
  for (const count of [
    db.inspectionRound.count(),
    db.roundCheckpoint.count(),
    db.inspectionRoundRun.count(),
    db.roundScan.count(),
  ]) {
    expect(await count).toBe(0);
  }
  const site = seedId('location:demo-estates:CDF');
  const member = seedId('membership:demo-estates:technician');
  const round = (tenantId: string, data: Record<string, unknown> = {}) =>
    withTenant(db, tenantId, (tx) =>
      tx.inspectionRound.create({
        data: {
          tenantId,
          name: `RLS round ${randomUUID()}`,
          locationId: site,
          createdById: randomUUID(),
          ...data,
        } as never,
      }),
    );
  let roundId: string | undefined;
  try {
    await expect(round(starter)).rejects.toThrow();
    await expect(round(demo, { name: ' ' })).rejects.toThrow(/inspection_round_name_valid/);
    const row = await round(demo);
    roundId = row.id;
    expect(await withTenant(db, starter, (tx) => tx.inspectionRound.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.inspectionRound.updateMany({ where: { id: row.id }, data: { name: 'x' } }),
      ),
    ).toEqual({ count: 0 });

    const stop = (tenantId: string, data: Record<string, unknown> = {}) =>
      withTenant(db, tenantId, (tx) =>
        tx.roundCheckpoint.create({
          data: {
            tenantId,
            roundId: row.id,
            label: 'Gate',
            code: randomUUID().replace(/-/g, ''),
            position: 0,
            ...data,
          } as never,
        }),
      );
    await expect(stop(starter)).rejects.toThrow();
    await expect(stop(demo, { label: ' ' })).rejects.toThrow(/round_checkpoint_label_valid/);
    await expect(stop(demo, { code: 'short' })).rejects.toThrow(/round_checkpoint_code_valid/);
    await expect(stop(demo, { position: -1 })).rejects.toThrow(/round_checkpoint_position_valid/);
    const checkpoint = await stop(demo);
    // A code identifies one checkpoint in the organisation.
    await expect(stop(demo, { code: checkpoint.code })).rejects.toThrow();
    expect(await withTenant(db, starter, (tx) => tx.roundCheckpoint.count())).toBe(0);

    const run = (tenantId: string, data: Record<string, unknown> = {}) =>
      withTenant(db, tenantId, (tx) =>
        tx.inspectionRoundRun.create({
          data: {
            tenantId,
            roundId: row.id,
            roundName: 'R',
            locationId: site,
            checkpoints: [],
            startedById: member,
            ...data,
          } as never,
        }),
      );
    await expect(run(starter)).rejects.toThrow();
    await expect(run(demo, { status: 'paused', endedAt: new Date() })).rejects.toThrow(
      /inspection_round_run_status_valid/,
    );
    // A finished walk has an end time and an open one has none.
    await expect(run(demo, { status: 'completed' })).rejects.toThrow(/inspection_round_run_ended_valid/);
    await expect(run(demo, { endedAt: new Date() })).rejects.toThrow(/inspection_round_run_ended_valid/);
    const walk = await run(demo);
    expect(await withTenant(db, starter, (tx) => tx.inspectionRoundRun.count())).toBe(0);

    const scan = (tenantId: string, data: Record<string, unknown> = {}) =>
      withTenant(db, tenantId, (tx) =>
        tx.roundScan.create({
          data: {
            tenantId,
            runId: walk.id,
            checkpointId: checkpoint.id,
            method: 'qr',
            scannedById: member,
            ...data,
          } as never,
        }),
      );
    await expect(scan(starter)).rejects.toThrow();
    await expect(scan(demo, { method: 'telepathy' })).rejects.toThrow(/round_scan_method_valid/);
    await expect(scan(demo, { outcome: 'maybe' })).rejects.toThrow(/round_scan_outcome_valid/);
    await expect(scan(demo, { method: 'manual' })).rejects.toThrow(/round_scan_manual_note_valid/);
    await scan(demo);
    // A checkpoint is scanned once in a walk.
    await expect(scan(demo)).rejects.toThrow();
    expect(await withTenant(db, starter, (tx) => tx.roundScan.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.roundScan.updateMany({ data: { note: 'x' } }))).toEqual({
      count: 0,
    });
  } finally {
    await withTenant(db, demo, async (tx) => {
      if (roundId) {
        await tx.roundScan.deleteMany({ where: { run: { roundId } } });
        await tx.inspectionRoundRun.deleteMany({ where: { roundId } });
        await tx.inspectionRound.delete({ where: { id: roundId } });
      }
    });
  }
});

it('isolates contracts, their places, service levels and dates, and refuses rows the API never produces', async () => {
  for (const count of [
    db.contract.count(),
    db.contractLocation.count(),
    db.contractSla.count(),
    db.contractDate.count(),
  ]) {
    expect(await count).toBe(0);
  }
  const site = seedId('location:demo-estates:CDF');
  const contractOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.contract.create({
        data: {
          tenantId,
          number: 'CON-' + randomUUID(),
          name: 'Total FM',
          kind: 'client',
          counterparty: 'Riverside Academy Trust',
          startsOn: new Date('2026-04-01'),
          ...data,
        } as never,
      }),
    );
  const made = await contractOf();
  try {
    await withTenant(db, demo, async (tx) => {
      await tx.contractLocation.create({ data: { tenantId: demo, contractId: made.id, locationId: site } });
      await tx.contractSla.create({
        data: {
          tenantId: demo,
          contractId: made.id,
          priority: 1,
          respondMinutes: 15,
          attendMinutes: 60,
          fixMinutes: 240,
        },
      });
      await tx.contractDate.create({
        data: { tenantId: demo, contractId: made.id, label: 'Price review', on: new Date('2027-01-01') },
      });
    });
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.contract.count(),
        await tx.contractLocation.count(),
        await tx.contractSla.count(),
        await tx.contractDate.count(),
      ]),
    ).toEqual([0, 0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.contract.updateMany({ where: { id: made.id }, data: { name: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.contract.deleteMany({ where: { id: made.id } }))).toEqual({
      count: 0,
    });
    // It can't write a row for the demo estate, or point at its contract or place.
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contract.create({
          data: {
            tenantId: demo,
            number: 'CON-' + randomUUID(),
            name: 'x',
            kind: 'client',
            counterparty: 'x',
            startsOn: new Date('2026-04-01'),
          },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractSla.create({
          data: {
            tenantId: starter,
            contractId: made.id,
            priority: 2,
            respondMinutes: 1,
            attendMinutes: 2,
            fixMinutes: 3,
          },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractLocation.create({ data: { tenantId: starter, contractId: randomUUID(), locationId: site } }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);

    // The database refuses what the API never produces.
    await expect(contractOf({ kind: 'partner' })).rejects.toThrow(/contract_kind_valid/);
    await expect(contractOf({ status: 'archived' })).rejects.toThrow(/contract_status_valid/);
    await expect(contractOf({ name: '' })).rejects.toThrow(/contract_name_valid/);
    await expect(contractOf({ endsOn: new Date('2026-03-31') })).rejects.toThrow(/contract_term_valid/);
    await expect(contractOf({ endsOn: new Date('2027-03-31'), breakOn: new Date('2027-06-01') })).rejects.toThrow(
      /contract_break_valid/,
    );
    await expect(contractOf({ noticeDays: -1 })).rejects.toThrow(/contract_notice_valid/);
    await expect(contractOf({ annualValueMinor: -5 })).rejects.toThrow(/contract_value_valid/);
    await expect(contractOf({ currency: 'pounds' })).rejects.toThrow(/contract_currency_valid/);
    await expect(contractOf({ autoRenews: true })).rejects.toThrow(/contract_renewal_needs_end/);
    // A number is used once per organisation.
    await expect(contractOf({ number: made.number })).rejects.toThrow();
    const level = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.contractSla.create({
          data: {
            tenantId: demo,
            contractId: made.id,
            priority: 2,
            respondMinutes: 15,
            attendMinutes: 60,
            fixMinutes: 240,
            ...data,
          } as never,
        }),
      );
    await expect(level({ priority: 5 })).rejects.toThrow(/contract_sla_priority_valid/);
    await expect(level({ fixMinutes: 0 })).rejects.toThrow(/contract_sla_minutes_valid/);
    // A priority is set once on a contract.
    await expect(level({ priority: 1 })).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractDate.create({
          data: { tenantId: demo, contractId: made.id, label: '', on: new Date('2027-01-01') },
        }),
      ),
    ).rejects.toThrow(/contract_date_label_valid/);

    // A document belongs to one record only, and deleting the contract takes its children with it.
    await expect(
      withTenant(db, demo, (tx) =>
        tx.recordAttachment.create({
          data: {
            tenantId: demo,
            contractId: made.id,
            assetId: seedId('asset:none'),
            filename: 'x.pdf',
            mediaType: 'application/pdf',
            byteLength: 1,
            checksum: 'x',
          } as never,
        }),
      ),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, (tx) => tx.contract.deleteMany({ where: { id: made.id } }));
  }
  expect(await withTenant(db, demo, (tx) => tx.contractSla.count({ where: { contractId: made.id } }))).toBe(0);
});

it('isolates contract performance records and refuses rows the API never produces', async () => {
  const tables = () => [
    db.contractKpi.count(),
    db.contractKpiResult.count(),
    db.contractScorecard.count(),
    db.contractDeduction.count(),
    db.contractExclusion.count(),
  ];
  for (const count of tables()) expect(await count).toBe(0);
  const contract = await withTenant(db, demo, (tx) =>
    tx.contract.create({
      data: {
        tenantId: demo,
        number: 'CON-' + randomUUID(),
        name: 'Total FM',
        kind: 'client',
        counterparty: 'Riverside Academy Trust',
        startsOn: new Date('2026-04-01'),
      },
    }),
  );
  const period = new Date('2026-10-01');
  try {
    const kpiOf = (data: object = {}) =>
      withTenant(db, demo, (tx) =>
        tx.contractKpi.create({
          data: {
            tenantId: demo,
            contractId: contract.id,
            name: 'Fix',
            measure: 'sla_fix',
            target: 90,
            ...data,
          } as never,
        }),
      );
    const kpi = await kpiOf();
    const scorecard = await withTenant(db, demo, (tx) =>
      tx.contractScorecard.create({ data: { tenantId: demo, contractId: contract.id, period } }),
    );
    await withTenant(db, demo, async (tx) => {
      await tx.contractKpiResult.create({
        data: { tenantId: demo, contractId: contract.id, kpiId: kpi.id, period, actual: 80, source: 'computed' },
      });
      await tx.contractDeduction.create({
        data: {
          tenantId: demo,
          contractId: contract.id,
          scorecardId: scorecard.id,
          kpiId: kpi.id,
          period,
          amountMinor: 100,
          reason: 'Missed',
          disputeUntil: new Date('2026-11-14'),
        },
      });
    });
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.contractKpi.count(),
        await tx.contractKpiResult.count(),
        await tx.contractScorecard.count(),
        await tx.contractDeduction.count(),
        await tx.contractExclusion.count(),
      ]),
    ).toEqual([0, 0, 0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.contractKpi.updateMany({ where: { id: kpi.id }, data: { name: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.contractDeduction.deleteMany({}))).toEqual({ count: 0 });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractKpi.create({
          data: { tenantId: starter, contractId: contract.id, name: 'x', measure: 'manual', target: 1 },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractExclusion.create({
          data: {
            tenantId: demo,
            contractId: contract.id,
            kind: 'other',
            reason: 'x',
            startsOn: period,
            endsOn: period,
          },
        }),
      ),
    ).rejects.toThrow();

    // The database refuses what the API never produces.
    await expect(kpiOf({ measure: 'magic' })).rejects.toThrow(/contract_kpi_measure_valid/);
    await expect(kpiOf({ comparison: 'sideways' })).rejects.toThrow(/contract_kpi_comparison_valid/);
    await expect(kpiOf({ unit: 'litres' })).rejects.toThrow(/contract_kpi_unit_valid/);
    await expect(kpiOf({ name: '' })).rejects.toThrow(/contract_kpi_name_valid/);
    await expect(kpiOf({ creditBps: 10_001 })).rejects.toThrow(/contract_kpi_credit_valid/);
    await expect(kpiOf({ target: -1 })).rejects.toThrow(/contract_kpi_target_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractKpiResult.create({
          data: {
            tenantId: demo,
            contractId: contract.id,
            kpiId: kpi.id,
            period: new Date('2026-09-15'),
            source: 'manual',
          },
        }),
      ),
    ).rejects.toThrow(/contract_kpi_result_period_valid/);
    // A KPI has one result a month.
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractKpiResult.create({
          data: { tenantId: demo, contractId: contract.id, kpiId: kpi.id, period, source: 'manual' },
        }),
      ),
    ).rejects.toThrow();
    // A month is finalised once.
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractScorecard.create({ data: { tenantId: demo, contractId: contract.id, period } }),
      ),
    ).rejects.toThrow();
    const deduction = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.contractDeduction.updateMany({ where: { scorecardId: scorecard.id }, data: data as never }),
      );
    await expect(deduction({ status: 'argued' })).rejects.toThrow(/contract_deduction_status_valid/);
    await expect(deduction({ finalAmountMinor: 101 })).rejects.toThrow(/contract_deduction_amount_valid/);
    await expect(deduction({ amountMinor: -1 })).rejects.toThrow(/contract_deduction_amount_valid/);
    await expect(deduction({ status: 'disputed' })).rejects.toThrow(/contract_deduction_dispute_needs_note/);
    const exclusion = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.contractExclusion.create({
          data: { tenantId: demo, contractId: contract.id, kind: 'other', reason: 'x', ...data } as never,
        }),
      );
    await expect(exclusion({ kind: 'bad', startsOn: period, endsOn: period })).rejects.toThrow(
      /contract_exclusion_kind_valid/,
    );
    await expect(exclusion({ reason: '', startsOn: period, endsOn: period })).rejects.toThrow(
      /contract_exclusion_reason_valid/,
    );
    // One job, or a run of days, and never both or neither.
    await expect(exclusion({})).rejects.toThrow(/contract_exclusion_shape_valid/);
    await expect(exclusion({ startsOn: period })).rejects.toThrow(/contract_exclusion_shape_valid/);
    await expect(exclusion({ startsOn: new Date('2026-10-05'), endsOn: new Date('2026-10-01') })).rejects.toThrow(
      /contract_exclusion_shape_valid/,
    );
    await expect(
      withTenant(db, demo, (tx) => tx.contract.updateMany({ where: { id: contract.id }, data: { capBps: 10_001 } })),
    ).rejects.toThrow(/contract_cap_valid/);
    await expect(
      withTenant(db, demo, (tx) => tx.contract.updateMany({ where: { id: contract.id }, data: { disputeDays: 61 } })),
    ).rejects.toThrow(/contract_dispute_days_valid/);
  } finally {
    await withTenant(db, demo, (tx) => tx.contract.deleteMany({ where: { id: contract.id } }));
  }
  // Deleting the contract takes everything under it.
  expect(await withTenant(db, demo, (tx) => tx.contractKpiResult.count({ where: { contractId: contract.id } }))).toBe(
    0,
  );
  expect(await withTenant(db, demo, (tx) => tx.contractDeduction.count({ where: { contractId: contract.id } }))).toBe(
    0,
  );
});

it('isolates schedules of rates and refuses rows the API never produces', async () => {
  expect(await db.sorLibrary.count()).toBe(0);
  expect(await db.sorItem.count()).toBe(0);
  const libraryOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.sorLibrary.create({ data: { tenantId, name: 'Schedule ' + randomUUID(), ...data } as never }),
    );
  const library = await libraryOf();
  try {
    const itemOf = (data: object = {}) =>
      withTenant(db, demo, (tx) =>
        tx.sorItem.create({
          data: {
            tenantId: demo,
            libraryId: library.id,
            code: 'C' + randomUUID().slice(0, 8),
            description: 'Tap',
            unit: 'each',
            rateMinor: 100,
            ...data,
          } as never,
        }),
      );
    const item = await itemOf({ code: 'A1' });
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [await tx.sorLibrary.count(), await tx.sorItem.count()]),
    ).toEqual([0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.sorItem.updateMany({ where: { id: item.id }, data: { rateMinor: 1 } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.sorLibrary.deleteMany({ where: { id: library.id } }))).toEqual({
      count: 0,
    });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.sorItem.create({
          data: { tenantId: starter, libraryId: library.id, code: 'X', description: 'x', unit: 'each', rateMinor: 1 },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, starter, (tx) => tx.sorLibrary.create({ data: { tenantId: demo, name: 'x' } })),
    ).rejects.toThrow();

    // The database refuses what the API never produces.
    await expect(libraryOf({ source: 'sfg20' })).rejects.toThrow(/sor_library_source_valid/);
    await expect(libraryOf({ name: '' })).rejects.toThrow(/sor_library_name_valid/);
    await expect(libraryOf({ currency: 'pounds' })).rejects.toThrow(/sor_library_currency_valid/);
    await expect(itemOf({ code: '' })).rejects.toThrow(/sor_item_code_valid/);
    await expect(itemOf({ unit: '' })).rejects.toThrow(/sor_item_unit_valid/);
    await expect(itemOf({ rateMinor: -1 })).rejects.toThrow(/sor_item_rate_valid/);
    await expect(itemOf({ rateMinor: 100_000_001 })).rejects.toThrow(/sor_item_rate_valid/);
    await expect(itemOf({ costKind: 'gold' })).rejects.toThrow(/sor_item_cost_kind_valid/);
    // A code is used once in a schedule.
    await expect(itemOf({ code: 'A1' })).rejects.toThrow();
    const contractRow = (data: object) =>
      withTenant(db, demo, (tx) =>
        tx.contract.create({
          data: {
            tenantId: demo,
            number: 'CON-' + randomUUID(),
            name: 'C',
            kind: 'client',
            counterparty: 'X',
            startsOn: new Date('2026-04-01'),
            ...data,
          } as never,
        }),
      );
    await expect(contractRow({ sorAdjustmentBps: 5001, sorLibraryId: library.id })).rejects.toThrow(
      /contract_sor_adjustment_valid/,
    );
    await expect(contractRow({ sorAdjustmentBps: 100 })).rejects.toThrow(/contract_sor_adjustment_needs_library/);
    // A contract that uses a schedule keeps it from being deleted.
    const contract = await contractRow({ sorLibraryId: library.id, sorAdjustmentBps: -500 });
    await expect(withTenant(db, demo, (tx) => tx.sorLibrary.delete({ where: { id: library.id } }))).rejects.toThrow();
    await withTenant(db, demo, (tx) => tx.contract.delete({ where: { id: contract.id } }));
  } finally {
    await withTenant(db, demo, (tx) => tx.sorLibrary.deleteMany({ where: { id: library.id } }));
  }
  expect(await withTenant(db, demo, (tx) => tx.sorItem.count({ where: { libraryId: library.id } }))).toBe(0);
});

it('isolates contractors, their bank details and their people, and refuses rows the API never produces', async () => {
  for (const count of [db.contractor.count(), db.contractorBanking.count(), db.contractorUser.count()]) {
    expect(await count).toBe(0);
  }
  const person = seedId('membership:demo-estates:technician');
  // The demo estate has its own contractors and their people, which this test leaves alone.
  const seeded = await withTenant(db, demo, async (tx) => [
    await tx.contractorBanking.count(),
    await tx.contractorUser.count(),
  ]);
  const contractorOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.contractor.create({
        data: {
          tenantId,
          number: 'CTR-' + randomUUID(),
          name: 'Sparks Electrical Ltd',
          trades: [],
          coverage: [],
          ...data,
        } as never,
      }),
    );
  const made = await contractorOf();
  try {
    await withTenant(db, demo, async (tx) => {
      await tx.contractorBanking.create({
        data: { tenantId: demo, contractorId: made.id, detailsCipher: 'x', accountLast4: '4321' },
      });
      await tx.contractorUser.create({ data: { tenantId: demo, contractorId: made.id, membershipId: person } });
    });
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.contractor.count(),
        await tx.contractorBanking.count(),
        await tx.contractorUser.count(),
      ]),
    ).toEqual([0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.contractor.updateMany({ where: { id: made.id }, data: { name: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.contractor.deleteMany({ where: { id: made.id } }))).toEqual({
      count: 0,
    });
    // It can't write a row for the demo estate, or point at its contractor.
    await expect(contractorOf({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractorBanking.create({
          data: { tenantId: starter, contractorId: made.id, detailsCipher: 'x', accountLast4: '1' },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    await expect(
      withTenant(db, starter, (tx) =>
        tx.contractorUser.create({ data: { tenantId: starter, contractorId: made.id, membershipId: person } }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);

    // The database refuses what the API never produces.
    await expect(contractorOf({ status: 'retired' })).rejects.toThrow(/contractor_status_valid/);
    await expect(contractorOf({ status: 'suspended' })).rejects.toThrow(/contractor_suspension_valid/);
    await expect(contractorOf({ suspendedReason: 'manual' })).rejects.toThrow(/contractor_suspension_valid/);
    await expect(contractorOf({ status: 'suspended', suspendedReason: 'boredom' })).rejects.toThrow(
      /contractor_suspension_valid/,
    );
    await expect(contractorOf({ name: '' })).rejects.toThrow(/contractor_name_valid/);
    await expect(contractorOf({ rateDayMinor: -1 })).rejects.toThrow(/contractor_rates_valid/);
    await expect(contractorOf({ paymentTermsDays: 500 })).rejects.toThrow(/contractor_terms_valid/);
    await expect(contractorOf({ currency: 'pounds' })).rejects.toThrow(/contractor_currency_valid/);
    await expect(contractorOf({ trades: Array.from({ length: 21 }, (_, i) => 't' + i) })).rejects.toThrow(
      /contractor_lists_valid/,
    );
    // A number is used once per organisation, a company has one set of bank details, a person one company.
    await expect(contractorOf({ number: made.number })).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractorBanking.create({
          data: { tenantId: demo, contractorId: made.id, detailsCipher: 'y', accountLast4: '1111' },
        }),
      ),
    ).rejects.toThrow();
    const other = await contractorOf({ name: 'Severn Gas Services' });
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractorUser.create({ data: { tenantId: demo, contractorId: other.id, membershipId: person } }),
      ),
    ).rejects.toThrow();
    await withTenant(db, demo, (tx) => tx.contractor.delete({ where: { id: other.id } }));

    // Deleting the contractor takes its bank details and people with it.
    await withTenant(db, demo, (tx) => tx.contractor.delete({ where: { id: made.id } }));
    expect(
      await withTenant(db, demo, async (tx) => [await tx.contractorBanking.count(), await tx.contractorUser.count()]),
    ).toEqual(seeded);
  } finally {
    await withTenant(db, demo, (tx) => tx.contractor.deleteMany({ where: { id: made.id } }));
  }
});

it('isolates contractor documents and requests, and refuses rows the API never produces', async () => {
  expect(await db.contractorDocument.count()).toBe(0);
  expect(await db.contractorDocumentRequest.count()).toBe(0);
  const contractor = await withTenant(db, demo, (tx) =>
    tx.contractor.create({
      data: { tenantId: demo, number: 'CTR-' + randomUUID(), name: 'Liftcare UK', trades: [], coverage: [] },
    }),
  );
  try {
    const document = (data: object = {}, tenantId = demo) =>
      withTenant(db, tenantId, (tx) =>
        tx.contractorDocument.create({
          data: {
            tenantId,
            contractorId: contractor.id,
            typeKey: 'public_liability',
            label: 'Public liability insurance',
            ...data,
          } as never,
        }),
      );
    const made = await document({ expiresOn: new Date('2027-01-01') });
    await withTenant(db, demo, (tx) =>
      tx.contractorDocumentRequest.create({
        data: { tenantId: demo, contractorId: contractor.id, typeKey: 'chas', label: 'CHAS' },
      }),
    );
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.contractorDocument.count(),
        await tx.contractorDocumentRequest.count(),
      ]),
    ).toEqual([0, 0]);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.contractorDocument.updateMany({ where: { id: made.id }, data: { label: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.contractorDocument.deleteMany({ where: { id: made.id } }))).toEqual(
      {
        count: 0,
      },
    );
    await expect(document({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(document({}, starter)).rejects.toThrow(/Foreign key constraint/);

    // The database refuses what the API never produces.
    await expect(document({ label: '' })).rejects.toThrow(/contractor_document_label_valid/);
    await expect(document({ issuedOn: new Date('2027-02-01'), expiresOn: new Date('2027-01-01') })).rejects.toThrow(
      /contractor_document_dates_valid/,
    );
    await expect(document({ coverMinor: -1 })).rejects.toThrow(/contractor_document_cover_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.contractorDocumentRequest.create({
          data: { tenantId: demo, contractorId: contractor.id, typeKey: 'chas', label: '' },
        }),
      ),
    ).rejects.toThrow(/contractor_document_request_label_valid/);

    // A scan belongs to one record only, and goes with its document.
    await expect(
      withTenant(db, demo, (tx) =>
        tx.recordAttachment.create({
          data: {
            tenantId: demo,
            contractorDocumentId: made.id,
            assetId: seedId('asset:none'),
            filename: 'x.pdf',
            mediaType: 'application/pdf',
            byteLength: 1,
            checksum: 'x',
          },
        }),
      ),
    ).rejects.toThrow();
    await withTenant(db, demo, (tx) => tx.contractorDocument.delete({ where: { id: made.id } }));
  } finally {
    await withTenant(db, demo, (tx) => tx.contractor.delete({ where: { id: contractor.id } }));
  }
  expect(await db.contractorDocumentRequest.count()).toBe(0);
});

it('isolates RAMS and their versions, and refuses rows the API never produces', async () => {
  expect(await db.rams.count()).toBe(0);
  expect(await db.ramsVersion.count()).toBe(0);
  const ramsOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, async (tx) => {
      const rams = await tx.rams.create({
        data: { tenantId, number: 'RAMS-' + randomUUID(), title: 'Working at height', ...data } as never,
      });
      await tx.ramsVersion.create({
        data: {
          tenantId,
          ramsId: rams.id,
          version: 1,
          activity: 'Replace a lamp',
          hazards: [],
          methodSteps: ['Set up'],
          ppe: [],
        },
      });
      return rams;
    });
  const made = await ramsOf();
  try {
    // Another organisation sees none of it and can change none of it.
    expect(await withTenant(db, starter, async (tx) => [await tx.rams.count(), await tx.ramsVersion.count()])).toEqual([
      0, 0,
    ]);
    expect(
      await withTenant(db, starter, (tx) => tx.rams.updateMany({ where: { id: made.id }, data: { title: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.rams.deleteMany({ where: { id: made.id } }))).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.ramsVersion.deleteMany({ where: { ramsId: made.id } }))).toEqual({
      count: 0,
    });
    // It can't write a row for the demo estate, or add a version to the demo estate's RAMS.
    await expect(ramsOf({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(
      withTenant(db, starter, (tx) =>
        tx.ramsVersion.create({
          data: {
            tenantId: starter,
            ramsId: made.id,
            version: 2,
            activity: 'x',
            hazards: [],
            methodSteps: [],
            ppe: [],
          },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    // The database refuses what the API never produces.
    await expect(ramsOf({ status: 'lost' })).rejects.toThrow(/rams_status_valid/);
    await expect(ramsOf({ number: made.number })).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.ramsVersion.create({
          data: { tenantId: demo, ramsId: made.id, version: 1, activity: 'x', hazards: [], methodSteps: [], ppe: [] },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.ramsVersion.create({
          data: {
            tenantId: demo,
            ramsId: made.id,
            version: 2,
            status: 'maybe',
            activity: 'x',
            hazards: [],
            methodSteps: [],
            ppe: [],
          },
        }),
      ),
    ).rejects.toThrow(/rams_version_status_valid/);
  } finally {
    await withTenant(db, demo, (tx) => tx.rams.deleteMany({ where: { id: made.id } }));
  }
  // Deleting the RAMS takes its versions with it.
  expect(await withTenant(db, demo, (tx) => tx.ramsVersion.count({ where: { ramsId: made.id } }))).toBe(0);
});

it('isolates permits and their isolations, and refuses rows the API never produces', async () => {
  expect(await db.permit.count()).toBe(0);
  expect(await db.permitIsolation.count()).toBe(0);
  const place = seedId('location:demo-estates:CDF');
  const permitOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, async (tx) => {
      const permit = await tx.permit.create({
        data: {
          tenantId,
          number: 'PTW-' + randomUUID(),
          type: 'hot_works',
          title: 'Brazing',
          scope: 'Brazing a joint',
          locationId: place,
          receiverName: 'Tom Price',
          controls: ['Fire blanket'],
          validFrom: new Date('2030-01-01T09:00:00Z'),
          validUntil: new Date('2030-01-01T17:00:00Z'),
          ...data,
        } as never,
      });
      await tx.permitIsolation.create({
        data: { tenantId, permitId: permit.id, ref: 'LOTO-1', description: 'Gas valve' },
      });
      return permit;
    });
  const made = await permitOf();
  try {
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [await tx.permit.count(), await tx.permitIsolation.count()]),
    ).toEqual([0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.permit.updateMany({ where: { id: made.id }, data: { title: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.permit.deleteMany({ where: { id: made.id } }))).toEqual({
      count: 0,
    });
    expect(
      await withTenant(db, starter, (tx) => tx.permitIsolation.deleteMany({ where: { permitId: made.id } })),
    ).toEqual({ count: 0 });
    // It can't write a row for the demo estate, or add an isolation to the demo estate's permit.
    await expect(permitOf({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(
      withTenant(db, starter, (tx) =>
        tx.permitIsolation.create({
          data: { tenantId: starter, permitId: made.id, ref: 'LOTO-2', description: 'x' },
        }),
      ),
    ).rejects.toThrow(/Foreign key constraint/);
    // The database refuses what the API never produces.
    await expect(permitOf({ status: 'lost' })).rejects.toThrow(/permit_status_valid/);
    await expect(permitOf({ type: 'welding' })).rejects.toThrow(/permit_type_valid/);
    await expect(permitOf({ validUntil: new Date('2030-01-01T08:00:00Z') })).rejects.toThrow(/permit_window_valid/);
    await expect(permitOf({ fireWatchMinutes: 9999 })).rejects.toThrow(/permit_fire_watch_valid/);
    await expect(permitOf({ number: made.number })).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.permitIsolation.create({
          data: { tenantId: demo, permitId: made.id, ref: 'LOTO-1', description: 'again' },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.permitIsolation.create({
          data: { tenantId: demo, permitId: made.id, ref: 'LOTO-3', description: 'x', state: 'maybe' },
        }),
      ),
    ).rejects.toThrow(/permit_isolation_state_valid/);
  } finally {
    await withTenant(db, demo, (tx) => tx.permit.deleteMany({ where: { id: made.id } }));
  }
  // Deleting the permit takes its isolations with it.
  expect(await withTenant(db, demo, (tx) => tx.permitIsolation.count({ where: { permitId: made.id } }))).toBe(0);
});

it('isolates requests for quotes, their invitations, quotes and lines, and refuses rows the API never produces', async () => {
  expect(await db.rfq.count()).toBe(0);
  const company = await withTenant(db, demo, (tx) => tx.contractor.findFirst({ select: { id: true } }));
  const rfqOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, async (tx) => {
      const rfq = await tx.rfq.create({
        data: { tenantId, number: 'RFQ-' + randomUUID(), title: 'Boiler', scope: 'Fit a boiler', ...data } as never,
      });
      return rfq;
    });
  const quoteOf = (rfqId: string, data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.rfqQuote.create({
        data: { tenantId, rfqId, contractorId: company!.id, leadTimeDays: 7, totalMinor: 100, ...data } as never,
      }),
    );
  const made = await rfqOf();
  let madeQuote = '';
  try {
    const invitation = await withTenant(db, demo, (tx) =>
      tx.rfqInvitation.create({ data: { tenantId: demo, rfqId: made.id, contractorId: company!.id } }),
    );
    const quote = await quoteOf(made.id);
    madeQuote = quote.id;
    await withTenant(db, demo, (tx) =>
      tx.rfqQuoteLine.create({
        data: {
          tenantId: demo,
          quoteId: quote.id,
          position: 0,
          description: 'Boiler',
          quantity: 1,
          unitMinor: 100,
          lineMinor: 100,
        },
      }),
    );
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.rfq.count(),
        await tx.rfqInvitation.count(),
        await tx.rfqQuote.count(),
        await tx.rfqQuoteLine.count(),
      ]),
    ).toEqual([0, 0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) => tx.rfq.updateMany({ where: { id: made.id }, data: { title: 'x' } })),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.rfq.deleteMany({ where: { id: made.id } }))).toEqual({ count: 0 });
    expect(
      await withTenant(db, starter, (tx) =>
        tx.rfqQuote.updateMany({ where: { id: quote.id }, data: { totalMinor: 1 } }),
      ),
    ).toEqual({ count: 0 });
    expect(
      await withTenant(db, starter, (tx) => tx.rfqInvitation.deleteMany({ where: { id: invitation.id } })),
    ).toEqual({
      count: 0,
    });
    // It can't write a row for the demo estate, or hang a quote on the demo estate's request.
    await expect(rfqOf({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(quoteOf(made.id, { tenantId: starter }, starter)).rejects.toThrow();
    // The database refuses what the API never produces.
    await expect(rfqOf({ status: 'lost' })).rejects.toThrow(/rfq_status_valid/);
    await expect(rfqOf({ number: made.number })).rejects.toThrow();
    await expect(quoteOf(made.id)).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.rfqInvitation.update({ where: { id: invitation.id }, data: { status: 'maybe' } }),
      ),
    ).rejects.toThrow(/rfq_invitation_status_valid/);
    await expect(
      withTenant(db, demo, (tx) => tx.rfqQuote.update({ where: { id: quote.id }, data: { totalMinor: -1 } })),
    ).rejects.toThrow(/rfq_quote_amounts_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.rfqQuoteLine.create({
          data: {
            tenantId: demo,
            quoteId: quote.id,
            position: 1,
            description: 'x',
            quantity: 0,
            unitMinor: 1,
            lineMinor: 0,
          },
        }),
      ),
    ).rejects.toThrow(/rfq_quote_line_amounts_valid/);
  } finally {
    await withTenant(db, demo, (tx) => tx.rfq.deleteMany({ where: { id: made.id } }));
  }
  // Deleting the request takes everything under it.
  expect(
    await withTenant(db, demo, async (tx) => [
      await tx.rfqInvitation.count({ where: { rfqId: made.id } }),
      await tx.rfqQuote.count({ where: { rfqId: made.id } }),
      await tx.rfqQuoteLine.count({ where: { quoteId: madeQuote } }),
    ]),
  ).toEqual([0, 0, 0]);
});

it('isolates RAMS acknowledgements, and refuses rows the API never produces', async () => {
  expect(await db.ramsAcknowledgement.count()).toBe(0);
  const company = await withTenant(db, demo, (tx) => tx.contractor.findFirst({ select: { id: true } }));
  const membershipId = randomUUID();
  const made = await withTenant(db, demo, (tx) =>
    tx.rams.create({ data: { tenantId: demo, number: 'RAMS-' + randomUUID(), title: 'Lamps' } }),
  );
  const ackOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.ramsAcknowledgement.create({
        data: {
          tenantId,
          ramsId: made.id,
          version: 1,
          contractorId: company!.id,
          membershipId,
          personName: 'Cara Lloyd',
          ...data,
        } as never,
      }),
    );
  try {
    const ack = await ackOf();
    // Another organisation sees none of it and can change none of it.
    expect(await withTenant(db, starter, (tx) => tx.ramsAcknowledgement.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.ramsAcknowledgement.updateMany({ where: { id: ack.id }, data: { personName: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.ramsAcknowledgement.deleteMany({ where: { id: ack.id } }))).toEqual(
      { count: 0 },
    );
    // It can't write a row for the demo estate.
    await expect(ackOf({ tenantId: demo }, starter)).rejects.toThrow();
    // One confirmation per person per version, and versions start at 1.
    await expect(ackOf()).rejects.toThrow();
    await expect(ackOf({ version: 0, membershipId: randomUUID() })).rejects.toThrow(
      /rams_acknowledgement_version_valid/,
    );
  } finally {
    await withTenant(db, demo, (tx) => tx.rams.deleteMany({ where: { id: made.id } }));
  }
  // Deleting the RAMS takes its confirmations with it.
  expect(await withTenant(db, demo, (tx) => tx.ramsAcknowledgement.count({ where: { ramsId: made.id } }))).toBe(0);
});

it('isolates site rules, inductions and visits, and refuses rows the API never produces', async () => {
  expect(await db.siteAccessRule.count()).toBe(0);
  const base = await withTenant(db, demo, async (tx) => ({
    site: await tx.location.findFirstOrThrow({ where: { kind: 'site', siteAccessRule: null }, select: { id: true } }),
    link: await tx.contractorUser.findFirstOrThrow({ select: { contractorId: true, membershipId: true } }),
  }));
  const ruleOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.siteAccessRule.create({
        data: { tenantId, locationId: base.site.id, latitude: 51.5, longitude: -3.2, ...data } as never,
      }),
    );
  const visitOf = (data: object = {}, tenantId = demo) =>
    withTenant(db, tenantId, (tx) =>
      tx.siteVisit.create({
        data: {
          tenantId,
          locationId: base.site.id,
          contractorId: base.link.contractorId,
          membershipId: base.link.membershipId,
          ...data,
        } as never,
      }),
    );
  const rule = await ruleOf();
  const visit = await visitOf();
  const induction = await withTenant(db, demo, (tx) =>
    tx.siteInduction.create({
      data: {
        tenantId: demo,
        locationId: base.site.id,
        contractorId: base.link.contractorId,
        membershipId: base.link.membershipId,
        completedAt: new Date('2027-01-01T09:00:00Z'),
      },
    }),
  );
  try {
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.siteAccessRule.count(),
        await tx.siteInduction.count(),
        await tx.siteVisit.count(),
      ]),
    ).toEqual([0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.siteAccessRule.updateMany({ where: { id: rule.id }, data: { radiusMetres: 50 } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.siteVisit.deleteMany({ where: { id: visit.id } }))).toEqual({
      count: 0,
    });
    expect(await withTenant(db, starter, (tx) => tx.siteInduction.deleteMany({ where: { id: induction.id } }))).toEqual(
      {
        count: 0,
      },
    );
    await expect(ruleOf({ tenantId: demo }, starter)).rejects.toThrow();
    await expect(visitOf({ tenantId: starter }, starter)).rejects.toThrow();
    // The database refuses what the API never produces.
    await expect(ruleOf()).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) => tx.siteAccessRule.update({ where: { id: rule.id }, data: { radiusMetres: 1 } })),
    ).rejects.toThrow(/site_access_rule_valid/);
    await expect(
      withTenant(db, demo, (tx) => tx.siteAccessRule.update({ where: { id: rule.id }, data: { latitude: 120 } })),
    ).rejects.toThrow(/site_access_rule_valid/);
    // One open visit per person, and a visit can't end before it begins.
    await expect(visitOf()).rejects.toThrow();
    await expect(
      withTenant(db, demo, (tx) =>
        tx.siteVisit.update({
          where: { id: visit.id },
          data: { signedOutAt: new Date(visit.signedInAt.getTime() - 1000) },
        }),
      ),
    ).rejects.toThrow(/site_visit_window_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.siteInduction.update({
          where: { id: induction.id },
          data: { expiresAt: new Date('2026-01-01T00:00:00Z') },
        }),
      ),
    ).rejects.toThrow(/site_induction_window_valid/);
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.siteVisit.deleteMany({ where: { id: visit.id } });
      await tx.siteInduction.deleteMany({ where: { id: induction.id } });
      await tx.siteAccessRule.deleteMany({ where: { id: rule.id } });
    });
  }
});

it('isolates the document library, and refuses rows the API never produces', async () => {
  expect(await db.document.count()).toBe(0);
  const type = await withTenant(db, demo, (tx) =>
    tx.documentType.create({
      data: { tenantId: demo, key: 'rls_test', name: 'RLS test', requiredFields: ['reference'] },
    }),
  );
  const folder = await withTenant(db, demo, (tx) =>
    tx.documentFolder.create({ data: { tenantId: demo, name: 'RLS folder' } }),
  );
  const document = await withTenant(db, demo, (tx) =>
    tx.document.create({ data: { tenantId: demo, title: 'RLS document', folderId: folder.id, typeId: type.id } }),
  );
  const link = await withTenant(db, demo, (tx) =>
    tx.documentLink.create({
      data: { tenantId: demo, documentId: document.id, recordType: 'location', recordId: folder.id },
    }),
  );
  try {
    // Another organisation sees none of it and can change none of it.
    expect(
      await withTenant(db, starter, async (tx) => [
        await tx.documentFolder.count(),
        await tx.documentType.count(),
        await tx.document.count(),
        await tx.documentVersion.count(),
        await tx.documentLink.count(),
      ]),
    ).toEqual([0, 0, 0, 0, 0]);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.document.updateMany({ where: { id: document.id }, data: { title: 'x' } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.documentLink.deleteMany({ where: { id: link.id } }))).toEqual({
      count: 0,
    });
    await expect(
      withTenant(db, starter, (tx) => tx.document.create({ data: { tenantId: demo, title: 'Planted' } })),
    ).rejects.toThrow();
    // Nor can a document be filed in another organisation's folder.
    await expect(
      withTenant(db, starter, (tx) =>
        tx.document.create({ data: { tenantId: starter, title: 'Planted', folderId: folder.id } }),
      ),
    ).rejects.toThrow();
    // The database refuses what the API never produces.
    const change = (data: object) =>
      withTenant(db, demo, (tx) => tx.document.update({ where: { id: document.id }, data: data as never }));
    await expect(change({ status: 'deleted' })).rejects.toThrow(/document_status_valid/);
    await expect(change({ checkedOutById: demo })).rejects.toThrow(/document_checkout_valid/);
    await expect(change({ title: '' })).rejects.toThrow(/document_title_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.documentLink.create({
          data: { tenantId: demo, documentId: document.id, recordType: 'pet', recordId: demo },
        }),
      ),
    ).rejects.toThrow(/document_link_type_valid/);
    await expect(
      withTenant(db, demo, (tx) =>
        tx.documentType.create({ data: { tenantId: demo, key: 'bad', name: 'Bad', requiredFields: ['colour'] } }),
      ),
    ).rejects.toThrow(/document_type_valid/);
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.document.deleteMany({ where: { id: document.id } });
      await tx.documentFolder.deleteMany({ where: { id: folder.id } });
      await tx.documentType.deleteMany({ where: { id: type.id } });
    });
  }
  expect(await withTenant(db, demo, (tx) => tx.documentLink.count({ where: { id: link.id } }))).toBe(0);
});

it('isolates document share links, finds one only by its exact hash, and refuses rows the API never produces', async () => {
  const document = await withTenant(db, demo, (tx) =>
    tx.document.create({ data: { tenantId: demo, title: 'RLS shared document' } }),
  );
  const hash = 'rls-' + randomUUID();
  const make = (data: object) =>
    withTenant(db, demo, (tx) =>
      tx.documentShare.create({
        data: {
          tenantId: demo,
          documentId: document.id,
          recipient: 'Insurer',
          tokenHash: hash,
          expiresAt: new Date(Date.now() + 86_400_000),
          ...data,
        },
      }),
    );
  const share = await make({});
  try {
    // Another organisation sees none of it and can change none of it.
    expect(await withTenant(db, starter, (tx) => tx.documentShare.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.documentShare.updateMany({ where: { id: share.id }, data: { revokedAt: new Date() } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.documentShare.deleteMany({ where: { id: share.id } }))).toEqual({
      count: 0,
    });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.documentShare.create({
          data: {
            tenantId: demo,
            documentId: document.id,
            recipient: 'x',
            tokenHash: 'planted-' + randomUUID(),
            expiresAt: new Date(Date.now() + 86_400_000),
          },
        }),
      ),
    ).rejects.toThrow();
    // The database refuses what the API never produces.
    await expect(make({ tokenHash: 'bad-' + randomUUID(), recipient: ' ' })).rejects.toThrow(
      /document_share_recipient_valid/,
    );
    await expect(
      make({ tokenHash: 'bad-' + randomUUID(), expiresAt: new Date(Date.now() - 86_400_000) }),
    ).rejects.toThrow(/document_share_expiry_valid/);
    await expect(make({ tokenHash: 'bad-' + randomUUID(), downloadCount: -1 })).rejects.toThrow(
      /document_share_downloads_valid/,
    );
    // Outside any organisation the link is found only by its exact hash, and nothing can be listed.
    expect(await db.$queryRaw<{ tenant_id: string }[]>`SELECT tenant_id FROM find_document_share(${hash})`).toEqual([
      { tenant_id: demo },
    ]);
    expect(await db.$queryRaw<unknown[]>`SELECT * FROM find_document_share('nope')`).toEqual([]);
    expect(await db.$queryRaw<unknown[]>`SELECT * FROM find_document_share('')`).toEqual([]);
  } finally {
    await withTenant(db, demo, (tx) => tx.document.deleteMany({ where: { id: document.id } }));
  }
  expect(await withTenant(db, demo, (tx) => tx.documentShare.count({ where: { id: share.id } }))).toBe(0);
});

it('isolates workflow definitions, states and transitions between organisations', async () => {
  const wf = await withTenant(db, demo, (tx) =>
    tx.workflowDefinition.create({
      data: {
        tenantId: demo,
        entityType: 'request',
        name: 'RLS workflow',
        states: { create: [{ key: 'new', label: 'New', category: 'open', initial: true }] },
        transitions: { create: [{ fromKey: 'new', toKey: 'done', label: 'Close' }] },
      },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.workflowDefinition.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.workflowState.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.workflowTransition.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.workflowDefinition.updateMany({ where: { id: wf.id }, data: { name: 'hijacked' } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.workflowDefinition.deleteMany({ where: { id: wf.id } }))).toEqual({
      count: 0,
    });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.workflowDefinition.create({ data: { tenantId: demo, entityType: 'work_order', name: 'planted' } }),
      ),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, (tx) => tx.workflowDefinition.deleteMany({ where: { id: wf.id } }));
  }
  // Deleting the definition removes its states and moves.
  expect(await withTenant(db, demo, (tx) => tx.workflowState.count({ where: { workflowId: wf.id } }))).toBe(0);
});

it('isolates automation rules and their run history between organisations', async () => {
  const rule = await withTenant(db, demo, (tx) =>
    tx.automationRule.create({
      data: {
        tenantId: demo,
        name: 'RLS rule',
        entityType: 'work_order',
        trigger: 'created',
        actions: [{ type: 'add_note', text: 'x' }],
      },
    }),
  );
  await withTenant(db, demo, (tx) =>
    tx.automationRun.create({
      data: {
        tenantId: demo,
        ruleId: rule.id,
        mode: 'test',
        entityType: 'work_order',
        trigger: 'created',
        outcome: 'matched',
      },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.automationRule.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.automationRun.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.automationRule.updateMany({ where: { id: rule.id }, data: { enabled: true } }),
      ),
    ).toEqual({ count: 0 });
    expect(await withTenant(db, starter, (tx) => tx.automationRule.deleteMany({ where: { id: rule.id } }))).toEqual({
      count: 0,
    });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.automationRule.create({
          data: { tenantId: demo, name: 'planted', entityType: 'request', trigger: 'created' },
        }),
      ),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, (tx) => tx.automationRule.deleteMany({ where: { id: rule.id } }));
  }
  // Deleting the rule removes its history.
  expect(await withTenant(db, demo, (tx) => tx.automationRun.count({ where: { ruleId: rule.id } }))).toBe(0);
});

it('isolates approval flows, requests and delegations between organisations', async () => {
  const flow = await withTenant(db, demo, (tx) =>
    tx.approvalFlow.create({
      data: { tenantId: demo, name: 'RLS flow', stages: [{ name: 'One', mode: 'any', approverIds: ['x'] }] },
    }),
  );
  const request = await withTenant(db, demo, (tx) =>
    tx.approvalRequest.create({
      data: {
        tenantId: demo,
        flowId: flow.id,
        entityType: 'work_order',
        entityId: 'wo-1',
        amountMinor: 12_500n,
        flow: [],
        state: {},
      },
    }),
  );
  const delegation = await withTenant(db, demo, (tx) =>
    tx.approvalDelegation.create({
      data: { tenantId: demo, fromMemberId: flow.id, toMemberId: request.id },
    }),
  );
  try {
    expect(await withTenant(db, starter, (tx) => tx.approvalFlow.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.approvalRequest.count())).toBe(0);
    expect(await withTenant(db, starter, (tx) => tx.approvalDelegation.count())).toBe(0);
    expect(
      await withTenant(db, starter, (tx) =>
        tx.approvalRequest.updateMany({ where: { id: request.id }, data: { status: 'approved' } }),
      ),
    ).toEqual({ count: 0 });
    expect(
      await withTenant(db, starter, (tx) => tx.approvalDelegation.deleteMany({ where: { id: delegation.id } })),
    ).toEqual({ count: 0 });
    await expect(
      withTenant(db, starter, (tx) =>
        tx.approvalFlow.create({ data: { tenantId: demo, name: 'planted', stages: [] } }),
      ),
    ).rejects.toThrow();
  } finally {
    await withTenant(db, demo, async (tx) => {
      await tx.approvalDelegation.deleteMany({ where: { id: delegation.id } });
      await tx.approvalRequest.deleteMany({ where: { id: request.id } });
      await tx.approvalFlow.deleteMany({ where: { id: flow.id } });
    });
  }
});

/** Nightly demo reset, on a throwaway demo tenant so the shared demo personas are untouched. */
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/client';
import { resetDemo, seedRoles } from '../src/index';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL (owner) is required for the demo reset tests');
const db = new PrismaClient({ datasourceUrl: url });
afterAll(() => db.$disconnect());

describe('demo reset', () => {
  it('removes what visitors added and restores the built-in roles', async () => {
    const tenant = await db.tenant.create({
      data: { slug: `reset-test-${Date.now()}`, name: 'Reset Test', plan: 'starter', demo: true },
    });
    try {
      await seedRoles(db, tenant.id);
      const visitor = await db.account.create({
        data: { email: `visitor-${Date.now()}@test.example`, name: 'Visitor', passwordHash: 'x' },
      });
      const member = await db.membership.create({
        data: { tenantId: tenant.id, accountId: visitor.id, role: 'helpdesk', licence: 'full' },
      });
      const site = await db.location.create({
        data: { tenantId: tenant.id, name: 'Site', kind: 'site', code: 'SITE' },
      });
      const floor = await db.location.create({
        data: { tenantId: tenant.id, name: 'Floor', kind: 'floor', code: 'FLOOR', parentId: site.id },
      });
      await db.locationPath.create({ data: { tenantId: tenant.id, ancestorId: site.id, descendantId: floor.id } });
      await db.membershipSite.create({ data: { tenantId: tenant.id, membershipId: member.id, locationId: site.id } });
      const assetClass = await db.assetClass.create({
        data: { tenantId: tenant.id, scheme: 'custom', code: 'X', name: 'Class', group: 'Group' },
      });
      const parentAsset = await db.asset.create({
        data: { tenantId: tenant.id, locationId: floor.id, classId: assetClass.id, number: 'AST-1', name: 'System' },
      });
      await db.asset.create({
        data: { tenantId: tenant.id, locationId: floor.id, parentId: parentAsset.id, number: 'AST-2', name: 'Part' },
      });
      const complianceType = await db.complianceType.create({
        data: { tenantId: tenant.id, name: 'Visitor check', discipline: 'Fire', jurisdictions: [] },
      });
      const requirement = await db.complianceRequirement.create({
        data: { tenantId: tenant.id, typeId: complianceType.id, locationId: floor.id },
      });
      const certificate = await db.complianceCertificate.create({
        data: { tenantId: tenant.id, requirementId: requirement.id, issuedOn: new Date('2026-11-01'), result: 'pass' },
      });
      await db.complianceRemedial.create({
        data: {
          tenantId: tenant.id,
          requirementId: requirement.id,
          certificateId: certificate.id,
          title: 'Fix',
          severity: 'c3',
          dueOn: new Date('2027-01-01'),
        },
      });
      await db.complianceRequirement.create({
        data: { tenantId: tenant.id, typeId: complianceType.id, locationId: floor.id, assetId: parentAsset.id },
      });
      await db.role.create({ data: { tenantId: tenant.id, key: 'custom_x', name: 'X', permissions: [] } });
      await db.role.update({
        where: { tenantId_key: { tenantId: tenant.id, key: 'helpdesk' } },
        data: { permissions: [] },
      });
      await db.invite.create({
        data: {
          tenantId: tenant.id,
          email: 'a@test.example',
          role: 'requester',
          licence: 'requester',
          tokenHash: `h-${Date.now()}`,
          expiresAt: new Date(),
        },
      });
      await db.auditEvent.create({ data: { tenantId: tenant.id, action: 'x', entityType: 'x' } });
      await db.moduleSetting.create({ data: { tenantId: tenant.id, moduleKey: 'finance', enabled: false } });
      await db.termOverride.create({
        data: { tenantId: tenant.id, termKey: 'site', singular: 'School', plural: 'Schools' },
      });
      await db.ppmTaskTemplate.create({
        data: { tenantId: tenant.id, name: 'Visitor task', durationMinutes: 60, steps: [] },
      });
      await db.checklistTemplate.create({
        data: {
          tenantId: tenant.id,
          name: 'Visitor checklist',
          items: [{ label: 'Step', kind: 'tick', required: false }],
        },
      });

      // A request for quotes with a company asked and a quote sent: the reset must clear these before the company.
      const company = await db.contractor.create({
        data: { tenantId: tenant.id, number: 'CON-0001', name: 'Reset Co', trades: [] },
      });
      const request = await db.rfq.create({
        data: { tenantId: tenant.id, number: 'RFQ-0001', title: 'Quote', scope: 'Scope', status: 'open' },
      });
      await db.rfqInvitation.create({ data: { tenantId: tenant.id, rfqId: request.id, contractorId: company.id } });
      const quote = await db.rfqQuote.create({
        data: { tenantId: tenant.id, rfqId: request.id, contractorId: company.id, leadTimeDays: 1, totalMinor: 100 },
      });
      await db.rfqQuoteLine.createMany({
        data: [
          {
            tenantId: tenant.id,
            quoteId: quote.id,
            position: 0,
            description: 'Work',
            quantity: 1,
            unitMinor: 100,
            lineMinor: 100,
          },
        ],
      });

      await db.retentionPolicy.create({ data: { tenantId: tenant.id, dataType: 'notifications', retentionDays: 90 } });
      await db.legalHold.create({
        data: { tenantId: tenant.id, entityType: 'asset', entityId: company.id, reason: 'Visitor hold' },
      });

      const result = await resetDemo(db, { tenantIds: [tenant.id], reseed: false });

      expect(result).toEqual({ tenants: 1, removedAccounts: 1 });
      expect(await db.retentionPolicy.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.legalHold.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.rfq.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.rfqQuoteLine.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.account.findUnique({ where: { id: visitor.id } })).toBeNull();
      expect(await db.role.count({ where: { tenantId: tenant.id, builtin: false } })).toBe(0);
      expect(
        (await db.role.findUniqueOrThrow({ where: { tenantId_key: { tenantId: tenant.id, key: 'helpdesk' } } }))
          .permissions,
      ).toContain('people.read');
      expect(await db.invite.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.checklistTemplate.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.ppmTaskTemplate.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.auditEvent.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.moduleSetting.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.termOverride.count({ where: { tenantId: tenant.id } })).toBe(0);
      for (const count of [
        db.complianceType.count({ where: { tenantId: tenant.id } }),
        db.complianceRequirement.count({ where: { tenantId: tenant.id } }),
        db.complianceCertificate.count({ where: { tenantId: tenant.id } }),
        db.complianceRemedial.count({ where: { tenantId: tenant.id } }),
      ]) {
        expect(await count).toBe(0);
      }
      expect(await db.asset.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.assetClass.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.location.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.locationPath.count({ where: { tenantId: tenant.id } })).toBe(0);
      expect(await db.membershipSite.count({ where: { tenantId: tenant.id } })).toBe(0);
    } finally {
      await db.complianceRemedial.deleteMany({ where: { tenantId: tenant.id } });
      await db.complianceCertificate.deleteMany({ where: { tenantId: tenant.id } });
      await db.complianceRequirement.deleteMany({ where: { tenantId: tenant.id } });
      await db.complianceType.deleteMany({ where: { tenantId: tenant.id } });
      await db.moduleSetting.deleteMany({ where: { tenantId: tenant.id } });
      await db.termOverride.deleteMany({ where: { tenantId: tenant.id } });
      await db.asset.deleteMany({ where: { tenantId: tenant.id } });
      await db.assetClass.deleteMany({ where: { tenantId: tenant.id } });
      await db.location.deleteMany({ where: { tenantId: tenant.id } });
      await db.role.deleteMany({ where: { tenantId: tenant.id } });
      await db.tenant.delete({ where: { id: tenant.id } });
    }
  });

  it('puts the display choices of the shared demo personas back, and leaves other people’s alone', async () => {
    const stamp = Date.now();
    const tenant = await db.tenant.create({
      data: { slug: `reset-prefs-${stamp}`, name: 'Reset Preferences', plan: 'starter', demo: true },
    });
    const other = await db.tenant.create({
      data: { slug: `reset-prefs-other-${stamp}`, name: 'Other Demo', plan: 'starter', demo: true },
    });
    const persona = await db.account.create({
      data: {
        email: `persona-${stamp}@test.example`,
        name: 'Persona',
        passwordHash: 'x',
        isDemo: true,
        preferences: { navCollapsed: true },
      },
    });
    const elsewhere = await db.account.create({
      data: {
        email: `elsewhere-${stamp}@test.example`,
        name: 'Elsewhere',
        passwordHash: 'x',
        isDemo: true,
        preferences: { navCollapsed: true },
      },
    });
    try {
      await db.membership.create({
        data: { tenantId: tenant.id, accountId: persona.id, role: 'helpdesk', licence: 'full' },
      });
      await db.membership.create({
        data: { tenantId: other.id, accountId: elsewhere.id, role: 'helpdesk', licence: 'full' },
      });

      await resetDemo(db, { tenantIds: [tenant.id], reseed: false });

      expect((await db.account.findUniqueOrThrow({ where: { id: persona.id } })).preferences).toEqual({});
      // A demo account in a tenant that was not reset keeps its choices until that tenant is.
      expect((await db.account.findUniqueOrThrow({ where: { id: elsewhere.id } })).preferences).toEqual({
        navCollapsed: true,
      });
    } finally {
      await db.membership.deleteMany({ where: { tenantId: { in: [tenant.id, other.id] } } });
      await db.account.deleteMany({ where: { id: { in: [persona.id, elsewhere.id] } } });
      await db.role.deleteMany({ where: { tenantId: { in: [tenant.id, other.id] } } });
      await db.tenant.deleteMany({ where: { id: { in: [tenant.id, other.id] } } });
    }
  });

  it('never touches a tenant that isn’t a demo', async () => {
    const tenant = await db.tenant.create({
      data: { slug: `real-${Date.now()}`, name: 'Real Customer', plan: 'starter' },
    });
    try {
      await db.auditEvent.create({ data: { tenantId: tenant.id, action: 'x', entityType: 'x' } });
      expect(await resetDemo(db, { tenantIds: [tenant.id], reseed: false })).toEqual({
        tenants: 0,
        removedAccounts: 0,
      });
      expect(await db.auditEvent.count({ where: { tenantId: tenant.id } })).toBe(1);
    } finally {
      await db.auditEvent.deleteMany({ where: { tenantId: tenant.id } });
      await db.tenant.delete({ where: { id: tenant.id } });
    }
  });
});

import type { PrismaClient } from '@prisma/client';
import { COMPLIANCE_UK_LIBRARY, addDays, addMonths, localDate } from '@fmstead/shared';
import { seedId } from './ids';

/**
 * The demo organisation's compliance register: the UK type library, and requirements at a few sites with
 * certificates that give every status (compliant, compliant with actions, due soon, overdue, not applicable).
 * Dates are counted from the day the demo is seeded, so the statuses stay true.
 */
export async function seedCompliance(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const today = localDate(new Date(), 'Europe/London');
  const date = (value: string) => new Date(`${value}T00:00:00Z`);

  const typeIds = new Map<string, string>();
  for (const { key, ...entry } of COMPLIANCE_UK_LIBRARY) {
    const seededId = seedId(`compliance-type:${slug}:${key}`);
    const data = {
      name: entry.name,
      discipline: entry.discipline,
      legislation: entry.legislation ?? null,
      guidance: entry.guidance ?? null,
      jurisdictions: entry.jurisdictions,
      appliesTo: entry.appliesTo,
      frequencyMonths: entry.frequencyMonths,
      warnDays: entry.warnDays,
      resultScheme: entry.resultScheme,
      evidenceNote: entry.evidenceNote ?? null,
      templateKey: key,
      templateVersion: 1,
      builtin: true,
    };
    // A user may have retired the seeded row and installed the library entry again (a new row with the same name),
    // or renamed it. Reuse whichever active row stands for the entry and never write a name that is already taken.
    const active = await db.complianceType.findFirst({
      where: { tenantId, active: true, OR: [{ id: seededId }, { templateKey: key }, { name: entry.name }] },
      select: { id: true },
    });
    if (active) {
      const { name: _name, ...keepName } = data;
      await db.complianceType.update({ where: { id: active.id }, data: keepName });
      typeIds.set(key, active.id);
      continue;
    }
    typeIds.set(key, seededId);
    await db.complianceType.upsert({
      where: { id: seededId },
      create: { id: seededId, tenantId, ...data },
      update: { ...data, active: true },
    });
  }

  const location = (code: string) => db.location.findFirst({ where: { tenantId, code }, select: { id: true } });
  const responsible = seedId('membership:demo-estates:compliance');
  const owner = (await db.membership.findFirst({ where: { id: responsible }, select: { id: true } }))?.id ?? null;

  type Cert = {
    /** Days before today the check was done. */
    agoDays: number;
    result: 'pass' | 'fail' | 'satisfactory' | 'unsatisfactory' | 'none';
    issuedBy: string;
    remedials?: { title: string; severity: 'c1' | 'c2' | 'c3' | 'fi'; dueInDays: number }[];
  };
  const rows: {
    key: string;
    typeKey: string;
    site: string;
    asset?: string;
    contractor?: string;
    firstDueInDays?: number;
    notApplicableWhy?: string;
    cert?: Cert;
  }[] = [
    {
      key: 'cdf-gas',
      typeKey: 'gas_safety',
      site: 'CDF',
      contractor: 'Sparks Electrical Ltd',
      cert: { agoDays: 120, result: 'satisfactory', issuedBy: 'Gas Safe engineer' },
    },
    {
      key: 'cdf-eicr',
      typeKey: 'eicr',
      site: 'CDF',
      contractor: 'Sparks Electrical Ltd',
      cert: {
        agoDays: 400,
        result: 'satisfactory',
        issuedBy: 'Sparks Electrical Ltd',
        remedials: [{ title: 'Replace cracked socket outlet in plant room', severity: 'c3', dueInDays: 120 }],
      },
    },
    {
      key: 'cdf-fra',
      typeKey: 'fire_risk_assessment',
      site: 'CDF',
      cert: { agoDays: 345, result: 'satisfactory', issuedBy: 'Fire safety consultant' },
    },
    {
      key: 'cdf-alarm',
      typeKey: 'fire_alarm',
      site: 'CDF',
      cert: { agoDays: 220, result: 'pass', issuedBy: 'Alarm engineer' },
    },
    {
      key: 'cdf-leg',
      typeKey: 'legionella_risk_assessment',
      site: 'CDF',
      cert: {
        agoDays: 800,
        result: 'unsatisfactory',
        issuedBy: 'Water hygiene consultant',
        remedials: [{ title: 'Remove dead leg on first-floor washroom supply', severity: 'c2', dueInDays: -20 }],
      },
    },
    { key: 'cdf-asb', typeKey: 'asbestos_reinspection', site: 'CDF', firstDueInDays: -10 },
    { key: 'cdf-pat', typeKey: 'pat', site: 'CDF', firstDueInDays: 21 },
    {
      key: 'cdf-lift',
      typeKey: 'loler_lifts',
      site: 'CDF-G',
      asset: 'Passenger lift 1',
      cert: { agoDays: 170, result: 'pass', issuedBy: 'Lift insurer engineer' },
    },
    {
      key: 'bro-gas',
      typeKey: 'gas_safety',
      site: 'BRS-BL',
      notApplicableWhy: 'No gas supply: the office is electric only.',
    },
    {
      key: 'bro-eicr',
      typeKey: 'eicr',
      site: 'BRS-BL',
      cert: { agoDays: 90, result: 'satisfactory', issuedBy: 'Sparks Electrical Ltd' },
    },
    {
      key: 'man-fra',
      typeKey: 'fire_risk_assessment',
      site: 'MAN-BL',
      cert: { agoDays: 500, result: 'satisfactory', issuedBy: 'Fire safety consultant' },
    },
  ];

  for (const row of rows) {
    const loc = await location(row.site);
    const typeId = typeIds.get(row.typeKey);
    if (!loc || !typeId) continue;
    const asset = row.asset
      ? await db.asset.findFirst({
          where: { tenantId, name: { contains: row.asset } },
          select: { id: true, locationId: true },
        })
      : null;
    if (row.asset && !asset) continue;
    const id = seedId(`compliance-requirement:${slug}:${row.key}`);
    const data = {
      typeId,
      locationId: asset?.locationId ?? loc.id,
      assetId: asset?.id ?? null,
      responsibleId: owner,
      contractorName: row.contractor ?? null,
      notApplicable: !!row.notApplicableWhy,
      notApplicableWhy: row.notApplicableWhy ?? null,
      firstDueOn: row.firstDueInDays === undefined ? null : date(addDays(today, row.firstDueInDays)),
    };
    await db.complianceRequirement.upsert({ where: { id }, create: { id, tenantId, ...data }, update: data });

    if (!row.cert) continue;
    const type = COMPLIANCE_UK_LIBRARY.find((entry) => entry.key === row.typeKey)!;
    const issuedOn = addDays(today, -row.cert.agoDays);
    const certId = seedId(`compliance-certificate:${slug}:${row.key}`);
    const certData = {
      requirementId: id,
      reference: `DEMO-${row.key.toUpperCase()}`,
      issuedOn: date(issuedOn),
      expiresOn: type.frequencyMonths ? date(addMonths(issuedOn, type.frequencyMonths)) : null,
      result: row.cert.result,
      issuedBy: row.cert.issuedBy,
    };
    await db.complianceCertificate.upsert({
      where: { id: certId },
      create: { id: certId, tenantId, ...certData },
      update: certData,
    });
    for (const [index, remedial] of (row.cert.remedials ?? []).entries()) {
      const remedialId = seedId(`compliance-remedial:${slug}:${row.key}:${index}`);
      const remedialData = {
        requirementId: id,
        certificateId: certId,
        title: remedial.title,
        severity: remedial.severity,
        dueOn: date(addDays(today, remedial.dueInDays)),
        status: 'open',
      };
      await db.complianceRemedial.upsert({
        where: { id: remedialId },
        create: { id: remedialId, tenantId, ...remedialData },
        update: remedialData,
      });
    }
  }
}

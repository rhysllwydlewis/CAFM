import type { PrismaClient } from '@prisma/client';
import { addDays, addMonths, CONTRACTOR_DOCUMENT_TYPES, localDate, type ContractorDocumentType } from '@fmstead/shared';
import { seedId } from './ids';
import { nextNumber } from './numbering';

/**
 * The demo organisation's contractors: the companies of the contractor directory mockup, one still being onboarded
 * and one suspended, with Cara Lloyd of the contractor persona working for Sparks Electrical. Bank details are not
 * seeded: they are kept encrypted by the API.
 */
export async function seedContractors(db: PrismaClient): Promise<void> {
  const slug = 'demo-estates';
  const tenantId = seedId('tenant:' + slug);
  const now = new Date();
  const today = localDate(now, 'Europe/London');
  const date = (value: string) => new Date(`${value}T00:00:00Z`);

  const contractors = [
    {
      key: 'sparks',
      name: 'Sparks Electrical Ltd',
      trades: ['Electrical', 'EICR', 'PAT'],
      coverage: ['South Wales', 'Bristol'],
      contact: ['Cara Lloyd', 'cara@sparks.example', '029 2000 1100'],
      rates: [6200, 9300],
      terms: 30,
      preferred: true,
    },
    {
      key: 'severn-gas',
      name: 'Severn Gas Services',
      trades: ['Gas', 'Heating'],
      coverage: ['South Wales', 'South West'],
      contact: ['Pete Morgan', 'jobs@severngas.example', '0117 400 3300'],
      rates: [6500, 9800],
      terms: 30,
      preferred: true,
    },
    {
      key: 'aquasure',
      name: 'AquaSure Water Hygiene',
      trades: ['Legionella', 'Water treatment'],
      coverage: ['Wales', 'South West'],
      contact: ['Hannah Bevan', 'office@aquasure.example', '01633 800 800'],
      rates: [5800, 8700],
      terms: 30,
      preferred: false,
    },
    {
      key: 'castle-fire',
      name: 'Castle Fire & Security',
      trades: ['Fire alarms', 'Extinguishers', 'Doors'],
      coverage: ['South Wales'],
      contact: ['Mo Hassan', 'service@castlefire.example', '029 2000 4400'],
      rates: [6000, 9000],
      terms: 45,
      preferred: false,
    },
    {
      key: 'liftcare',
      name: 'Liftcare UK',
      trades: ['Lifts', 'LOLER'],
      coverage: ['Wales', 'South West'],
      contact: ['Dan Rees', 'service@liftcare.example', '0117 400 2200'],
      rates: [6800, 10200],
      terms: 30,
      preferred: false,
    },
    {
      key: 'bay-hvac',
      name: 'Bay HVAC Ltd',
      trades: ['HVAC', 'F-Gas', 'Chillers'],
      coverage: ['South Wales'],
      contact: ['Sian Price', 'jobs@bayhvac.example', '029 2000 5500'],
      rates: [7200, 10800],
      terms: 30,
      preferred: true,
    },
    {
      key: 'dragon-roofing',
      name: 'Dragon Roofing',
      trades: ['Roofing', 'Gutters', 'Shutters'],
      coverage: ['South Wales'],
      contact: ['Gareth Jones', 'office@dragonroofing.example', '01443 700 700'],
      rates: [5500, 8200],
      terms: 30,
      preferred: false,
    },
    {
      key: 'cleanco',
      name: 'CleanCo Facilities',
      trades: ['Cleaning', 'Waste'],
      coverage: ['Wales'],
      contact: ['Ruth Evans', 'contracts@cleanco.example', '029 2000 6600'],
      rates: [2800, 3900],
      terms: 14,
      preferred: false,
    },
    {
      key: 'valley-plumbing',
      name: 'Valley Plumbing',
      trades: ['Plumbing', 'Drainage'],
      coverage: ['South Wales'],
      contact: ['Ian Thomas', 'ian@valleyplumbing.example', '01685 900 900'],
      rates: [5200, 7800],
      terms: 30,
      preferred: false,
      status: 'suspended',
    },
    {
      key: 'northgate-lighting',
      name: 'Northgate Lighting',
      trades: ['Emergency lighting'],
      coverage: ['South West'],
      contact: ['Alison Ward', 'hello@northgate.example', '01179 111 222'],
      rates: [5900, 8800],
      terms: 30,
      preferred: false,
      status: 'onboarding',
    },
  ] as const;

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    for (const c of contractors) {
      const id = seedId(`contractor:${slug}:${c.key}`);
      const status = 'status' in c ? c.status : 'approved';
      const data = {
        name: c.name,
        status,
        trades: [...c.trades],
        coverage: [...c.coverage],
        contactName: c.contact[0],
        contactEmail: c.contact[1],
        contactPhone: c.contact[2],
        rateDayMinor: c.rates[0],
        rateOutOfHoursMinor: c.rates[1],
        paymentTermsDays: c.terms,
        preferred: c.preferred,
        approvedAt: status === 'onboarding' ? null : now,
        suspendedReason: status === 'suspended' ? 'insurance' : null,
        suspendedAt: status === 'suspended' ? now : null,
      };
      const existing = await tx.contractor.findUnique({ where: { id }, select: { id: true } });
      if (existing) await tx.contractor.update({ where: { id }, data });
      else
        await tx.contractor.create({
          data: { id, tenantId, number: await nextNumber(tx, tenantId, 'contractor'), ...data },
        });
    }
    // Insurances and accreditations. Liftcare's public liability runs out in six days, and Valley Plumbing's has gone,
    // which is why it is suspended.
    const accreditations: Record<string, ContractorDocumentType[]> = {
      sparks: ['niceic', 'chas'],
      'severn-gas': ['gas_safe', 'safecontractor'],
      aquasure: ['chas'],
      'castle-fire': ['bafe'],
      liftcare: ['leia', 'chas'],
      'bay-hvac': ['refcom', 'constructionline'],
      'dragon-roofing': ['chas'],
      cleanco: ['safecontractor'],
    };
    const held = (key: string, typeKey: ContractorDocumentType, expiresOn: string | null, extra = {}) => ({
      id: seedId(`contractor-document:${slug}:${key}:${typeKey}`),
      tenantId,
      contractorId: seedId(`contractor:${slug}:${key}`),
      typeKey,
      label: CONTRACTOR_DOCUMENT_TYPES[typeKey].label,
      expiresOn: expiresOn ? date(expiresOn) : null,
      ...extra,
    });
    const documents = contractors.flatMap((c) => {
      if (c.key === 'northgate-lighting') return [];
      const lapsed = c.key === 'valley-plumbing';
      const soon = c.key === 'liftcare';
      return [
        held(c.key, 'public_liability', lapsed ? addDays(today, -9) : soon ? addDays(today, 6) : addMonths(today, 9), {
          reference: 'PL-' + c.key.toUpperCase().slice(0, 4),
          coverMinor: 1_000_000_000,
        }),
        held(c.key, 'employers_liability', addMonths(today, 7), {
          reference: 'EL-' + c.key.toUpperCase().slice(0, 4),
          coverMinor: 1_000_000_000,
        }),
        ...(accreditations[c.key] ?? []).map((typeKey, index) =>
          held(c.key, typeKey, addMonths(today, 4 + index * 6), { reference: typeKey.toUpperCase() + '-1042' }),
        ),
      ];
    });
    for (const document of documents) {
      const { id, ...rest } = document;
      await tx.contractorDocument.upsert({ where: { id }, create: document, update: rest });
    }

    // Two requests for documents: Valley Plumbing's replacement insurance is overdue, and Liftcare was asked for its
    // CHAS certificate, so the requests page has something to show and chase.
    const asked = [
      {
        key: 'valley-plumbing',
        typeKey: 'public_liability',
        due: addDays(today, -5),
        note: 'Please send the new certificate.',
      },
      { key: 'liftcare', typeKey: 'chas', due: addDays(today, 12), note: null },
    ] as const;
    for (const request of asked) {
      const id = seedId(`contractor-document-request:${slug}:${request.key}:${request.typeKey}`);
      const data = {
        tenantId,
        contractorId: seedId(`contractor:${slug}:${request.key}`),
        typeKey: request.typeKey,
        label: CONTRACTOR_DOCUMENT_TYPES[request.typeKey as ContractorDocumentType].label,
        note: request.note,
        dueOn: date(request.due),
        requestedAt: new Date(Date.now() - 10 * 86_400_000),
      };
      await tx.contractorDocumentRequest.upsert({ where: { id }, create: { id, ...data }, update: data });
    }

    // The contractor persona works for Sparks Electrical.
    const membershipId = seedId(`membership:${slug}:contractor`);
    const contractorId = seedId(`contractor:${slug}:sparks`);
    await tx.contractorUser.deleteMany({ where: { tenantId, membershipId } });
    await tx.contractorUser.create({ data: { tenantId, contractorId, membershipId } });

    // Jobs sent to Sparks, so Cara has something to accept in the contractor portal.
    const desk = seedId(`membership:${slug}:helpdesk`);
    const jobs = [
      {
        number: 'WO-10420',
        title: 'UPS battery alarm in the comms room',
        description: 'The UPS is alarming for a failed battery module. Test and replace the module.',
        status: 'assigned',
        priority: 1,
        location: 'CDF-PLANT',
        age: 20,
        nteMinor: 60_000,
      },
      {
        number: 'WO-10421',
        title: 'Install RCD protection on distribution board 3',
        description: 'Fit RCD protection to the circuits flagged C2 on the last electrical inspection.',
        status: 'assigned',
        priority: 2,
        location: 'CDF',
        age: 60,
        nteMinor: null,
      },
      {
        number: 'WO-10422',
        title: 'Replace emergency light on stair 3',
        description: 'The emergency light on stair 3 fails its monthly test. Replace the unit.',
        status: 'assigned',
        priority: 3,
        location: 'CDF',
        age: 240,
        nteMinor: 25_000,
      },
      {
        number: 'WO-10423',
        title: 'Rewire socket circuit in the print room',
        description: 'Two sockets trip the circuit. Trace and repair the fault.',
        status: 'on_site',
        priority: 3,
        location: 'BRS',
        age: 900,
        nteMinor: null,
      },
    ] as const;
    for (const job of jobs) {
      const id = seedId('work-order:demo-estates:' + job.number);
      const createdAt = new Date(now.getTime() - job.age * 60_000);
      const at = (minutes: number) => new Date(createdAt.getTime() + minutes * 60_000);
      const data = {
        tenantId,
        number: job.number,
        title: job.title,
        description: job.description,
        status: job.status,
        locationId: seedId(`location:${slug}:${job.location}`),
        contractorId,
        createdById: desk,
        impact: job.priority <= 2 ? 1 : 2,
        urgency: job.priority <= 2 ? 1 : 2,
        priority: job.priority,
        responseDueAt: at(job.priority === 1 ? 40 : 240),
        attendDueAt: at(job.priority === 1 ? 120 : 480),
        fixDueAt: at(job.priority <= 2 ? 480 : 1440),
        firstResponseAt: at(10),
        attendedAt: job.status === 'on_site' ? at(120) : null,
        nteMinor: job.nteMinor,
        submissionKey: 'demo:' + job.number,
        submissionHash: 'demo-seed',
        createdAt,
      };
      await tx.workOrder.upsert({
        where: { id },
        update: { contractorId, status: job.status },
        create: {
          id,
          ...data,
          entries: {
            create: [
              { kind: 'status', body: 'Work order raised', authorId: desk, createdAt },
              {
                kind: 'assignment',
                body: 'Sent to Sparks Electrical Ltd (contractor)',
                authorId: desk,
                createdAt: at(10),
              },
            ],
          },
        },
      });
    }
  });
}

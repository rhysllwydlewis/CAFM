import { Prisma } from '@fmstead/db';
import {
  contractContactSchema,
  contractState,
  criticalDates,
  monthlyFeeMinor,
  type ContractContact,
  type ContractDetail,
  type ContractKind,
  type ContractStatus,
  type ContractSummary,
} from '@fmstead/shared';

const dayOf = (value: Date) => value.toISOString().slice(0, 10);

export const contractInclude = {
  owner: { select: { account: { select: { name: true } } } },
  locations: {
    select: { location: { select: { id: true, name: true, kind: true, code: true } } },
  },
  slas: { orderBy: { priority: 'asc' } },
  dates: { orderBy: [{ on: 'asc' }, { id: 'asc' }] },
  sorLibrary: { select: { id: true, name: true } },
  _count: { select: { attachments: true } },
} satisfies Prisma.ContractInclude;

export type ContractRow = Prisma.ContractGetPayload<{ include: typeof contractInclude }>;

/** The stored list of contacts, ignoring any entry that is not a well-formed contact. */
function contacts(value: Prisma.JsonValue): ContractContact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = contractContactSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

export function toSummary(row: ContractRow, today: string): ContractSummary {
  const term = {
    status: row.status as ContractStatus,
    startsOn: dayOf(row.startsOn),
    endsOn: row.endsOn ? dayOf(row.endsOn) : null,
    noticeDays: row.noticeDays,
    breakOn: row.breakOn ? dayOf(row.breakOn) : null,
    autoRenews: row.autoRenews,
  };
  const state = contractState(term, today);
  const watching = state === 'active' || state === 'ending' || state === 'upcoming';
  const dates = watching
    ? criticalDates(
        term,
        row.dates.map((d) => ({ id: d.id, label: d.label, on: dayOf(d.on), done: d.done })),
        today,
        0,
      )
    : [];
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    kind: row.kind as ContractKind,
    counterparty: row.counterparty,
    status: term.status,
    state,
    startsOn: term.startsOn,
    endsOn: term.endsOn,
    annualValueMinor: row.annualValueMinor,
    currency: row.currency,
    ownerName: row.owner?.account.name ?? null,
    nextDate: dates[0] ?? null,
    locationCount: row.locations.length,
  };
}

export function toDetail(row: ContractRow, today: string): ContractDetail {
  const { locationCount: _count, ...summary } = toSummary(row, today);
  const term = {
    status: row.status as ContractStatus,
    startsOn: dayOf(row.startsOn),
    endsOn: row.endsOn ? dayOf(row.endsOn) : null,
    noticeDays: row.noticeDays,
    breakOn: row.breakOn ? dayOf(row.breakOn) : null,
    autoRenews: row.autoRenews,
  };
  const dates = row.dates.map((d) => ({
    id: d.id,
    label: d.label,
    on: dayOf(d.on),
    note: d.note,
    done: d.done,
  }));
  return {
    ...summary,
    reference: row.reference,
    autoRenews: row.autoRenews,
    noticeDays: row.noticeDays,
    breakOn: term.breakOn,
    scope: row.scope,
    ownerId: row.ownerId,
    escalation: contacts(row.escalation),
    monthlyFeeMinor: monthlyFeeMinor(row.annualValueMinor),
    version: row.version,
    locations: row.locations
      .map(({ location }) => location)
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    slas: row.slas.map((sla) => ({
      id: sla.id,
      priority: sla.priority,
      respondMinutes: sla.respondMinutes,
      attendMinutes: sla.attendMinutes,
      fixMinutes: sla.fixMinutes,
      businessHours: sla.businessHours,
    })),
    dates,
    criticalDates: criticalDates(term, dates, today),
    fileCount: row._count.attachments,
    creditBps: row.creditBps,
    capBps: row.capBps,
    disputeDays: row.disputeDays,
    exclusionsNote: row.exclusionsNote,
    sorLibrary: row.sorLibrary,
    sorAdjustmentBps: row.sorAdjustmentBps,
  };
}

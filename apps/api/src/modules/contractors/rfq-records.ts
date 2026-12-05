import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma, Tx } from '@fmstead/db';
import type { AuthContext } from '../../core/session';
import { visibleJobs } from './contractor-records';
import type {
  PortalRfq,
  RfqDetail,
  RfqInvitationStatus,
  RfqQuoteStatus,
  RfqQuoteView,
  RfqStatus,
  RfqSummary,
} from '@fmstead/shared';

export const rfqInclude = {
  workOrder: { select: { id: true, number: true } },
  invitations: {
    include: { contractor: { select: { name: true } } },
    orderBy: [{ invitedAt: 'asc' as const }, { id: 'asc' as const }],
  },
  quotes: {
    include: { contractor: { select: { name: true } }, lines: { orderBy: { position: 'asc' as const } } },
    orderBy: [{ totalMinor: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.RfqInclude;

export type RfqRow = Prisma.RfqGetPayload<{ include: typeof rfqInclude }>;
type QuoteRow = RfqRow['quotes'][number];

export const missingRfq = () =>
  new NotFoundException({ code: 'rfq_not_found', message: 'Request for quotes not found.' });
export const staleRfq = () =>
  new ConflictException({ code: 'stale_rfq', message: 'This request has changed. Refresh it and try again.' });

export async function loadRfq(tx: Tx, tenantId: string, id: string): Promise<RfqRow> {
  const row = await tx.rfq.findFirst({ where: { tenantId, id }, include: rfqInclude });
  if (!row) throw missingRfq();
  return row;
}

/** Whether quotes can be sent now: the request is open and its closing time, if it has one, has not passed. */
export const acceptingQuotes = (row: { status: string; closesAt: Date | null }, now = new Date()) =>
  row.status === 'open' && (!row.closesAt || row.closesAt > now);

function quoteView(row: QuoteRow, all: QuoteRow[]): RfqQuoteView {
  // A tie is a tie for every quote that shares it.
  const best = <K extends 'totalMinor' | 'leadTimeDays'>(key: K) => Math.min(...all.map((quote) => quote[key]));
  const longest = Math.max(...all.map((quote) => quote.warrantyMonths));
  return {
    id: row.id,
    contractorId: row.contractorId,
    contractorName: row.contractor.name,
    status: row.status as RfqQuoteStatus,
    leadTimeDays: row.leadTimeDays,
    warrantyMonths: row.warrantyMonths,
    validUntil: row.validUntil?.toISOString().slice(0, 10) ?? null,
    note: row.note,
    totalMinor: row.totalMinor,
    submittedAt: row.submittedAt.toISOString(),
    lines: row.lines.map((line) => ({
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unitMinor: line.unitMinor,
      lineMinor: line.lineMinor,
    })),
    lowest: all.length > 1 && row.totalMinor === best('totalMinor'),
    fastest: all.length > 1 && row.leadTimeDays === best('leadTimeDays'),
    longestWarranty: all.length > 1 && longest > 0 && row.warrantyMonths === longest,
  };
}

export function toSummary(row: RfqRow): RfqSummary {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status as RfqStatus,
    workOrder: row.workOrder,
    closesAt: row.closesAt?.toISOString() ?? null,
    invited: row.invitations.length,
    quoted: row.quotes.length,
    currency: row.currency,
    lowestMinor: row.quotes.length ? Math.min(...row.quotes.map((quote) => quote.totalMinor)) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toDetail(row: RfqRow): RfqDetail {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    scope: row.scope,
    status: row.status as RfqStatus,
    workOrder: row.workOrder,
    closesAt: row.closesAt?.toISOString() ?? null,
    currency: row.currency,
    createdAt: row.createdAt.toISOString(),
    version: row.version,
    awardedQuoteId: row.awardedQuoteId,
    awardedAt: row.awardedAt?.toISOString() ?? null,
    awardNote: row.awardNote,
    invitations: row.invitations.map((invitation) => ({
      contractorId: invitation.contractorId,
      contractorName: invitation.contractor.name,
      status: invitation.status as RfqInvitationStatus,
      declineNote: invitation.declineNote,
      invitedAt: invitation.invitedAt.toISOString(),
      respondedAt: invitation.respondedAt?.toISOString() ?? null,
    })),
    quotes: row.quotes.map((quote) => quoteView(quote, row.quotes)),
  };
}

/** What one invited company sees: the request and its own quote, never the other companies or their prices. */
export function toPortal(row: RfqRow, contractorId: string): PortalRfq | null {
  const invitation = row.invitations.find((entry) => entry.contractorId === contractorId);
  if (!invitation || row.status === 'draft') return null;
  const mine = row.quotes.find((quote) => quote.contractorId === contractorId);
  const view = mine ? quoteView(mine, [mine]) : null;
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    scope: row.scope,
    status: row.status as RfqStatus,
    closesAt: row.closesAt?.toISOString() ?? null,
    currency: row.currency,
    invitation: invitation.status as RfqInvitationStatus,
    canQuote: acceptingQuotes(row) && invitation.status !== 'declined',
    quote: view && {
      id: view.id,
      status: view.status,
      leadTimeDays: view.leadTimeDays,
      warrantyMonths: view.warrantyMonths,
      validUntil: view.validUntil,
      note: view.note,
      totalMinor: view.totalMinor,
      submittedAt: view.submittedAt,
      lines: view.lines,
    },
  };
}

/** The linked jobs this person may see, by their work order permission and sites. The rest show as no link. */
async function visibleJobIds(tx: Tx, auth: AuthContext, rows: RfqRow[]): Promise<Set<string>> {
  const ids = [...new Set(rows.flatMap((row) => (row.workOrder ? [row.workOrder.id] : [])))];
  const scope = visibleJobs(auth);
  if (ids.length === 0 || !scope) return new Set();
  const found = await tx.workOrder.findMany({
    where: { AND: [scope, { tenantId: auth.membership!.tenantId, id: { in: ids } }] },
    select: { id: true },
  });
  return new Set(found.map((job) => job.id));
}

export async function summariesFor(tx: Tx, auth: AuthContext, rows: RfqRow[]): Promise<RfqSummary[]> {
  const seen = await visibleJobIds(tx, auth, rows);
  return rows.map((row) => ({
    ...toSummary(row),
    workOrder: row.workOrder && seen.has(row.workOrder.id) ? row.workOrder : null,
  }));
}

export async function detailFor(tx: Tx, auth: AuthContext, row: RfqRow): Promise<RfqDetail> {
  const seen = await visibleJobIds(tx, auth, [row]);
  return { ...toDetail(row), workOrder: row.workOrder && seen.has(row.workOrder.id) ? row.workOrder : null };
}

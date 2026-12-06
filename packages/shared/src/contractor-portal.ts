import { z } from 'zod';
import type { WorkOrderPauseReason, WorkOrderStatus } from './work-orders';

/** The tabs of the contractor's job list (`contractors-03-portal`). */
export const PORTAL_JOB_TABS = ['new', 'accepted', 'awaiting', 'completed'] as const;
export type PortalJobTab = (typeof PORTAL_JOB_TABS)[number];
export const PORTAL_JOB_TAB_LABELS: Record<PortalJobTab, string> = {
  new: 'New',
  accepted: 'Accepted',
  awaiting: 'Awaiting info',
  completed: 'Completed',
};

/** Which tab a job is on, from where it is in its life. A paused job is waiting on someone, so it is "awaiting info". */
export function portalJobTab(status: WorkOrderStatus): PortalJobTab | null {
  if (status === 'assigned') return 'new';
  if (status === 'paused') return 'awaiting';
  if (status === 'completed' || status === 'verified' || status === 'closed') return 'completed';
  if (status === 'accepted' || status === 'travelling' || status === 'on_site') return 'accepted';
  return null;
}

export const declineJobSchema = z.object({ reason: z.string().trim().min(1).max(600) }).strict();
export interface PortalJob {
  id: string;
  number: string;
  title: string;
  /** The status key: a built-in one, or one the organisation added. */
  status: string;
  statusLabel: string;
  pauseReason: WorkOrderPauseReason | null;
  tab: PortalJobTab;
  priority: number;
  site: string;
  /** Where in the site, when the job is in a room, floor or building rather than at the site itself. */
  place: string | null;
  /** Where to report, from the site's notes, when it has any. */
  access: string | null;
  /** The not-to-exceed limit in minor units, when there is one. */
  nteMinor: number | null;
  currency: string;
  respondBy: string | null;
  fixBy: string | null;
  /** The moves the contractor may make from here. */
  nextStatuses: string[];
  /** The same moves with the names the organisation gave them. */
  moves: { status: string; label: string; requireReason: boolean }[];
  canRespond: boolean;
}

export interface PortalDocumentNotice {
  id: string;
  label: string;
  expiresOn: string | null;
  status: 'expiring' | 'expired';
}

/** A certificate the company has sent that staff haven't accepted yet. */
export interface PortalSubmittedDocument {
  id: string;
  label: string;
  expiresOn: string | null;
  fileCount: number;
  submittedAt: string;
}

/** A document the organisation has asked the company for and has not had yet. */
export interface PortalDocumentRequest {
  id: string;
  typeKey: string;
  label: string;
  note: string | null;
  dueOn: string | null;
}

export interface PortalOverview {
  company: { id: string; number: string; name: string; status: string };
  organisation: string;
  counts: Record<PortalJobTab, number> & { inProgress: number };
  jobs: PortalJob[];
  notices: PortalDocumentNotice[];
  /** Certificates sent from the portal that are waiting for staff to accept them. */
  submitted: PortalSubmittedDocument[];
  /** Documents the organisation is waiting for. */
  requests: PortalDocumentRequest[];
}

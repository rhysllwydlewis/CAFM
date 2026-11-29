import { z } from 'zod';
import type { SiteCalendar } from './site-calendar';

/** Read models for the admin console (P1-09). */
export type AdminChecklistItem = { key: string; label: string; done: boolean; href: string };

export type AdminOverview = {
  organisation: string;
  plan: string;
  superUsers: number;
  activeUsers: number;
  /** Active members per licence type: full, mobile, contractor, requester, client, read_only. */
  licences: Record<string, number>;
  /** Active full users plus pending full invites, against the plan limit (null means unlimited). */
  fullSeats: { used: number; limit: number | null };
  pendingInvites: number;
  changesLast7Days: { count: number; people: number };
  checklist: AdminChecklistItem[];
};

export type AdminUser = {
  membershipId: string;
  name: string;
  email: string | null;
  username: string | null;
  title: string | null;
  role: string;
  roleLabel: string;
  licence: string;
  status: 'active' | 'deactivated' | 'invited';
  lastSignIn: string | null;
};

/** A team and who is in it (P1-09b). */
export type Team = {
  id: string;
  name: string;
  description: string | null;
  members: { membershipId: string; name: string; roleLabel: string }[];
};

/** Who is limited to which sites (P1-09b). Super Users and unrestricted people have `restricted: false`. */
export type SiteAccessOverview = {
  /** True when the signed-in admin is limited to certain sites and so manages only people inside them. */
  delegated: boolean;
  /** The regions and sites the admin may hand out. */
  areas: { id: string; name: string; code: string; kind: 'region' | 'site' }[];
};

/** One person's site limit. Read one at a time, so the overview never carries everyone's grants. */
export type MemberSiteAccess = { membershipId: string; restricted: boolean; locationIds: string[] };

/** One site's business calendar for the admin overview (P1-09d). `calendar` is null when none is set. */
export type AdminCalendarSite = {
  id: string;
  name: string;
  code: string;
  calendar: SiteCalendar | null;
};
/** How many people the Users screen and its pickers load at a time. */
export const ADMIN_USERS_PAGE_SIZE = 50;
export const MAX_ADMIN_USERS_PAGE_SIZE = 200;
/**
 * One page of people for the Users screen, in name order. `q` matches name, email or username. `status: 'active'` leaves
 * out people who have left or been suspended. `after` is the `nextCursor` of the page before.
 */
export const adminUsersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'all']).default('all'),
  after: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_ADMIN_USERS_PAGE_SIZE).default(ADMIN_USERS_PAGE_SIZE),
});
/** `total` counts everyone who matches, not just this page. `nextCursor` is null on the last page. */
export type AdminUsersPage = {
  users: AdminUser[];
  total: number;
  nextCursor: string | null;
  /** The roles held by the people this person can see, whatever the search or page, for the role choices. */
  roles: { key: string; name: string }[];
};

/** How many sites the calendars screen shows at a time. */
export const ADMIN_CALENDARS_PAGE_SIZE = 100;
export const adminCalendarsQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });

/**
 * One page of sites, in name order. `total` and `missing` count every open site the person can see, not just this
 * page, so the warning and the paging are true however many sites there are. `page` is the page actually returned: a
 * page past the end gives the last one.
 */
export type AdminCalendars = {
  sites: AdminCalendarSite[];
  page: number;
  pageSize: number;
  total: number;
  /** Sites with no calendar, or whose stored calendar no longer validates, across all pages. */
  missing: number;
};

/** The audit log's "Who" choices: people who appear in the log, matching `q`, up to `limit` in name order. */
export const MAX_AUDIT_ACTORS = 100;
export const auditActorsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_AUDIT_ACTORS).default(MAX_AUDIT_ACTORS),
});

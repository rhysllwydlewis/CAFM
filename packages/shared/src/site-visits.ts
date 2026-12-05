import { z } from 'zod';

const uuid = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => value || null);

export const SITE_FENCE_MIN_METRES = 10;
export const SITE_FENCE_MAX_METRES = 5000;
export const SITE_FENCE_DEFAULT_METRES = 200;

/** A site's check-in rule: the point and radius of its geo-fence, and whether an induction is needed. */
export const siteAccessRuleSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusMetres: z
    .number()
    .int()
    .min(SITE_FENCE_MIN_METRES)
    .max(SITE_FENCE_MAX_METRES)
    .default(SITE_FENCE_DEFAULT_METRES),
  inductionRequired: z.boolean().default(true),
  inductionValidDays: z.number().int().min(1).max(3650).nullable().optional().default(null),
});
export type SiteAccessRuleInput = z.infer<typeof siteAccessRuleSchema>;

export const siteInductionSchema = z.object({
  locationId: uuid,
  membershipId: uuid,
  /** When it was done. Defaults to now; it can't be in the future. */
  completedAt: z.string().datetime().optional(),
  note: optionalText(500),
});
export type SiteInductionInput = z.infer<typeof siteInductionSchema>;

/** The phone's position, sent with a sign-in or sign-out. Without it the site can't check the fence. */
export const sitePositionSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const siteSignInSchema = z.object({
  locationId: uuid,
  position: sitePositionSchema.nullable().optional().default(null),
  note: optionalText(500),
});
export type SiteSignInInput = z.infer<typeof siteSignInSchema>;

export const siteSignOutSchema = z.object({
  position: sitePositionSchema.nullable().optional().default(null),
});

export const listSiteVisitsSchema = z.object({
  locationId: uuid.optional(),
  contractorId: uuid.optional(),
  /** Only people still on site. */
  open: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

const EARTH_RADIUS_METRES = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance between two points, in whole metres (haversine). */
export function distanceMetres(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_METRES * Math.asin(Math.min(1, Math.sqrt(h))));
}

export interface SiteAccessRuleView {
  locationId: string;
  latitude: number;
  longitude: number;
  radiusMetres: number;
  inductionRequired: boolean;
  inductionValidDays: number | null;
  version: number;
}

export interface SiteInductionView {
  id: string;
  locationId: string;
  locationName: string;
  contractorId: string;
  contractorName: string;
  membershipId: string;
  personName: string;
  completedAt: string;
  expiresAt: string | null;
  note: string | null;
}

export interface SiteVisitView {
  id: string;
  locationId: string;
  locationName: string;
  contractorId: string;
  contractorName: string;
  membershipId: string;
  personName: string;
  signedInAt: string;
  signedOutAt: string | null;
  inDistanceM: number | null;
  outDistanceM: number | null;
}

/** What the portal shows a contractor: where they are signed in now and the sites they can sign in to. */
export interface PortalSiteVisits {
  current: SiteVisitView | null;
  sites: { locationId: string; name: string; geoChecked: boolean; inductionRequired: boolean; inducted: boolean }[];
  recent: SiteVisitView[];
}

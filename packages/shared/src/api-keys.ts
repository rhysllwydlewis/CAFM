import { z } from 'zod';

/**
 * Public API keys (P2A-09, doc 03 "Integration"). A key belongs to the organisation, not to a person, and carries a
 * short list of scopes. Version 1 of the API is read-only, so every scope is a read scope.
 */

export const API_KEY_SCOPES = [
  { key: 'requests:read', label: 'Read requests' },
  { key: 'work_orders:read', label: 'Read work orders' },
  { key: 'assets:read', label: 'Read assets' },
  { key: 'locations:read', label: 'Read sites and spaces' },
] as const satisfies readonly { key: string; label: string }[];

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]['key'];
export const API_KEY_SCOPE_KEYS = API_KEY_SCOPES.map((s) => s.key) as [ApiKeyScope, ...ApiKeyScope[]];

/** Keys start with this, so a leaked one is easy to spot in a code search and to report. */
export const API_KEY_PREFIX = 'fms_';
/** Most keys an organisation can have live at once. */
export const API_KEY_LIMIT = 25;
/** The longest a key can last, in days. */
export const API_KEY_MAX_DAYS = 730;

export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(1, 'Name the key so you know where it is used.').max(120),
    scopes: z
      .array(z.enum(API_KEY_SCOPE_KEYS))
      .min(1, 'Choose at least one thing the key can read.')
      .transform((list) => [...new Set(list)]),
    /** Days until the key stops working. Null never expires. */
    expiresInDays: z.number().int().min(1).max(API_KEY_MAX_DAYS).nullable().default(365),
  })
  .strict();
export type CreateApiKeyInput = z.infer<typeof createApiKeySchema>;

export interface ApiKeyItem {
  id: string;
  name: string;
  /** The first characters of the key, enough to recognise it. The rest is never stored. */
  prefix: string;
  scopes: ApiKeyScope[];
  state: 'active' | 'expired' | 'revoked';
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  createdByName: string | null;
  revokedAt: string | null;
}

export interface CreatedApiKey {
  /** The whole key. It is shown once, because only a hash of it is kept. */
  key: string;
  item: ApiKeyItem;
}

/** Page size for the public API lists. */
export const PUBLIC_API_PAGE_SIZE = 100;

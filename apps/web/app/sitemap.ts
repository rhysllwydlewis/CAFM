import type { MetadataRoute } from 'next';
import { configuredAppUrl } from '@/lib/public-url';

export const dynamic = 'force-dynamic';

/** The public pages worth indexing. The placeholder information pages are left out until they have words. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = configuredAppUrl();
  if (!base) return [];
  return ['/', '/tools/building-moisture-visualiser'].map((path) => ({ url: `${base}${path}` }));
}

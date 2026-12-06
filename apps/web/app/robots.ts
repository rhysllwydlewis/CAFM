import type { MetadataRoute } from 'next';
import { configuredAppUrl } from '@/lib/public-url';

export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  const base = configuredAppUrl();
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/app/',
        '/api/',
        '/m/',
        '/portal/',
        '/job/',
        '/shared/',
        '/asset-qr/',
        '/location-qr/',
        '/t/',
        '/accept-invite/',
        '/reset-password',
        '/forgot-password',
        '/mfa-setup',
        '/password-change',
        '/select-organisation',
      ],
    },
    ...(base ? { sitemap: `${base}/sitemap.xml` } : {}),
  };
}

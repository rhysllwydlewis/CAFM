import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { PriorityNamesProvider } from '@/components/priority-names';
import { currentUser } from '@/lib/session';
import { displayTerms } from '@/lib/terms';
import { ImpersonationBanner } from '../(app)/shell/impersonation-banner';
import { MobileShell } from './m/mobile-shell';

export const metadata: Metadata = {
  title: 'My jobs',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'FM Stead', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#136B7A', width: 'device-width', initialScale: 1 };

/** Signed-in people only. The page itself holds no job data: that is read from the phone's own store. */
export default async function MobileLayout({ children }: { children: ReactNode }) {
  const user = await currentUser('/m');
  // The job sync is refused until two-step verification is set up, so send the person to set it up first.
  // The job sync is refused until the person has chosen their own password too.
  if (user.passwordChangeRequired) redirect('/password-change');
  // If two-step set-up is also due, it comes after the password.
  if (user.mfaSetupRequired) redirect('/mfa-setup');
  const display = await displayTerms();
  return (
    <MobileShell
      membershipId={user.membershipId}
      rounds={feature(user.entitlements, 'compliance') && can(user, 'inspections.read')}
      permits={feature(user.entitlements, 'health_safety') && can(user, 'safety.read')}
    >
      {user.impersonation && <ImpersonationBanner viewing={user.name} {...user.impersonation} />}
      <PriorityNamesProvider display={display}>{children}</PriorityNamesProvider>
    </MobileShell>
  );
}

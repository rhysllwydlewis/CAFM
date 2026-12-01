import type { Metadata } from 'next';
import { TERMS_VERSION } from '@fmstead/shared';
import { InfoPage } from '../info-page';

export const metadata: Metadata = { title: 'Terms of service' };

// The legal text is written and approved outside engineering; this page shows the version people accept.
// People are sent here from the invitation page, so it must stay readable without signing in.
export default function TermsPage() {
  return (
    <InfoPage title="Terms of service">
      <p>
        Version {TERMS_VERSION}. The full terms of service will be published here before FM Stead is offered to
        customers. During the pilot, your organisation&apos;s agreement with us applies.
      </p>
    </InfoPage>
  );
}

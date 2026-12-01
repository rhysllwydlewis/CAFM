import type { Metadata } from 'next';
import { InfoPage } from '../info-page';

export const metadata: Metadata = { title: 'Contact', robots: { index: false } };

export default function Page() {
  return (
    <InfoPage title="Contact">
      <p>
        Contact details will be published here shortly. If you already have an account, ask your organisation&apos;s
        administrator.
      </p>
    </InfoPage>
  );
}

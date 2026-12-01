import type { Metadata } from 'next';
import { InfoPage } from '../info-page';

export const metadata: Metadata = { title: 'Privacy notice', robots: { index: false } };

export default function Page() {
  return (
    <InfoPage title="Privacy notice">
      <p>This page is being written. It will be published here before FM Stead is offered to customers.</p>
    </InfoPage>
  );
}

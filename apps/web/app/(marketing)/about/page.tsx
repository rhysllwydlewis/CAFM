import type { Metadata } from 'next';
import { InfoPage } from '../info-page';

export const metadata: Metadata = { title: 'About FM Stead', robots: { index: false } };

export default function Page() {
  return (
    <InfoPage title="About FM Stead">
      <p>This page is being written. It will be published here before FM Stead is offered to customers.</p>
    </InfoPage>
  );
}

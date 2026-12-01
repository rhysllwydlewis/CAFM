import type { Metadata } from 'next';
import { InfoPage } from '../info-page';

export const metadata: Metadata = { title: 'Accessibility', robots: { index: false } };

export default function Page() {
  return (
    <InfoPage title="Accessibility">
      <p>
        We aim to meet WCAG 2.2 AA. The full accessibility statement is being written and will be published here before
        FM Stead is offered to customers.
      </p>
    </InfoPage>
  );
}

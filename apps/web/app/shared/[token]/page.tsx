import type { Metadata } from 'next';
import type { SharedDocument } from '@fmstead/shared';
import { apiGet } from '@/lib/api';
import { longDay } from '@/lib/ppm-format';

// The link is the key to the file, so it should not be indexed or passed on to other sites.
export const metadata: Metadata = {
  title: 'Shared document',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const size = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`
    : `${Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;

function Unavailable({ heading, text }: { heading: string; text: string }) {
  return (
    <main className="page">
      <section className="card card-b stack g3">
        <h1 className="page-title">{heading}</h1>
        <p>{text}</p>
      </section>
    </main>
  );
}

export default async function SharedDocumentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const response = await apiGet('/shared-documents/' + encodeURIComponent(token));
  if (response.status === 410) {
    return (
      <Unavailable
        heading="This link has expired"
        text="It has run out of time or was withdrawn. Ask the person who sent it for a new one."
      />
    );
  }
  if (response.status === 404 || response.status === 400) {
    return <Unavailable heading="This link isn’t valid" text="Check you opened the whole link you were sent." />;
  }
  if (!response.ok) throw new Error('Could not load this document.');
  const document = (await response.json()) as SharedDocument;
  return (
    <main className="page">
      <section className="card card-b stack g3">
        <p className="sm muted">Shared by {document.organisationName}</p>
        <h1 className="page-title">{document.title}</h1>
        <p>
          {document.filename} ({size(document.byteLength)})
        </p>
        <p className="sm muted">This link works until {longDay(document.expiresAt.slice(0, 10))}.</p>
        <div>
          <a className="btn primary" href={`/api/shared-documents/${encodeURIComponent(token)}/file`}>
            Download
          </a>
        </div>
      </section>
    </main>
  );
}

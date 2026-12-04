import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { AttachmentPanel } from '@/components/attachment-panel';
import { contractorDetail, contractorDocumentFiles } from '@/lib/contractors';
import { documentBadge, documentStatusText } from '@/lib/contractors-format';
import { currentUser } from '@/lib/session';
import { AcceptDocument } from '../../../accept-document';
import { DocumentForm } from '../../../document-form';
import { RemoveDocument } from '../../../remove-document';

export const metadata: Metadata = { title: 'Contractor document' };

/** One insurance or accreditation: its dates, and the scan of the certificate. */
export default async function ContractorDocumentPage({
  params,
}: {
  params: Promise<{ id: string; documentId: string }>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read')) notFound();
  const { id, documentId } = await params;
  const contractor = await contractorDetail(id);
  const document = contractor?.documents.find((item) => item.id === documentId);
  if (!contractor || !document) notFound();
  const manage = can(user, 'contractors.manage');
  const files = await contractorDocumentFiles(documentId);
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contractors">Contractors</Link> /{' '}
            <Link href={`/app/contractors/${id}`}>{contractor.name}</Link>
          </p>
          <h1 className="page-title">
            {document.label}{' '}
            <span className={'badge ' + documentBadge(document.status)}>
              {documentStatusText(document.status, document.daysLeft)}
            </span>
          </h1>
        </div>
        {manage && (
          <div className="page-actions">
            <RemoveDocument contractorId={id} documentId={documentId} />
          </div>
        )}
      </div>
      {document.pendingCheck && (
        <div className="callout" role="status">
          <Icon name="warning" />
          <div className="grow stack g2">
            <span>
              {contractor.name} sent this from the portal. It doesn’t count towards what they must hold until you have
              checked the certificate and the dates below and accepted it.
            </span>
            {manage && <AcceptDocument contractorId={id} documentId={documentId} />}
          </div>
        </div>
      )}
      <section className="card">
        <div className="card-h">
          <h2 className="h3">Certificate</h2>
        </div>
        <AttachmentPanel path={`/contractor-documents/${documentId}/attachments`} items={files} canUpload={manage} />
      </section>
      {manage && (
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Details</h2>
          </div>
          <DocumentForm
            contractorId={id}
            currency={contractor.currency}
            existing={document}
            onDone={`/app/contractors/${id}`}
          />
        </section>
      )}
    </div>
  );
}

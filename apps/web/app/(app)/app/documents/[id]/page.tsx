import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, type DocumentLinkType, type DocumentShareItem } from '@fmstead/shared';
import { apiGet } from '@/lib/api';
import { Icon } from '@fmstead/ui';
import { dateBadge, documentDetail, documentFolders, documentTypes } from '@/lib/documents';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import { DocumentForm } from '../document-form';
import { AddVersion, DocumentActions } from './document-actions';
import { DocumentShares } from './document-shares';
import styles from '../documents.module.css';

export const metadata: Metadata = { title: 'Document' };

const LINK_LABELS: Record<DocumentLinkType, string> = {
  asset: 'Asset',
  location: 'Location',
  contract: 'Contract',
  contractor: 'Contractor',
  work_order: 'Work order',
  request: 'Request',
};
const LINK_HREFS: Record<DocumentLinkType, string> = {
  asset: '/app/assets/',
  location: '/app/locations?id=',
  contract: '/app/contracts/',
  contractor: '/app/contractors/',
  work_order: '/app/work-orders/',
  request: '/app/helpdesk/',
};

const PREVIEWABLE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const size = (bytes: number) => `${Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(bytes / 1024)} KB`;

async function documentShares(id: string): Promise<DocumentShareItem[]> {
  const response = await apiGet(`/documents/${encodeURIComponent(id)}/shares`);
  if (!response.ok) throw new Error('Could not load the links for this document.');
  return (await response.json()) as DocumentShareItem[];
}

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'documents') || !can(user, 'documents.read')) notFound();
  const { id } = await params;
  const document = await documentDetail(id);
  if (!document) notFound();
  const manage = can(user, 'documents.manage');
  const [folders, types] = await Promise.all([documentFolders(), manage ? documentTypes() : []]);
  const folder = folders.find((item) => item.id === document.folderId);
  const current = document.versions[0];
  const mine = document.checkedOutById === user.membershipId;
  const share = can(user, 'documents.share');
  const shares = share ? await documentShares(document.id) : [];
  const open = document.status === 'active' && (!document.checkedOutById || mine);

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/documents">Documents</Link>
            {folder && (
              <>
                {' / '}
                <Link href={`/app/documents?folder=${folder.id}`}>{folder.name}</Link>
              </>
            )}
          </p>
          <h1 className="page-title">
            {document.title}
            {document.status === 'archived' && <span className="badge"> Archived</span>}
          </h1>
          <p className="page-sub">
            {document.typeName ?? 'No type'} · {document.versionCount}{' '}
            {document.versionCount === 1 ? 'version' : 'versions'}
          </p>
        </div>
        {manage && <DocumentActions document={document} mine={mine} />}
      </div>

      {document.checkedOutByName && (
        <div className="callout" role="status">
          <Icon name="locked" />
          <span>
            {mine ? 'You have checked this out.' : `Checked out by ${document.checkedOutByName}.`} Nobody else can add a
            version or change the details until it is checked in.
          </span>
        </div>
      )}

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Details</h2>
        </div>
        <dl className={'card-b ' + styles.facts}>
          <dt>Reference</dt>
          <dd>{document.reference ?? '—'}</dd>
          <dt>Issued by</dt>
          <dd>{document.issuer ?? '—'}</dd>
          <dt>Expires</dt>
          <dd>
            {document.expiresOn ? (
              <span className={'badge ' + dateBadge(document.expiry)}>{longDay(document.expiresOn)}</span>
            ) : (
              '—'
            )}
          </dd>
          <dt>Review due</dt>
          <dd>
            {document.reviewOn ? (
              <span className={'badge ' + dateBadge(document.review)}>{longDay(document.reviewOn)}</span>
            ) : (
              '—'
            )}
          </dd>
          <dt>Description</dt>
          <dd>{document.description ?? '—'}</dd>
        </dl>
      </section>

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Versions</h2>
        </div>
        {document.versions.length === 0 ? (
          <p className="card-b muted">No file yet.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Versions" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Versions</caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">File</th>
                  <th scope="col">Added</th>
                  <th scope="col">By</th>
                </tr>
              </thead>
              <tbody>
                {document.versions.map((version) => (
                  <tr key={version.id}>
                    <td>
                      v{version.number}
                      {version.id === current?.id && <span className="badge success"> Current</span>}
                    </td>
                    <td>
                      <a
                        className="link"
                        href={`/api/documents/${document.id}/versions/${version.id}/file`}
                        download={version.filename}
                      >
                        {version.filename}
                      </a>
                      <div className="sm muted">{size(version.byteLength)}</div>
                      {PREVIEWABLE.includes(version.mediaType) ? (
                        <a
                          className="link sm"
                          href={`/api/documents/${document.id}/versions/${version.id}/preview`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Preview ${version.filename} (opens in a new tab)`}
                        >
                          Preview
                        </a>
                      ) : (
                        <span className="sm muted">No preview for this file type</span>
                      )}
                    </td>
                    <td>{longDay(version.createdAt.slice(0, 10))}</td>
                    <td>{version.createdByName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {manage && open && <AddVersion id={document.id} />}
      </section>

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Linked to</h2>
        </div>
        {document.links.length === 0 ? (
          <p className="card-b muted">Not linked to any record.</p>
        ) : (
          <ul className="card-b stack g2" aria-label="Linked records">
            {document.links.map((link) => (
              <li key={link.id}>
                {LINK_LABELS[link.recordType]}:{' '}
                <Link href={LINK_HREFS[link.recordType] + link.recordId}>
                  {link.label ?? 'Record no longer exists'}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {share && (
        <DocumentShares id={document.id} shares={shares} canShare={document.status === 'active' && !!current} />
      )}

      {manage && open && (
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Change details</h2>
          </div>
          <DocumentForm key={document.version} folders={folders} types={types} existing={document} />
        </section>
      )}
    </div>
  );
}

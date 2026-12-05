import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { documentFolders, documentTypes } from '@/lib/documents';
import { currentUser } from '@/lib/session';
import { DocumentForm } from '../document-form';

export const metadata: Metadata = { title: 'Upload a document' };

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'documents') || !can(user, 'documents.manage')) notFound();
  const folder = (await searchParams).folder;
  const [folders, types] = await Promise.all([documentFolders(), documentTypes()]);
  const defaultFolderId = typeof folder === 'string' && folders.some((item) => item.id === folder) ? folder : undefined;
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/documents">Documents</Link>
          </p>
          <h1 className="page-title">Upload a document</h1>
        </div>
      </div>
      <section className="card">
        <DocumentForm folders={folders} types={types} defaultFolderId={defaultFolderId} />
      </section>
    </div>
  );
}

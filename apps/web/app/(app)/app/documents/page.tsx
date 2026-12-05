import type { Metadata } from 'next';
import Link from 'next/link';
import { can, documentDateState, feature } from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { dateBadge, documentFolders, documentList, documentTypes } from '@/lib/documents';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import { FolderForm } from './folder-form';
import styles from './documents.module.css';

export const metadata: Metadata = { title: 'Documents' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;
const uuid = (value?: string) => (value && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined);

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'documents') || !can(user, 'documents.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'documents' }) });
  }
  const input = await searchParams;
  const folderParam = one(input.folder);
  const folderId = folderParam === 'none' ? 'none' : uuid(folderParam);
  const typeId = uuid(one(input.type));
  const q = one(input.q)?.slice(0, 100);
  const due = one(input.due) === '1';
  const archived = one(input.status) === 'archived';

  const [folders, types, everything, items] = await Promise.all([
    documentFolders(),
    documentTypes(),
    documentList(),
    documentList({ folderId, typeId, q, due, archived }),
  ]);
  // The library is for people who can see every site: someone limited to some sites is refused.
  if (everything === null || items === null) {
    return (
      <div className="page stack g4">
        <h1 className="page-title">Documents</h1>
        <p className="muted">The library is for people who can see every site. Ask an administrator if you need it.</p>
      </div>
    );
  }
  const today = new Date().toISOString().slice(0, 10);
  const soon = everything.filter((item) =>
    ['due_soon', 'overdue'].includes(documentDateState(item.expiresOn, today)),
  ).length;
  // The API lists at most 200 documents, so past that the totals are lower bounds.
  const capped = everything.length >= 200;
  const manage = can(user, 'documents.manage');
  const unfiled = everything.filter((item) => !item.folderId).length;
  const folderName = new Map(folders.map((folder) => [folder.id, folder.name]));
  const href = (folder?: string) => (folder ? `/app/documents?folder=${folder}` : '/app/documents');
  const current = folderId ?? '';

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Documents</h1>
          <p className="page-sub">
            {everything.length}
            {capped ? '+' : ''} {everything.length === 1 ? 'document' : 'documents'} · {soon}
            {capped ? '+' : ''} expired or expiring in 30 days
          </p>
        </div>
        {manage && (
          <div className="row g2">
            <Link
              className="btn primary"
              href={folderId && folderId !== 'none' ? `/app/documents/new?folder=${folderId}` : '/app/documents/new'}
            >
              <Icon name="upload" /> Upload
            </Link>
          </div>
        )}
      </div>

      <div className={styles.layout}>
        <section className="card" aria-labelledby="folders-title">
          <div className="card-h">
            <h2 className="h3" id="folders-title">
              Folders
            </h2>
          </div>
          <nav aria-label="Folders">
            <ul className={styles.folders}>
              <li>
                <Link
                  className={styles.folder + (current === '' ? ' ' + styles.folderActive : '')}
                  href={href()}
                  aria-current={current === '' ? 'page' : undefined}
                >
                  <span>All documents</span>
                  <span className="muted">{everything.length}</span>
                </Link>
              </li>
              {folders.map((folder) => (
                <li key={folder.id}>
                  <Link
                    className={styles.folder + (current === folder.id ? ' ' + styles.folderActive : '')}
                    href={href(folder.id)}
                    aria-current={current === folder.id ? 'page' : undefined}
                  >
                    <span>{folder.name}</span>
                    <span className="muted">{folder.documentCount}</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  className={styles.folder + (current === 'none' ? ' ' + styles.folderActive : '')}
                  href={href('none')}
                  aria-current={current === 'none' ? 'page' : undefined}
                >
                  <span>Not in a folder</span>
                  <span className="muted">{unfiled}</span>
                </Link>
              </li>
            </ul>
          </nav>
          {manage && <FolderForm folders={folders.map(({ id, name }) => ({ id, name }))} />}
        </section>

        <section className="card">
          <form className={styles.filters} role="search" aria-label="Find documents">
            {folderParam && <input type="hidden" name="folder" value={folderParam} />}
            <label className="field">
              <span className="label">Search</span>
              <input className={styles.control} name="q" defaultValue={q} maxLength={100} />
            </label>
            <label className="field">
              <span className="label">Type</span>
              <select className={styles.control} name="type" defaultValue={typeId ?? ''}>
                <option value="">All</option>
                {types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Show</span>
              <select className={styles.control} name="status" defaultValue={archived ? 'archived' : ''}>
                <option value="">Current documents</option>
                <option value="archived">Archived</option>
              </select>
            </label>
            <label className="row g2">
              <input type="checkbox" name="due" value="1" defaultChecked={due} />
              <span>Due soon only</span>
            </label>
            <button className="btn" type="submit">
              Filter
            </button>
          </form>
          {items.length === 0 ? (
            <p className="card-b muted">No documents match.</p>
          ) : (
            <div className={styles.tableWrap} role="region" aria-label="Documents" tabIndex={0}>
              <table className="tbl">
                <caption className="sr-only">Documents</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Type</th>
                    <th scope="col">Folder</th>
                    <th scope="col">Version</th>
                    <th scope="col">Expiry or review</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link href={`/app/documents/${item.id}`}>{item.title}</Link>
                        {item.checkedOutByName && (
                          <div className="sm muted">
                            <Icon name="locked" /> Checked out by {item.checkedOutByName}
                          </div>
                        )}
                      </td>
                      <td>{item.typeName ?? '—'}</td>
                      <td>{item.folderId ? (folderName.get(item.folderId) ?? '—') : '—'}</td>
                      <td>{item.versionCount ? `v${item.versionCount}` : 'No file'}</td>
                      <td>
                        <DateCell label="Expires" on={item.expiresOn} state={item.expiry} />
                        <DateCell label="Review" on={item.reviewOn} state={item.review} />
                        {!item.expiresOn && !item.reviewOn && '—'}
                      </td>
                      <td>{longDay(item.updatedAt.slice(0, 10))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function DateCell({ label, on, state }: { label: string; on: string | null; state: Parameters<typeof dateBadge>[0] }) {
  if (!on) return null;
  return (
    <div>
      <span className={'badge ' + dateBadge(state)}>
        {label} {longDay(on)}
        {state === 'overdue' ? ' (passed)' : ''}
      </span>
    </div>
  );
}

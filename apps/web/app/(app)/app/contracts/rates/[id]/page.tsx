import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature, SOR_SOURCE_LABELS } from '@fmstead/shared';
import { sorItems } from '@/lib/sor';
import { currentUser } from '@/lib/session';
import { LibraryForm } from '../../library-form';
import { RateManager } from '../../rate-items';

export const metadata: Metadata = { title: 'Schedule of rates' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

export default async function RateLibraryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.read')) notFound();
  const { id } = await params;
  const input = await searchParams;
  const q = one(input.q)?.slice(0, 120);
  const after = one(input.after);
  const retired = one(input.retired) === '1';
  const page = await sorItems(id, { q, after: after && /^[0-9a-f-]{36}$/i.test(after) ? after : undefined, retired });
  if (!page) notFound();
  const manage = can(user, 'contracts.manage');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> /{' '}
            <Link href="/app/contracts/rates">Schedules of rates</Link>
          </p>
          <h1 className="page-title">
            {page.library.name} {!page.library.active && <span className="badge outline">Retired</span>}
          </h1>
          <p className="page-sub">
            {SOR_SOURCE_LABELS[page.library.source]}
            {page.library.edition ? `, ${page.library.edition}` : ''}. Rates are in {page.library.currency}.
          </p>
        </div>
      </div>

      <form className="row g2" role="search" aria-label="Find rates">
        <label className="field grow">
          <span className="label">Find a rate</span>
          <input className="input" name="q" defaultValue={q} maxLength={120} placeholder="Code or words" />
        </label>
        <label className="row g2">
          <input type="checkbox" name="retired" value="1" defaultChecked={retired} />
          <span>Include retired</span>
        </label>
        <button className="btn" type="submit">
          Search
        </button>
      </form>

      <RateManager libraryId={id} currency={page.library.currency} items={page.items} readOnly={!manage} />
      {page.nextCursor && (
        <p>
          <Link
            className="btn"
            href={`/app/contracts/rates/${id}?${new URLSearchParams({ ...(q ? { q } : {}), ...(retired ? { retired: '1' } : {}), after: page.nextCursor }).toString()}`}
          >
            Next rates
          </Link>
        </p>
      )}
      {manage && (
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Schedule details</h2>
          </div>
          <LibraryForm
            existing={{
              id,
              version: page.library.version,
              name: page.library.name,
              source: page.library.source,
              edition: page.library.edition,
              currency: page.library.currency,
              description: page.library.description,
              active: page.library.active,
              hasRates: page.library.itemCount > 0,
            }}
          />
        </section>
      )}
    </div>
  );
}

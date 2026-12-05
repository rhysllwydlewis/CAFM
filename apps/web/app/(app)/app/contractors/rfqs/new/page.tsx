import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, feature } from '@fmstead/shared';
import { contractorList } from '@/lib/contractors';
import { currentUser } from '@/lib/session';
import { RfqForm } from '../rfq-form';
import styles from '../../../contracts/contracts.module.css';

export const metadata: Metadata = { title: 'Ask for quotes' };

export default async function NewRfqPage() {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'rfq.manage')) notFound();
  const { items } = await contractorList({ status: 'approved' });
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors/rfqs">
              Requests for quote
            </Link>{' '}
            / New
          </p>
          <h1 className="page-title">Ask for quotes</h1>
        </div>
      </div>
      <RfqForm companies={items.map((item) => ({ id: item.id, name: item.name }))} />
    </div>
  );
}

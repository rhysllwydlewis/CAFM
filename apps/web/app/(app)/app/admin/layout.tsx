import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { can } from '@fmstead/shared';
import { currentUser } from '@/lib/session';
import { exportable, importable } from './import/kinds';
import { AdminMenu } from './admin-menu';
import styles from './admin.module.css';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (
    !can(user, 'roles.read') &&
    !can(user, 'people.manage') &&
    !can(user, 'people.read') &&
    !can(user, 'audit.read') &&
    !can(user, 'retention.manage') &&
    importable(user).length === 0 &&
    exportable(user).length === 0
  )
    redirect('/app');
  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Administration</h1>
          <div className="page-sub">{user.tenant.name}</div>
        </div>
      </div>
      <div className={styles.shell}>
        <AdminMenu
          canManageSettings={can(user, 'settings.manage')}
          canManagePeople={can(user, 'people.manage')}
          canReadRoles={can(user, 'roles.read')}
          canReadPeople={can(user, 'people.read')}
          canReadAudit={can(user, 'audit.read')}
          canManageRetention={can(user, 'retention.manage')}
          canImport={importable(user).length + exportable(user).length > 0}
        />
        <div className="stack g4">{children}</div>
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from './admin.module.css';

export function AdminMenu({
  canManageSettings,
  canManagePeople,
  canReadRoles,
  canReadPeople,
  canReadAudit,
  canImport,
  canManageRetention,
}: {
  canManageSettings: boolean;
  canManagePeople: boolean;
  canReadRoles: boolean;
  canReadPeople: boolean;
  canReadAudit: boolean;
  canImport: boolean;
  canManageRetention: boolean;
}) {
  const path = usePathname();
  const items = [
    canManageSettings && { href: '/app/admin', label: 'Overview' },
    canManagePeople && { href: '/app/admin/users', label: 'Users and licences' },
    canReadRoles && { href: '/app/admin/roles', label: 'Roles and permissions' },
    canReadPeople && { href: '/app/admin/teams', label: 'Teams' },
    canManageSettings && { href: '/app/admin/modules', label: 'Modules and navigation' },
    canManageSettings && { href: '/app/admin/terminology', label: 'Terminology' },
    canManageSettings && { href: '/app/admin/branding', label: 'Branding' },
    canManageSettings && { href: '/app/admin/fields', label: 'Custom fields' },
    canManageSettings && { href: '/app/admin/workflows', label: 'Workflows' },
    canManageSettings && { href: '/app/admin/automation', label: 'Automation rules' },
    canManageSettings && { href: '/app/admin/service-levels', label: 'Service levels' },
    canManageSettings && { href: '/app/admin/calendars', label: 'Business calendars' },
    canManageSettings && { href: '/app/admin/security', label: 'Security and sign-in' },
    canManageRetention && { href: '/app/admin/retention', label: 'Data and retention' },
    canImport && { href: '/app/admin/import', label: 'Import and export' },
    canManageSettings && { href: '/app/admin/config-history', label: 'Configuration history' },
    canReadAudit && { href: '/app/admin/audit', label: 'Audit log' },
  ].filter((item): item is { href: string; label: string } => !!item);
  return (
    <nav className="card" aria-label="Administration" style={{ alignSelf: 'start' }}>
      <div className={'card-b ' + styles.menu}>
        {items.map((item) => (
          <Link key={item.href} href={item.href} aria-current={path === item.href ? 'page' : undefined}>
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

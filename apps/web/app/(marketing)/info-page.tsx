import type { ReactNode } from 'react';
import Link from 'next/link';
import { Wordmark } from '@fmstead/ui';
import { SiteFooter } from './site-footer';
import styles from './home.module.css';

/**
 * A public information page (About, Contact, Privacy and so on). The words are written and approved outside
 * engineering, so until then each page says plainly that it is coming. The footer links here from every page.
 */
export function InfoPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className={`${styles.home} ${styles.info}`}>
        <header className={styles.infoBar}>
          <Link className={styles.mark} href="/" aria-label="FM Stead, home">
            <Wordmark height={22} tone="current" />
          </Link>
          <Link className={styles.link} href="/login">
            Sign in
          </Link>
        </header>
        <main id="top" className={styles.infoMain}>
          <h1>{title}</h1>
          {children}
        </main>
      </div>
      <SiteFooter />
    </>
  );
}

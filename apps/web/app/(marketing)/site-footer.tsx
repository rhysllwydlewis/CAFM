import Link from 'next/link';
import { Wordmark } from '@fmstead/ui';
import styles from './home.module.css';

/** The public pages the footer links to. Some are placeholders until their words are written. */
export const FOOTER_GROUPS = [
  {
    name: 'Product',
    links: [
      { label: 'Screens', href: '/#screens' },
      { label: 'Who it is for', href: '/#who' },
      { label: 'What sets it apart', href: '/#apart' },
      { label: 'Building Moisture Visualiser', href: '/tools/building-moisture-visualiser' },
      { label: 'Sign in', href: '/login' },
    ],
  },
  {
    name: 'Company',
    links: [
      { label: 'About', href: '/about' },
      { label: 'Contact', href: '/contact' },
      { label: 'Security', href: '/security' },
    ],
  },
  {
    name: 'Legal',
    links: [
      { label: 'Privacy notice', href: '/privacy' },
      { label: 'Cookies', href: '/cookies' },
      { label: 'Terms of service', href: '/terms' },
      { label: 'Accessibility', href: '/accessibility' },
    ],
  },
] as const;

/** The site footer: the standard company and legal links, on the homepage and the public information pages. */
export function SiteFooter() {
  return (
    <footer className={`${styles.home} ${styles.siteFooter}`}>
      <div className={styles.footerGrid}>
        <div className={styles.footerBrand}>
          <Link href="/" aria-label="FM Stead, home">
            <Wordmark height={22} tone="current" />
          </Link>
          <p>Facilities management software for UK estates teams and FM service providers.</p>
        </div>
        {FOOTER_GROUPS.map((group) => (
          <nav key={group.name} aria-label={group.name} className={styles.footerGroup}>
            <h2>{group.name}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href}>{link.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className={styles.footerBase}>
        <span>© {new Date().getFullYear()} FM Stead</span>
        <a href="#top">Back to the top</a>
      </div>
    </footer>
  );
}

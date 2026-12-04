import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@fmstead/ui';
import { configuredAppUrl } from '@/lib/public-url';
import { SiteFooter } from '../../site-footer';
import { MoistureTool } from './tool/tool';
import styles from './tool.module.css';

const PATH = '/tools/building-moisture-visualiser';
const TITLE = 'Building Moisture Visualiser: dew point, condensation and psychrometric chart';
const DESCRIPTION =
  'A free interactive tool for building surveyors and facilities teams. Enter temperature and humidity readings and see dew point, surface humidity and condensation conditions explained visually. Runs in your browser.';

// The public address is set on the running service, including on Railway after build.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const base = configuredAppUrl();
  return {
    title: { absolute: TITLE },
    description: DESCRIPTION,
    ...(base ? { metadataBase: new URL(base), alternates: { canonical: PATH } } : {}),
    openGraph: {
      title: TITLE,
      description: DESCRIPTION,
      type: 'website',
      locale: 'en_GB',
      siteName: 'FM Stead',
      images: [
        {
          url: '/moisture/og.jpg',
          width: 1200,
          height: 630,
          alt: 'The inside corner of a bedroom with a window and a radiator',
        },
      ],
    },
    twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/moisture/og.jpg'] },
  };
}

const FAQ: Array<[string, string]> = [
  [
    'What is the dew point, and why does it matter in a damp investigation?',
    'The dew point is the temperature at which air becomes saturated if it is cooled without gaining or losing water. A surface at or below the dew point of the room air can get condensation on it, so comparing surface temperatures with the dew point is the first check. It describes the moment of the readings, not how often it happens.',
  ],
  [
    'Does a higher relative humidity mean more water in the air?',
    'Not always. Relative humidity compares the water in the air with the most it could hold at its own temperature, and warm air holds much more than cold. Cold outside air at 90 % usually holds less water than warm room air at 65 %. Heating cold air without adding water lowers its relative humidity.',
  ],
  [
    'Is 80 % surface relative humidity the point where mould grows?',
    'No. About 80 % sustained is a common screening level for mould risk, and the level BS EN ISO 13788 uses for the critical surface temperature factor. It does not show mould is growing, which also depends on how long conditions last, the temperature and the surface. You can change the level in the tool.',
  ],
  [
    'Why can one room have both a dry wall and a damp corner?',
    'The room air has one dew point, but each surface has its own temperature. A cold corner or window reveal can be well below the dew point while the main wall is comfortably above it. A cold spot is not proof of a thermal bridge on its own.',
  ],
  [
    'Is my data sent anywhere?',
    'No. The calculations run in your browser. What you enter is kept in this browser’s local storage and is never uploaded. You can export an investigation to a file, import it again, and clear everything with one button.',
  ],
];

export default function BuildingMoistureVisualiserPage() {
  const base = configuredAppUrl();
  const structured = JSON.stringify([
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'Building Moisture Visualiser',
      description: DESCRIPTION,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
      ...(base ? { url: `${base}${PATH}` } : {}),
      publisher: { '@type': 'Organization', name: 'FM Stead' },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ.map(([question, answer]) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    },
  ]).replace(/</g, '\\u003c');

  return (
    <>
      <div className={styles.page}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structured }} />
        <a className={styles.skip} href="#tool">
          Skip to the tool
        </a>
        <header className={styles.bar}>
          <Link href="/" aria-label="FM Stead, home">
            <Wordmark height={22} tone="current" />
          </Link>
          <Link href="/login">Sign in</Link>
        </header>
        <main id="top">
          <div className={styles.hero}>
            <h1>Building Moisture Visualiser</h1>
            <p>
              Enter your readings and see the dew point, which surfaces are at risk and what a change would do. Free,
              and nothing leaves your browser.
            </p>
          </div>
          <div className={styles.toolWrap}>
            <MoistureTool />
          </div>

          <section className={styles.content} aria-labelledby="how-title">
            <h2 id="how-title">How the calculations work</h2>
            <p>
              The numbers come from published equations, worked out in your browser. The same readings always give the
              same answers.
            </p>
            <ul className={styles.referenceList}>
              <li>
                Air properties follow the ASHRAE Handbook, Fundamentals, chapter 1 (Hyland and Wexler), and were checked
                against PsychroLib. Relative humidity is against liquid water, as hygrometers read it.
              </li>
              <li>
                Surface humidity is the room air’s vapour pressure over the saturation pressure at the surface
                temperature. This is the screening method in BS EN ISO 13788, which also defines the temperature factor
                (fRsi).
              </li>
              <li>
                Moisture excess is the difference in water vapour between inside and outside air. BS EN ISO 13788 and BS
                5250 use monthly means; one reading is a snapshot.
              </li>
              <li>Pressure is 1,013.25 hPa unless you enter one.</li>
            </ul>
            <p>Check the current edition of each standard before relying on it in a report.</p>

            <h2>What it does not do</h2>
            <p>
              It does not model heat flow, air movement or moisture moving through materials, and it does not predict
              how much condensation forms. The moving particles and droplets are illustrations. A cold surface does not
              prove a thermal bridge, and no result here is a diagnosis.
            </p>

            <h2>Questions</h2>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}

            <h2>From the makers of FM Stead</h2>
            <p>
              FM Stead is facilities management software for UK estates teams. <Link href="/">Find out more</Link>. This
              tool is free with or without an account.
            </p>
          </section>
        </main>
        <SiteFooter />
      </div>
    </>
  );
}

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
          alt: 'A brick wall at night, with a window glowing amber and a faint haze of condensation at its cold corners',
        },
      ],
    },
    twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/moisture/og.jpg'] },
  };
}

const FAQ: Array<[string, string]> = [
  [
    'What is the dew point, and why does it matter in a damp investigation?',
    'The dew point is the temperature at which air, cooled without gaining or losing water, becomes saturated. A surface at or below the dew point of the room air can have condensation form on it. Comparing measured surface temperatures with the dew point of the room air is the first check in a surface condensation investigation. It describes the moment of the readings, not how often it happens.',
  ],
  [
    'Does a higher relative humidity mean more water in the air?',
    'Not necessarily. Relative humidity compares the water in the air with the most the air could hold at its own temperature. Warm air can hold much more than cold air. Cold outside air at 90 % relative humidity usually holds less water, per cubic metre, than warm room air at 65 %. That is why bringing in cold, damp-feeling air can still dry a room, and why heating cold air without adding water lowers its relative humidity.',
  ],
  [
    'Is 80 % surface relative humidity the point where mould grows?',
    'No. Around 80 % sustained surface relative humidity is a common screening level for mould risk, and it is the level BS EN ISO 13788 uses to set the critical surface temperature factor. It is not a universal biological threshold and it does not show that mould is growing. Growth depends on how long conditions last, the temperature, the surface and what is on it. The visualiser lets you change the screening level.',
  ],
  [
    'Why can one room have both a dry wall and a damp corner?',
    'The air in a room is one body of air with one dew point, but each surface has its own temperature. A cold corner or window reveal can be well below the dew point while the main wall is comfortably above it. The surface temperature factor compares a surface with the room and the outside, to show how well that point keeps its inside face warm. A cold spot is not proof of a thermal bridge on its own.',
  ],
  [
    'Is my data sent anywhere?',
    'No. The calculations run in your browser. What you enter is kept in this browser’s local storage so you can come back to it, and it is never uploaded. You can export an investigation to a file and import it again, and clear everything with one button.',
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
              Enter the readings from your instruments and see what they mean: the dew point, what each surface is
              doing, how relative humidity differs from the water in the air, and what a change would do. Built for a
              surveyor to turn a tablet towards a client. Free, with no sign-up, and everything stays in your browser.
            </p>
          </div>
          <div className={styles.toolWrap}>
            <MoistureTool />
          </div>

          <section className={styles.content} aria-labelledby="how-title">
            <h2 id="how-title">How the calculations work</h2>
            <p>
              Every number comes from published equations, calculated in your browser. No generative model does any
              arithmetic, so the same readings always give the same answers.
            </p>
            <ul className={styles.referenceList}>
              <li>
                Saturation vapour pressure, humidity ratio, wet-bulb temperature, enthalpy and specific volume follow
                the ASHRAE Handbook, Fundamentals, chapter 1 (Psychrometrics), which uses the Hyland and Wexler
                equations. They use the same equations as the open-source PsychroLib, and the results were checked
                against it. The tool treats moist air as an ideal gas mixture, leaves out the small enhancement factor,
                and always gives relative humidity against liquid water, as hygrometers read it.
              </li>
              <li>
                Surface relative humidity is the room air’s vapour pressure divided by the saturation pressure at the
                surface temperature. This is the screening approach of BS EN ISO 13788, which also defines the
                temperature factor at the internal surface (fRsi).
              </li>
              <li>
                Internal moisture excess is the difference in water vapour content between inside and outside air. BS EN
                ISO 13788 uses monthly mean values of it to set humidity classes, and BS 5250 (management of moisture in
                buildings) builds on that; a single reading is only a snapshot.
              </li>
              <li>
                Atmospheric pressure is taken as standard (1,013.25 hPa) unless you enter one, and the page says which
                it used.
              </li>
            </ul>
            <p>Check the current edition and scope of each standard before relying on it in a report.</p>

            <h2>What this tool does not do</h2>
            <p>
              It does not model heat flow, air movement or moisture movement through materials, and it does not predict
              a condensation rate. The animated particles, droplets and arrows illustrate the physics and are labelled
              as illustrative; the colours, numbers and which surfaces are below the dew point are calculated from your
              readings. A surface at a low temperature does not by itself prove a thermal bridge, and no result here is
              a diagnosis.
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
              FM Stead is facilities management software for UK estates teams, covering helpdesk, work orders, planned
              maintenance, assets and compliance in one place. <Link href="/">Find out more</Link>. This tool is free to
              use whether or not you have an account.
            </p>
          </section>
        </main>
        <SiteFooter />
      </div>
    </>
  );
}

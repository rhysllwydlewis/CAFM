'use client';

import { STATUS_LABELS, type Assessment, type Explanation } from '@fmstead/moisture';
import styles from '../tool.module.css';

export function ExplanationList({ items }: { items: Explanation[] }) {
  if (items.length === 0) {
    return (
      <p className={styles.fieldHint}>
        Explanations appear here, written from your readings, as soon as there is something to explain.
      </p>
    );
  }
  return (
    <div className={styles.explain}>
      {items.map((e) => (
        <details key={e.id} className={styles.explainItem}>
          <summary>
            <span>{e.title}</span>
            <strong>{e.value}</strong>
          </summary>
          <dl>
            <dt>Technical</dt>
            <dd>{e.technical}</dd>
            <dt>In practice</dt>
            <dd>{e.practical}</dd>
            <dt>For the client</dt>
            <dd className={styles.clientLine}>{e.client}</dd>
          </dl>
        </details>
      ))}
    </div>
  );
}

export function EvidenceList({ items, hasMeter }: { items: Assessment[]; hasMeter: boolean }) {
  return (
    <section className={styles.lab} aria-labelledby="ev-title">
      <div className={styles.labHead}>
        <h2 id="ev-title">What the evidence shows</h2>
        <p>
          Each possible explanation is reported as what the readings demonstrate, what supports it, what weighs against
          it and what cannot be concluded. There are no probabilities: several explanations can be true together, and a
          snapshot of readings cannot settle most of them. Moisture meter readings and what was observed are assessed
          where they have been entered in the Meter readings tab.
        </p>
      </div>
      {!hasMeter && (
        <p className={styles.fieldHint}>
          No moisture meter readings have been entered, so ground moisture, penetrating damp, leaks, salts and drying
          are not assessed. Add readings in the Meter readings tab.
        </p>
      )}
      <div className={styles.evidence}>
        {items.map((a) => (
          <article key={a.id} className={`${styles.evidenceItem} ${styles[`status_${a.status}`]}`}>
            <header>
              <h3>{a.title}</h3>
              <span className={styles.statusTag}>{STATUS_LABELS[a.status]}</span>
            </header>
            <p>{a.summary}</p>
            {a.supports.filter(Boolean).length > 0 && (
              <>
                <h4>Supports</h4>
                <ul>
                  {a.supports.filter(Boolean).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </>
            )}
            {a.against.filter(Boolean).length > 0 && (
              <>
                <h4>Weighs against, or limits it</h4>
                <ul>
                  {a.against.filter(Boolean).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </>
            )}
            <h4>Cannot be concluded</h4>
            <ul>
              {a.cannotConclude.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {a.next.length > 0 && (
              <>
                <h4>What would help</h4>
                <ul>
                  {a.next.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

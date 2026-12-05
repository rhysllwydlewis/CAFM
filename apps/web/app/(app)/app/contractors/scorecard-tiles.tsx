import { SCORECARD_MEASURES, type ContractorScorecard } from '@fmstead/shared';
import {
  figureText,
  figureTone,
  MEASURE_LABELS,
  sampleText,
  targetText,
  TONE_TEXT,
} from '@/lib/contractor-scorecard-format';
import { longDay } from '@/lib/ppm-format';
import styles from '../contracts/contracts.module.css';

const toneClass = { good: styles.onTarget, near: styles.dueSoon, low: styles.past, none: undefined } as const;

/** The five scorecard figures with their targets, after the scorecard card of `contractors-02-profile`. */
export function ScorecardTiles({ card, title }: { card: ContractorScorecard; title: string }) {
  return (
    <section className="card" aria-label={title}>
      <div className="card-h">
        <h2 className="h3">{title}</h2>
        <span className="sm muted">
          {longDay(card.from)} to {longDay(card.to)} · {card.jobs} {card.jobs === 1 ? 'job' : 'jobs'}
        </span>
      </div>
      <div className={'card-b ' + styles.scoreGrid}>
        <div className="stack g2">
          <span className="sm muted">Overall score</span>
          <strong className="page-title">{card.score === null ? '—' : Math.round(card.score)}</strong>
          <span className="sm muted">{card.score === null ? 'Nothing to measure yet' : 'out of 100'}</span>
        </div>
        {SCORECARD_MEASURES.map((measure) => {
          const figure = card[measure];
          const tone = figureTone(figure);
          return (
            <div className="stack g2" key={measure}>
              <span className="sm muted">{MEASURE_LABELS[measure]}</span>
              <strong className={'page-title ' + (toneClass[tone] ?? '')}>{figureText(measure, figure)}</strong>
              <span className="sm muted">
                {figure.value === null ? TONE_TEXT.none : `${TONE_TEXT[tone]} · ${targetText(measure, figure)}`}
              </span>
              {figure.value !== null && <span className="sm muted">{sampleText(measure, figure)}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

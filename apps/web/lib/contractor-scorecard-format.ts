import type { ScorecardFigure, ScorecardMeasure } from '@fmstead/shared';

export type FigureTone = 'good' | 'near' | 'low' | 'none';

export const MEASURE_LABELS: Record<ScorecardMeasure, string> = {
  attendance: 'Attendance',
  firstTimeFix: 'First-time fix',
  quoteAccuracy: 'Quote accuracy',
  csat: 'Requester rating',
  compliance: 'Compliance',
};

/** How a figure stands against its target: met, within a tenth of it, or short. No value means nothing to judge. */
export function figureTone(figure: ScorecardFigure): FigureTone {
  if (figure.value === null || figure.target === null) return 'none';
  if (figure.value >= figure.target) return 'good';
  return figure.value >= figure.target * 0.9 ? 'near' : 'low';
}

export const TONE_TEXT: Record<FigureTone, string> = {
  good: 'On target',
  near: 'Close to target',
  low: 'Below target',
  none: 'Nothing to measure yet',
};

/** "86%" for a percentage and "3.9 out of 5" for the rating; a dash when there is no value. */
export function figureText(measure: ScorecardMeasure, figure: ScorecardFigure): string {
  if (figure.value === null) return '—';
  return measure === 'csat' ? `${figure.value.toFixed(1)}/5` : `${figure.value}%`;
}

export function targetText(measure: ScorecardMeasure, figure: ScorecardFigure): string {
  if (figure.target === null) return '';
  return `target ${measure === 'csat' ? `${figure.target} out of 5` : `${figure.target}%`}`;
}

export function sampleText(measure: ScorecardMeasure, figure: ScorecardFigure): string {
  const noun =
    measure === 'csat'
      ? ['rating', 'ratings']
      : measure === 'compliance'
        ? ['document required', 'documents required']
        : ['job', 'jobs'];
  return `${figure.sample} ${figure.sample === 1 ? noun[0] : noun[1]}`;
}

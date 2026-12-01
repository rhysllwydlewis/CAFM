import Link from 'next/link';
import {
  addMonths,
  DEDUCTION_STATUS_LABELS,
  localDate,
  UK_TIME_ZONE,
  type ContractDetail,
  type DeductionView,
  type ScorecardView,
} from '@fmstead/shared';
import { contractMoney } from '@/lib/contracts-format';
import { longDay, monthName } from '@/lib/ppm-format';
import { DeductionActions, FinaliseButton, ManualValue } from './scorecard-actions';
import { Sparkline } from './sparkline';
import styles from './contracts.module.css';

const figure = (value: number | null, unit: string) =>
  value === null ? '—' : unit === 'percent' ? `${value}%` : String(value);

/** The scorecard month people see first: the last month that has ended, which is the one to finalise. */
export const defaultPeriod = () => addMonths(localDate(new Date(), UK_TIME_ZONE).slice(0, 7) + '-01', -1).slice(0, 7);

/** A contract's monthly KPI scorecard, its credits, and the performance mechanism, after `contracts-01-performance`. */
export function Scorecard({
  contract,
  card,
  period,
  deductions,
  manage,
}: {
  contract: ContractDetail;
  card: ScorecardView;
  period: string;
  deductions: DeductionView[];
  manage: boolean;
}) {
  const thisMonth = localDate(new Date(), UK_TIME_ZONE).slice(0, 7);
  const href = (month: string) => `/app/contracts/${contract.id}?period=${month}`;
  const previous = addMonths(`${period}-01`, -1).slice(0, 7);
  const next = addMonths(`${period}-01`, 1).slice(0, 7);
  const feeShare =
    card.credits.monthlyFeeMinor && card.credits.totalMinor
      ? Math.round((card.credits.totalMinor / card.credits.monthlyFeeMinor) * 1000) / 10
      : 0;
  // A terminated contract's credits can still be settled, but its KPIs and mechanism are fixed.
  const canEdit = manage && contract.status !== 'terminated';
  // Typing in a figure records what was measured, so it stays open on a terminated contract until the month is final.
  const editable = manage && card.status === 'open';

  return (
    <>
      <section className="card" aria-labelledby="scorecard-title">
        <div className="card-h">
          <h2 className="h3" id="scorecard-title">
            Monthly KPI scorecard ({monthName(period)})
          </h2>
          <span className="acts">
            <nav aria-label="Scorecard month" className="row g2">
              <Link className="btn sm" href={href(previous)}>
                Earlier
              </Link>
              {period !== thisMonth && (
                <Link className="btn sm" href={href(next)}>
                  Later
                </Link>
              )}
              {canEdit && (
                <Link className="btn sm" href={`/app/contracts/${contract.id}/kpis`}>
                  Edit KPIs
                </Link>
              )}
            </nav>
          </span>
        </div>
        <div className="card-b row wrap g4">
          <span>
            <strong className="page-title">
              {card.met} of {card.measured}
            </strong>{' '}
            <span className="muted">KPIs met</span>
          </span>
          <span>
            <strong className="page-title">{contractMoney(card.credits.totalMinor, contract.currency)}</strong>{' '}
            <span className="muted">
              {card.status === 'final' ? 'service credits' : 'service credits so far'}
              {feeShare ? ` · ${feeShare}% of the monthly fee` : ''}
            </span>
          </span>
          <span className={'badge ' + (card.status === 'final' ? 'success' : 'outline')}>
            {card.status === 'final'
              ? `Finalised ${longDay(card.finalisedAt!.slice(0, 10))}`
              : 'Open: worked out from the jobs as they stand'}
          </span>
        </div>
        {card.results.length === 0 ? (
          <p className="card-b muted">
            No KPIs yet.{' '}
            {canEdit && (
              <Link className={styles.inlineLink} href={`/app/contracts/${contract.id}/kpis`}>
                Add the measures this contract is held to.
              </Link>
            )}
          </p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="KPI scorecard" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">KPI scorecard for {monthName(period)}</caption>
              <thead>
                <tr>
                  <th scope="col">KPI</th>
                  <th scope="col">Target</th>
                  <th scope="col">Actual</th>
                  <th scope="col">Trend (6 months)</th>
                  <th scope="col">Result</th>
                  <th scope="col">Credit</th>
                </tr>
              </thead>
              <tbody>
                {card.results.map((result) => {
                  const credit = card.credits.items.find((item) => item.kpiId === result.kpiId);
                  return (
                    <tr key={result.kpiId}>
                      <td>
                        {result.name}
                        {result.failures.length > 0 && (
                          <details>
                            <summary className="sm">
                              Why: {result.failures.length} {result.failures.length === 1 ? 'job' : 'jobs'} missed
                            </summary>
                            <ul className="sm stack g2">
                              {result.failures.map((failure) => (
                                <li key={failure.id}>
                                  <Link href={`/app/work-orders/${failure.id}`}>{failure.number}</Link> {failure.title}.{' '}
                                  {failure.reason}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {result.excluded > 0 && (
                          <div className="sm muted">
                            {result.excluded} {result.excluded === 1 ? 'job' : 'jobs'} left out as excluded.
                          </div>
                        )}
                        {result.denominator !== null && result.measure !== 'csat' && (
                          <div className="sm muted">
                            {result.numerator} of {result.denominator} measured
                          </div>
                        )}
                        {result.measure === 'csat' && result.denominator !== null && (
                          <div className="sm muted">
                            {result.denominator} {result.denominator === 1 ? 'rating' : 'ratings'}
                          </div>
                        )}
                      </td>
                      <td>
                        {result.comparison === 'at_most' ? 'Up to ' : ''}
                        {figure(result.target, result.unit)}
                      </td>
                      <td>
                        {result.measure === 'manual' ? (
                          <ManualValue
                            key={`${period}-${result.kpiId}`}
                            contractId={contract.id}
                            period={period}
                            kpiId={result.kpiId}
                            name={result.name}
                            value={result.actual}
                            unit={result.unit}
                            disabled={!editable}
                          />
                        ) : (
                          figure(result.actual, result.unit)
                        )}
                      </td>
                      <td>
                        <Sparkline
                          values={result.trend}
                          met={result.met}
                          label={`${result.name}, last six months: ${result.trend.map((value) => value ?? 'none').join(', ')}`}
                        />
                      </td>
                      <td>
                        {result.met === null ? (
                          <span className="badge outline">No data</span>
                        ) : result.met ? (
                          <span className="badge success">Met</span>
                        ) : (
                          <span className="badge danger">Failed</span>
                        )}
                      </td>
                      <td>
                        {credit ? (
                          <>
                            {contractMoney(credit.amountMinor, contract.currency)}
                            {credit.capped && <div className="sm muted">cut to the monthly cap</div>}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {card.status === 'open' && card.pendingVisits > 0 && manage && (
          <p className="card-b sm muted">
            {card.pendingVisits} planned {card.pendingVisits === 1 ? 'visit is' : 'visits are'} still inside the grace
            period, so this month can be finalised once {card.pendingVisits === 1 ? 'it is' : 'they are'} done or the
            grace period has run out.
          </p>
        )}
        {card.canFinalise && manage && card.results.length > 0 && (
          <div className="card-b stack g2">
            <p className="sm muted">
              Finalising keeps these results and the jobs behind them, and proposes a credit for each KPI that missed
              its target, up to the monthly cap. Type in any manual figures first.
            </p>
            <FinaliseButton contractId={contract.id} period={period} />
          </div>
        )}
      </section>

      {deductions.length > 0 && (
        <section className="card" aria-labelledby="credits-title">
          <div className="card-h">
            <h2 className="h3" id="credits-title">
              Service credits
            </h2>
          </div>
          <div className={styles.tableWrap} role="region" aria-label="Service credits" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Service credits</caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">KPI</th>
                  <th scope="col">Credit</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {deductions.map((deduction) => (
                  <tr key={deduction.id}>
                    <td>{monthName(deduction.period)}</td>
                    <td>
                      {deduction.kpiName}
                      <div className="sm muted">{deduction.reason}</div>
                      {deduction.disputeNote && <div className="sm">Disputed: {deduction.disputeNote}</div>}
                      {deduction.resolutionNote && <div className="sm">Settled: {deduction.resolutionNote}</div>}
                    </td>
                    <td>
                      {contractMoney(deduction.finalAmountMinor ?? deduction.amountMinor, contract.currency)}
                      {deduction.finalAmountMinor !== null && deduction.finalAmountMinor !== deduction.amountMinor && (
                        <div className="sm muted">was {contractMoney(deduction.amountMinor, contract.currency)}</div>
                      )}
                    </td>
                    <td>
                      <span
                        className={
                          'badge ' +
                          (deduction.status === 'disputed'
                            ? 'warning'
                            : deduction.status === 'proposed'
                              ? 'outline'
                              : 'success')
                        }
                      >
                        {DEDUCTION_STATUS_LABELS[deduction.status]}
                      </span>
                      {deduction.status === 'proposed' && (
                        <div className="sm muted">
                          {deduction.canDispute
                            ? `Can be disputed until ${longDay(deduction.disputeUntil)}`
                            : 'Time to dispute has ended'}
                        </div>
                      )}
                    </td>
                    <td>
                      <DeductionActions
                        contractId={contract.id}
                        deduction={deduction}
                        currency={contract.currency}
                        canManage={manage}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="mechanism-title">
        <div className="card-h">
          <h2 className="h3" id="mechanism-title">
            Performance mechanism
          </h2>
          {canEdit && (
            <span className="acts">
              <Link className="btn sm" href={`/app/contracts/${contract.id}/mechanism`}>
                Edit mechanism
              </Link>
              <Link className="btn sm" href={`/app/contracts/${contract.id}/exclusions`}>
                Exclusions
              </Link>
            </span>
          )}
        </div>
        <dl className={'card-b ' + styles.facts}>
          <dt>Model</dt>
          <dd>{contract.creditBps ? 'Service credits per failed KPI' : 'No credits'}</dd>
          {contract.creditBps ? (
            <>
              <dt>Credit per failure</dt>
              <dd>{contract.creditBps / 100}% of the monthly fee</dd>
            </>
          ) : null}
          <dt>Cap</dt>
          <dd>{contract.capBps / 100}% of the monthly fee</dd>
          <dt>Exclusions</dt>
          <dd>{contract.exclusionsNote ?? 'None recorded'}</dd>
          <dt>Dispute window</dt>
          <dd>{contract.disputeDays} working days</dd>
        </dl>
      </section>
    </>
  );
}

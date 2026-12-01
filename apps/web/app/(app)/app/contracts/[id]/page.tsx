import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  can,
  CONTRACT_KIND_LABELS,
  CONTRACT_STATE_LABELS,
  feature,
  localDate,
  minutesText,
  UK_TIME_ZONE,
  daysBetween,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { AttachmentPanel } from '@/components/attachment-panel';
import { contractDetail, contractFiles } from '@/lib/contracts';
import { contractDeductions, contractScorecard } from '@/lib/contract-performance';
import { priorityNames } from '@/lib/terms';
import { contractMoney, contractMoneyShort, daysText, stateBadge } from '@/lib/contracts-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import { DatesPanel } from '../dates-panel';
import { defaultPeriod, Scorecard } from '../scorecard';
import styles from '../contracts.module.css';

export const metadata: Metadata = { title: 'Contract' };

/** A contract: its term and value, the service levels it promises, the places it covers and the dates to watch. */
export default async function ContractPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.read')) notFound();
  const { id } = await params;
  const contract = await contractDetail(id);
  if (!contract) notFound();
  const [files, names] = await Promise.all([contractFiles(id), priorityNames()]);
  const manage = can(user, 'contracts.manage') && contract.status !== 'terminated';
  const requested = (await searchParams).period;
  const asked = Array.isArray(requested) ? requested[0] : requested;
  const period = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : defaultPeriod();
  const [card, deductions] = await Promise.all([
    contractScorecard(id, period),
    contractDeductions(id).then((rows) => rows ?? []),
  ]);
  const today = localDate(new Date(), UK_TIME_ZONE);
  const running = contract.state === 'active' || contract.state === 'ending';
  const noticeDate = contract.criticalDates.find((date) => date.kind === 'notice');
  const daysLeft = contract.endsOn && running ? Math.max(0, daysBetween(today, contract.endsOn)) : null;
  // Months for a long way off, days when it is close.
  const timeLeft =
    daysLeft === null
      ? '—'
      : daysLeft < 60
        ? `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`
        : `${Math.round(daysLeft / 30.4)} months`;

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div className="stack g2">
          <p className="sm muted">
            <Link href="/app/contracts">Contracts &amp; SLAs</Link> / {contract.number}
          </p>
          <p className="sm muted">
            {contract.number} · {CONTRACT_KIND_LABELS[contract.kind]} · {contract.counterparty} ·{' '}
            {longDay(contract.startsOn)}
            {contract.endsOn ? ` to ${longDay(contract.endsOn)}` : ' onwards'}
          </p>
          <h1 className="page-title">
            {contract.name}{' '}
            <span className={'badge ' + stateBadge(contract.state)}>{CONTRACT_STATE_LABELS[contract.state]}</span>
          </h1>
        </div>
        {manage && (
          <Link className="btn primary" href={`/app/contracts/${contract.id}/edit`}>
            Edit contract
          </Link>
        )}
      </div>

      {contract.state === 'expired' && (
        <p className="callout warning">
          The term of this contract has ended, so its service levels no longer apply to new jobs.
          {contract.autoRenews
            ? ' It is set to renew by itself: if it has renewed, change the end date to carry on.'
            : ''}
        </p>
      )}

      <div className={styles.metrics}>
        <section className="card card-b stack g2">
          <div className="row g2 muted">
            <Icon name="finance" /> Contract value
          </div>
          <strong className="page-title">{contractMoneyShort(contract.annualValueMinor, contract.currency)}</strong>
          <span className="sm muted">
            per year · {contract.locations.length} {contract.locations.length === 1 ? 'place' : 'places'}
          </span>
        </section>
        <section className="card card-b stack g2">
          <div className="row g2 muted">
            <Icon name="invoice" /> Monthly fee
          </div>
          <strong className="page-title">{contractMoney(contract.monthlyFeeMinor, contract.currency)}</strong>
          <span className="sm muted">a twelfth of the year</span>
        </section>
        <section className="card card-b stack g2">
          <div className="row g2 muted">
            <Icon name="calendar" /> {contract.autoRenews ? 'Renews' : 'Ends'}
          </div>
          <strong className="page-title">{timeLeft}</strong>
          <span className="sm muted">
            {noticeDate ? `notice by ${longDay(noticeDate.on)}` : contract.endsOn ? '' : 'no end date'}
          </span>
        </section>
        <section className="card card-b stack g2">
          <div className="row g2 muted">
            <Icon name="user" /> Looked after by
          </div>
          <strong className="page-title">{contract.ownerName ?? '—'}</strong>
          <span className="sm muted">{contract.ownerName ? 'contract manager' : 'nobody named yet'}</span>
        </section>
      </div>

      {card && (
        <Scorecard
          contract={contract}
          card={card}
          period={period}
          deductions={deductions}
          manage={can(user, 'contracts.manage')}
        />
      )}

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Service levels</h2>
          {manage && (
            <span className="acts">
              <Link className="btn sm" href={`/app/contracts/${contract.id}/service-levels`}>
                Edit service levels
              </Link>
            </span>
          )}
        </div>
        {contract.slas.length === 0 ? (
          <p className="card-b muted">
            None set, so the organisation’s own times apply
            {contract.kind === 'supplier'
              ? '. Service levels of a supplier contract don’t change the times on jobs.'
              : '.'}
          </p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Service levels" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Service levels by priority</caption>
              <thead>
                <tr>
                  <th scope="col">Priority</th>
                  <th scope="col">Respond</th>
                  <th scope="col">Attend</th>
                  <th scope="col">Fix</th>
                  <th scope="col">Clock</th>
                </tr>
              </thead>
              <tbody>
                {contract.slas.map((sla) => (
                  <tr key={sla.id}>
                    <td className={styles.priority}>{names[sla.priority]}</td>
                    <td>{minutesText(sla.respondMinutes)}</td>
                    <td>{minutesText(sla.attendMinutes)}</td>
                    <td>{minutesText(sla.fixMinutes)}</td>
                    <td>{sla.businessHours ? 'Opening hours' : 'Round the clock'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className={styles.split}>
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Places covered</h2>
            {manage && (
              <span className="acts">
                <Link className="btn sm" href={`/app/contracts/${contract.id}/places`}>
                  Edit places
                </Link>
              </span>
            )}
          </div>
          {contract.locations.length === 0 ? (
            <p className="card-b muted">No places yet.</p>
          ) : (
            <ul className="card-b stack g2" aria-label="Places covered">
              {contract.locations.map((place) => (
                <li key={place.id}>
                  {place.name} <span className="sm muted">({place.kind})</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Dates to watch</h2>
          </div>
          {contract.criticalDates.length === 0 ? (
            <p className="card-b muted">No dates coming up.</p>
          ) : (
            <ul className="card-b stack g2" aria-label="Dates to watch">
              {contract.criticalDates.map((date) => (
                <li key={date.key}>
                  {date.label}
                  <div
                    className={
                      'sm ' + (date.daysLeft < 0 ? styles.past : date.daysLeft <= 30 ? styles.dueSoon : 'muted')
                    }
                  >
                    {longDay(date.on)} ({daysText(date.daysLeft)})
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3 className="medium card-b" style={{ paddingBottom: 0 }}>
            Your own dates
          </h3>
          <DatesPanel
            id={contract.id}
            canManage={manage}
            dates={contract.dates.map((date) => ({ ...date, text: longDay(date.on) }))}
          />
        </section>
      </div>

      <div className={styles.split}>
        <section className="card">
          <div className="card-h">
            <h2 className="h3">Details</h2>
          </div>
          <dl className={'card-b ' + styles.facts}>
            <dt>Other party</dt>
            <dd>{contract.counterparty}</dd>
            {contract.reference && (
              <>
                <dt>Reference</dt>
                <dd>{contract.reference}</dd>
              </>
            )}
            <dt>Term</dt>
            <dd>
              {longDay(contract.startsOn)}
              {contract.endsOn ? ` to ${longDay(contract.endsOn)}` : ' onwards'}
              {contract.autoRenews ? ', renews by itself' : ''}
            </dd>
            <dt>Notice</dt>
            <dd>{contract.noticeDays} days</dd>
            {contract.breakOn && (
              <>
                <dt>Break date</dt>
                <dd>{longDay(contract.breakOn)}</dd>
              </>
            )}
            <dt>Schedule of rates</dt>
            <dd>
              {contract.sorLibrary ? (
                <>
                  <Link href={`/app/contracts/rates/${contract.sorLibrary.id}`}>{contract.sorLibrary.name}</Link>
                  {contract.sorAdjustmentBps
                    ? `, ${contract.sorAdjustmentBps > 0 ? '+' : ''}${contract.sorAdjustmentBps / 100}%`
                    : ''}
                </>
              ) : (
                'None'
              )}
              {manage && (
                <>
                  {' '}
                  <Link href={`/app/contracts/${contract.id}/rates`}>Change</Link>
                </>
              )}
            </dd>
            <dt>Value a year</dt>
            <dd>{contractMoney(contract.annualValueMinor, contract.currency)}</dd>
            {contract.scope && (
              <>
                <dt>Scope</dt>
                <dd style={{ whiteSpace: 'pre-wrap' }}>{contract.scope}</dd>
              </>
            )}
          </dl>
        </section>

        {contract.escalation.length > 0 && (
          <section className="card">
            <div className="card-h">
              <h2 className="h3">Who to call when a service level is missed</h2>
            </div>
            <ul className="card-b stack g2" aria-label="Escalation contacts">
              {contract.escalation.map((contact, index) => (
                <li key={index}>
                  <strong>{contact.name}</strong>
                  {contact.role ? ` · ${contact.role}` : ''}
                  <div className="sm muted">{[contact.email, contact.phone].filter(Boolean).join(' · ')}</div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <AttachmentPanel path={`/contracts/${contract.id}/attachments`} items={files} canUpload={manage} />
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  CONTRACT_KIND_LABELS,
  CONTRACT_KINDS,
  CONTRACT_STATES,
  CONTRACT_STATE_LABELS,
  feature,
  type ContractKind,
  type ContractState,
} from '@fmstead/shared';
import { Icon } from '@fmstead/ui';
import { contractDates, contractList } from '@/lib/contracts';
import { contractMoney, daysText, stateBadge } from '@/lib/contracts-format';
import { longDay } from '@/lib/ppm-format';
import { currentUser } from '@/lib/session';
import ModulePage from '../[module]/page';
import styles from './contracts.module.css';

export const metadata: Metadata = { title: 'Contracts & SLAs' };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || undefined;

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contracts') || !can(user, 'contracts.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contracts' }) });
  }
  const input = await searchParams;
  const kind = CONTRACT_KINDS.find((key) => key === one(input.kind)) as ContractKind | undefined;
  const state = CONTRACT_STATES.find((key) => key === one(input.state)) as ContractState | undefined;
  const q = one(input.q)?.slice(0, 120);

  const [everything, items, dates] = await Promise.all([
    contractList(),
    contractList({ kind, state, q }),
    contractDates(120).catch(() => []),
  ]);
  // Contracts are for people who can see every site: someone limited to some sites is refused.
  if (everything === null || items === null) {
    return (
      <div className="page stack g4">
        <h1 className="page-title">Contracts &amp; SLAs</h1>
        <p className="muted">Contracts are for people who can see every site. Ask an administrator if you need them.</p>
      </div>
    );
  }
  const running = everything.filter((item) => item.state === 'active' || item.state === 'ending');
  const ending = everything.filter((item) => item.state === 'ending').length;
  // Money from clients and money paid to suppliers are never added together, and a total only means something in
  // one currency.
  const yearly = (of: ContractKind) => {
    const own = running.filter((item) => item.kind === of);
    const currencies = new Set(own.map((item) => item.currency));
    if (own.length === 0) return { value: '—', note: 'none running' };
    if (currencies.size > 1) return { value: '—', note: 'in more than one currency' };
    return {
      value: contractMoney(
        own.reduce((sum, item) => sum + (item.annualValueMinor ?? 0), 0),
        [...currencies][0]!,
      ),
      note: `${own.length} ${own.length === 1 ? 'contract' : 'contracts'}`,
    };
  };
  const clientValue = yearly('client');
  const supplierValue = yearly('supplier');
  const cards = [
    { label: 'Running contracts', value: String(running.length), icon: 'contract' },
    { label: 'Client contracts a year', value: clientValue.value, icon: 'finance', note: clientValue.note },
    { label: 'Supplier contracts a year', value: supplierValue.value, icon: 'finance', note: supplierValue.note },
    { label: 'Inside notice period', value: String(ending), icon: 'warning', note: 'ending or renewing soon' },
    { label: 'Dates in 120 days', value: String(dates.filter((d) => d.daysLeft >= 0).length), icon: 'calendar' },
  ];

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <h1 className="page-title">Contracts &amp; SLAs</h1>
          <p className="page-sub">
            {everything.length} {everything.length === 1 ? 'contract' : 'contracts'} · {running.length} running
          </p>
        </div>
        <div className="row g2">
          <Link className="btn" href="/app/contracts/rates">
            Schedules of rates
          </Link>
          {can(user, 'contracts.manage') && (
            <Link className="btn primary" href="/app/contracts/new">
              Add a contract
            </Link>
          )}
        </div>
      </div>

      <div className={styles.metrics}>
        {cards.map((card) => (
          <section className="card card-b stack g2" key={card.label}>
            <div className="row g2 muted">
              <Icon name={card.icon} />
              {card.label}
            </div>
            <strong className="page-title">{card.value}</strong>
            {card.note && <span className="sm muted">{card.note}</span>}
          </section>
        ))}
      </div>

      <section className="card">
        <div className="card-h">
          <h2 className="h3">Dates to watch</h2>
        </div>
        {dates.length === 0 ? (
          <p className="card-b muted">Nothing in the next 120 days.</p>
        ) : (
          <ul className={'card-b ' + styles.dateGrid} aria-label="Dates to watch">
            {dates.map((date) => (
              <li key={date.contractId + date.key}>
                <Link href={`/app/contracts/${date.contractId}`}>{date.contractName}</Link>
                <div>{date.label}</div>
                <div
                  className={'sm ' + (date.daysLeft < 0 ? styles.past : date.daysLeft <= 30 ? styles.dueSoon : 'muted')}
                >
                  {longDay(date.on)} ({daysText(date.daysLeft)})
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <form className={styles.filters} role="search" aria-label="Find contracts">
          <label className="field">
            <span className="label">Search</span>
            <input className={styles.control} name="q" defaultValue={q} maxLength={120} />
          </label>
          <label className="field">
            <span className="label">Kind</span>
            <select className={styles.control} name="kind" defaultValue={kind ?? ''}>
              <option value="">All</option>
              {CONTRACT_KINDS.map((key) => (
                <option key={key} value={key}>
                  {CONTRACT_KIND_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Status</span>
            <select className={styles.control} name="state" defaultValue={state ?? ''}>
              <option value="">All</option>
              {CONTRACT_STATES.map((key) => (
                <option key={key} value={key}>
                  {CONTRACT_STATE_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" type="submit">
            Filter
          </button>
        </form>
        {items.length === 0 ? (
          <p className="card-b muted">No contracts match.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Contracts" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Contracts</caption>
              <thead>
                <tr>
                  <th scope="col">Contract</th>
                  <th scope="col">Other party</th>
                  <th scope="col">Status</th>
                  <th scope="col">Term</th>
                  <th scope="col">Value a year</th>
                  <th scope="col">Next date</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link href={`/app/contracts/${item.id}`}>{item.name}</Link>
                      <div className="sm muted">
                        {item.number} · {CONTRACT_KIND_LABELS[item.kind]}
                      </div>
                    </td>
                    <td>{item.counterparty}</td>
                    <td>
                      <span className={'badge ' + stateBadge(item.state)}>{CONTRACT_STATE_LABELS[item.state]}</span>
                    </td>
                    <td>
                      {longDay(item.startsOn)}
                      {item.endsOn ? ` to ${longDay(item.endsOn)}` : ' onwards'}
                    </td>
                    <td>{contractMoney(item.annualValueMinor, item.currency)}</td>
                    <td>
                      {item.nextDate ? (
                        <>
                          {item.nextDate.label}
                          <div className="sm muted">
                            {longDay(item.nextDate.on)} ({daysText(item.nextDate.daysLeft)})
                          </div>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

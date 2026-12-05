import type { Metadata } from 'next';
import Link from 'next/link';
import { can, feature } from '@fmstead/shared';
import { contractorDetail, contractorList } from '@/lib/contractors';
import { siteInductionList, siteRuleList } from '@/lib/site-visits';
import { currentUser } from '@/lib/session';
import ModulePage from '../../[module]/page';
import styles from '../../contracts/contracts.module.css';
import { InductionForm, type InductionPerson } from './induction-form';
import { RemoveInduction } from './remove-induction';
import { RuleForm } from './rule-form';

export const metadata: Metadata = { title: 'Site rules and inductions' };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Each site's fence and induction rule, and who has been inducted (P2A-03e, `contractors-07-siterules`). */
export default async function SiteRulesPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const user = await currentUser();
  if (!feature(user.entitlements, 'contractors') || !can(user, 'contractors.read') || !can(user, 'locations.read')) {
    return ModulePage({ params: Promise.resolve({ module: 'contractors' }) });
  }
  const manage = can(user, 'contractors.manage');
  const { site: siteParam } = await searchParams;
  const sites = await siteRuleList();
  const chosen = sites.find((site) => site.id === siteParam) ?? sites[0] ?? null;

  const [inductions, people] = chosen
    ? await Promise.all([siteInductionList(chosen.id), manage ? contractorPeople() : Promise.resolve([])])
    : [[], []];

  return (
    <div className="page stack g4">
      <div className="page-head">
        <div>
          <p className="sm muted">
            <Link className={styles.inlineLink} href="/app/contractors">
              Contractors
            </Link>{' '}
            /{' '}
            <Link className={styles.inlineLink} href="/app/contractors/on-site">
              On site
            </Link>{' '}
            / Site rules
          </p>
          <h1 className="page-title">Site rules and inductions</h1>
          <p className="page-sub">
            Set the fence and the induction rule for each site, and record who has been inducted.
          </p>
        </div>
      </div>
      <section className="card">
        <div className="card-h">
          <h2 className="card-t">Sites</h2>
        </div>
        {sites.length === 0 ? (
          <p className="card-b muted">There are no sites you can set a rule for.</p>
        ) : (
          <div className={styles.tableWrap} role="region" aria-label="Sites" tabIndex={0}>
            <table className="tbl">
              <caption className="sr-only">Sites and their sign-in rules</caption>
              <thead>
                <tr>
                  <th scope="col">Site</th>
                  <th scope="col">Fence</th>
                  <th scope="col">Induction</th>
                  <th scope="col">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sites.map(({ id, name, rule }) => (
                  <tr key={id} aria-current={id === chosen?.id ? 'true' : undefined}>
                    <td className="medium">{name}</td>
                    <td>
                      {rule ? (
                        <span className="badge outline">{rule.radiusMetres} m</span>
                      ) : (
                        <span className="muted">No rule</span>
                      )}
                    </td>
                    <td>
                      {!rule || !rule.inductionRequired ? (
                        <span className="muted">Not needed</span>
                      ) : (
                        <span className="badge outline">
                          {rule.inductionValidDays ? `Needed, valid ${rule.inductionValidDays} days` : 'Needed'}
                        </span>
                      )}
                    </td>
                    <td>
                      {id === chosen?.id ? (
                        <span className="sm muted">Shown below</span>
                      ) : (
                        <Link className="btn sm" href={`/app/contractors/site-rules?site=${id}`}>
                          {rule ? 'Edit' : 'Set rule'}
                          <span className="sr-only"> for {name}</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {chosen && (
        <>
          <div className="grid g-2">
            <section className="card">
              <div className="card-h">
                <h2 className="card-t">Rule for {chosen.name}</h2>
              </div>
              {manage ? (
                <RuleForm key={chosen.id} locationId={chosen.id} rule={chosen.rule} />
              ) : (
                <p className="card-b muted">You can see this rule but not change it.</p>
              )}
            </section>
            {manage && (
              <section className="card">
                <div className="card-h">
                  <h2 className="card-t">Record an induction</h2>
                </div>
                <InductionForm key={chosen.id} locationId={chosen.id} people={people} />
              </section>
            )}
          </div>
          <section className="card">
            <div className="card-h">
              <h2 className="card-t">Inductions at {chosen.name}</h2>
            </div>
            {inductions.length === 0 ? (
              <p className="card-b muted">Nobody has been inducted at this site yet.</p>
            ) : (
              <div className={styles.tableWrap} role="region" aria-label="Inductions" tabIndex={0}>
                <table className="tbl dense">
                  <caption className="sr-only">Inductions at {chosen.name}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col">Company</th>
                      <th scope="col">Done on</th>
                      <th scope="col">Runs out</th>
                      <th scope="col">
                        <span className="sr-only">Action</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {inductions.map((induction) => (
                      <tr key={induction.id}>
                        <td className="medium">{induction.personName}</td>
                        <td>{induction.contractorName}</td>
                        <td>{day(induction.completedAt)}</td>
                        <td>{induction.expiresAt ? day(induction.expiresAt) : 'Never'}</td>
                        <td>{manage && <RemoveInduction id={induction.id} person={induction.personName} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** Every person tied to a contractor company, for choosing who was inducted. */
async function contractorPeople(): Promise<InductionPerson[]> {
  const { items } = await contractorList();
  const details = await Promise.all(
    items.filter((item) => item.userCount > 0).map((item) => contractorDetail(item.id)),
  );
  return details
    .flatMap((detail) =>
      detail ? detail.users.map((u) => ({ membershipId: u.membershipId, label: `${u.name} (${detail.name})` })) : [],
    )
    .sort((a, b) => a.label.localeCompare(b.label, 'en-GB'));
}

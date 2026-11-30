import type { Tx } from '@fmstead/db';
import { priorityName } from '@fmstead/shared';

/** What the organisation calls a priority ("P1 Emergency", or its own name for it), for text the API writes. */
export async function priorityNameFor(tx: Tx, tenantId: string, priority: number): Promise<string> {
  const terms = await tx.termOverride.findMany({ where: { tenantId, termKey: { startsWith: 'priority_' } } });
  return priorityName(
    { modules: [], terms: terms.map((t) => ({ key: t.termKey, singular: t.singular, plural: t.plural })) },
    priority,
  );
}

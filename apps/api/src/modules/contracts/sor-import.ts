import { CsvError, parseCsv } from '../../core/csv-parse';
import {
  parseSorRate,
  SOR_COST_KINDS,
  SOR_IMPORT_MAX_ROWS,
  type SorCostKind,
  type SorImportReport,
} from '@fmstead/shared';

export interface ParsedItem {
  line: number;
  code: string;
  description: string;
  unit: string;
  rateMinor: number;
  trade: string | null;
  category: string | null;
  costKind: SorCostKind;
}

const ALIASES: Record<string, string> = {
  code: 'code',
  'sor code': 'code',
  'item code': 'code',
  description: 'description',
  unit: 'unit',
  uom: 'unit',
  rate: 'rate',
  price: 'rate',
  trade: 'trade',
  category: 'category',
  cost_kind: 'cost_kind',
  'cost kind': 'cost_kind',
};

/**
 * Reads a schedule of rates from CSV: a header row with code, description, unit and rate (trade, category and
 * cost_kind are optional). Every problem is reported with its line; nothing is accepted while there are any.
 */
export function parseSorCsv(csv: string, digits = 2): { items: ParsedItem[]; errors: SorImportReport['errors'] } {
  let parsed;
  try {
    parsed = parseCsv(csv, SOR_IMPORT_MAX_ROWS);
  } catch (error) {
    if (error instanceof CsvError) return { items: [], errors: [{ line: 1, message: error.message }] };
    throw error;
  }
  const columns = new Map<string, number>();
  parsed.header.forEach((name, index) => {
    const key = ALIASES[name.trim().toLowerCase()];
    if (key && !columns.has(key)) columns.set(key, index);
  });
  const missing = ['code', 'description', 'unit', 'rate'].filter((key) => !columns.has(key));
  if (missing.length) {
    return {
      items: [],
      errors: [{ line: 1, message: `The first row needs these columns: ${missing.join(', ')}.` }],
    };
  }
  const errors: SorImportReport['errors'] = [];
  const items: ParsedItem[] = [];
  const seen = new Map<string, number>();
  const cell = (row: string[], key: string) => (row[columns.get(key) ?? -1] ?? '').trim();
  parsed.rows.forEach((row, index) => {
    const line = parsed.lines[index]!;
    const problem = (message: string) => errors.push({ line, message });
    const code = cell(row, 'code');
    const description = cell(row, 'description');
    const unit = cell(row, 'unit');
    const rate = parseSorRate(cell(row, 'rate'), digits);
    const kind = cell(row, 'cost_kind').toLowerCase() || 'subcontract';
    if (!code || code.length > 40) return problem('The code is needed and can be up to 40 characters.');
    if (!description || description.length > 300)
      return problem('The description is needed and can be up to 300 characters.');
    if (!unit || unit.length > 20) return problem('The unit is needed and can be up to 20 characters.');
    if (rate === null) return problem('The rate must be an amount such as 48.90, up to a million.');
    if (!(SOR_COST_KINDS as readonly string[]).includes(kind)) {
      return problem(`The cost kind must be one of ${SOR_COST_KINDS.join(', ')}.`);
    }
    const trade = cell(row, 'trade') || null;
    const category = cell(row, 'category') || null;
    if ((trade?.length ?? 0) > 60 || (category?.length ?? 0) > 60) {
      return problem('Trade and category can be up to 60 characters.');
    }
    const first = seen.get(code.toLowerCase());
    if (first !== undefined) return problem(`The code ${code} is also on line ${first}.`);
    seen.set(code.toLowerCase(), line);
    items.push({ line, code, description, unit, rateMinor: rate, trade, category, costKind: kind as SorCostKind });
  });
  return { items, errors };
}

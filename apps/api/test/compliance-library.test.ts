import { describe, expect, it } from 'vitest';
import { COMPLIANCE_UK_LIBRARY, complianceTypeSchema } from '@fmstead/shared';

describe('the UK compliance library', () => {
  it('has unique keys and names', () => {
    expect(new Set(COMPLIANCE_UK_LIBRARY.map((e) => e.key)).size).toBe(COMPLIANCE_UK_LIBRARY.length);
    expect(new Set(COMPLIANCE_UK_LIBRARY.map((e) => e.name)).size).toBe(COMPLIANCE_UK_LIBRARY.length);
  });

  it('is valid for the type schema, so installing it can never fail validation', () => {
    for (const { key: _key, ...entry } of COMPLIANCE_UK_LIBRARY) {
      expect(complianceTypeSchema.safeParse(entry).success, entry.name).toBe(true);
    }
  });

  it('covers the checks the plan names', () => {
    const keys = COMPLIANCE_UK_LIBRARY.map((e) => e.key);
    for (const key of [
      'gas_safety',
      'eicr',
      'pat',
      'fire_risk_assessment',
      'legionella_risk_assessment',
      'asbestos_reinspection',
      'loler_lifts',
      'pssr',
    ]) {
      expect(keys).toContain(key);
    }
  });
});

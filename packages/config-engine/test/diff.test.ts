import { describe, expect, it } from 'vitest';
import { diffSnapshots } from '../src/diff';

describe('diffSnapshots', () => {
  it('lists changed paths, including nested objects and arrays', () => {
    const before = { label: 'A', states: [{ key: 'new', label: 'New' }], same: 1 };
    const after = {
      label: 'B',
      states: [
        { key: 'new', label: 'Open' },
        { key: 'done', label: 'Done' },
      ],
      same: 1,
    };
    expect(diffSnapshots(before, after)).toEqual([
      { path: 'label', before: 'A', after: 'B' },
      { path: 'states[0].label', before: 'New', after: 'Open' },
      { path: 'states[1]', before: undefined, after: { key: 'done', label: 'Done' } },
    ]);
  });

  it('shows a first version as all additions and finds nothing when equal', () => {
    expect(diffSnapshots(undefined, { a: 1 })).toEqual([{ path: '(value)', before: undefined, after: { a: 1 } }]);
    expect(diffSnapshots({ a: [1, 2], b: null }, { a: [1, 2], b: null })).toEqual([]);
  });
});

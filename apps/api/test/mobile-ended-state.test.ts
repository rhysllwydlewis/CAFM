import { describe, expect, it } from 'vitest';
import { isEndedState, type MobileWorkflow } from '@fmstead/shared';

const workflow: MobileWorkflow = {
  labels: { queued: 'Queued', parked: 'Parked', abandoned: 'Abandoned', signed_off: 'Signed off' },
  categories: { queued: 'open', parked: 'paused', abandoned: 'cancelled', signed_off: 'done' },
  moves: [],
};

describe('isEndedState', () => {
  it('treats done and cancelled states the workflow added as ended', () => {
    expect(isEndedState(workflow, 'abandoned')).toBe(true);
    expect(isEndedState(workflow, 'signed_off')).toBe(true);
  });

  it('leaves open and paused states, unknown states and a missing workflow alone', () => {
    expect(isEndedState(workflow, 'queued')).toBe(false);
    expect(isEndedState(workflow, 'parked')).toBe(false);
    expect(isEndedState(workflow, 'in_progress')).toBe(false);
    expect(isEndedState({ ...workflow, categories: { on_site: 'done' } }, 'on_site')).toBe(false);
    expect(isEndedState(null, 'abandoned')).toBe(false);
    expect(isEndedState(undefined, 'abandoned')).toBe(false);
  });
});

/**
 * The what-if simulator. A scenario is a stated change to the measured conditions, worked through the same equations.
 * It is a demonstration of what different conditions would mean, not a prediction of how the building would behave:
 * warming the room air does not, by itself, warm any surface by the same amount, so surface changes are entered on
 * their own and are never inferred from the air.
 */
import type { Derived, Slot } from './derive';
import type { Investigation } from './investigation';
import { atTemperature, mixAir, withHumidityRatioChange, type AirProperties } from './psychrometrics';
import { analyseSurface, type SurfaceAnalysis } from './surface';

export interface Scenario {
  /** Share of the room's air replaced by outside air, 0 to 0.6. Mixed first. */
  ventilationShare: number;
  /** Change to the room air temperature, K. Applied at constant water content, after ventilation. */
  heatingDelta: number;
  /** Change in the water the air holds, g of water per kg of dry air. Negative removes moisture (dehumidification). Applied last. */
  moistureChange: number;
  /** Change to each surface's temperature, K, by surface id. Entered separately from the air on purpose. */
  surfaceDeltas: Record<string, number>;
}

export const noScenario = (): Scenario => ({
  ventilationShare: 0,
  heatingDelta: 0,
  moistureChange: 0,
  surfaceDeltas: {},
});

export const isUnchanged = (s: Scenario): boolean =>
  s.ventilationShare === 0 &&
  s.heatingDelta === 0 &&
  s.moistureChange === 0 &&
  Object.values(s.surfaceDeltas).every((d) => d === 0);

export interface ScenarioSurface {
  id: string;
  label: string;
  before: SurfaceAnalysis | null;
  after: SurfaceAnalysis | null;
  deltaTemperature: number;
}

export interface ScenarioResult {
  air: Slot<AirProperties>;
  surfaces: ScenarioSurface[];
  /** Which of the requested air changes were actually worked through. A change that could not be calculated is not applied. */
  applied: { ventilation: boolean; heating: boolean; moisture: boolean };
  /** Plain statements of what was assumed or refused, shown beside the results. */
  notes: string[];
}

export function runScenario(inv: Investigation, derived: Derived, scenario: Scenario): ScenarioResult {
  const notes: string[] = [];
  const applied = { ventilation: false, heating: false, moisture: false };
  if (derived.inside.status !== 'ok') {
    return {
      air: derived.inside.status === 'invalid' ? derived.inside : { status: 'missing', needs: derived.inside.needs },
      surfaces: [],
      applied,
      notes,
    };
  }
  let air = derived.inside.value;
  if (scenario.ventilationShare > 0) {
    if (derived.outside.status !== 'ok') {
      notes.push('Ventilation was not applied: it needs the outside air readings.');
    } else {
      const mixed = mixAir(air, derived.outside.value, scenario.ventilationShare);
      if (mixed.ok) {
        air = mixed.value;
        applied.ventilation = true;
        notes.push(
          `${Math.round(scenario.ventilationShare * 100)} % of the room air replaced by outside air, mixed by mass of dry air, with no heating.`,
        );
      }
    }
  }
  if (scenario.heatingDelta !== 0) {
    const heated = atTemperature(air, air.dryBulb + scenario.heatingDelta);
    if (heated.ok) {
      air = heated.value;
      applied.heating = true;
      notes.push('Air temperature changed at constant water content (sensible heating or cooling).');
    } else notes.push(`Heating was not applied: ${heated.error}`);
  }
  if (scenario.moistureChange !== 0) {
    const changed = withHumidityRatioChange(air, scenario.moistureChange / 1000);
    if (changed.ok) {
      air = changed.value;
      applied.moisture = true;
      notes.push(
        scenario.moistureChange < 0
          ? 'Water removed from the air at constant temperature (dehumidification).'
          : 'Water added to the air at constant temperature.',
      );
    } else notes.push(`The moisture change was not applied: ${changed.error}`);
  }
  if (applied.heating && Object.values(scenario.surfaceDeltas).every((d) => d === 0)) {
    notes.push(
      'Surface temperatures are unchanged: warming the air does not by itself warm the surfaces by the same amount.',
    );
  }

  const surfaces: ScenarioSurface[] = derived.surfaces.map((d) => {
    const base = d.analysis.status === 'ok' ? d.analysis.value : null;
    const delta = scenario.surfaceDeltas[d.surface.id] ?? 0;
    let after: SurfaceAnalysis | null = null;
    if (d.surface.temperature !== null) {
      const r = analyseSurface(air, d.surface.temperature + delta, inv.threshold);
      after = r.ok ? r.value : null;
    }
    return { id: d.surface.id, label: d.surface.label, before: base, after, deltaTemperature: delta };
  });
  return { air: { status: 'ok', value: air }, surfaces, applied, notes };
}

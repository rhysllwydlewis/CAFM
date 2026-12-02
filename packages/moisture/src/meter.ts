/**
 * Moisture meter readings, and what they do and do not mean.
 *
 * The rule this file keeps: a number from a meter is only meaningful on its own scale. A reading of 25 %WME on masonry
 * is not 25 % water. Scales from different instruments, and different modes of one instrument, are not interchangeable.
 * Only two levels are built in as screening levels, because they are published and apply to the quantity itself:
 * timber moisture content (decay risk) and in-situ relative humidity under a floor finish. Everything else is compared
 * with other readings on the same scale, never with an invented dry, damp or wet band.
 */
import type { MaterialId } from './materials';
import { materialProfile } from './materials';

export type ScaleId = 'timberMC' | 'wme' | 'relative' | 'gravimetric' | 'carbide' | 'insituRH' | 'erh';

export type MeterMethod = 'pin' | 'capacitance' | 'deepProbe' | 'resistance' | 'sample' | 'hygrometer';

export interface ScaleProfile {
  id: ScaleId;
  label: string;
  unit: string;
  min: number;
  max: number;
  /** What the number is. */
  means: string;
  /** What it must not be taken for. */
  notThis: string;
}

export const SCALES: ScaleProfile[] = [
  {
    id: 'timberMC',
    label: 'Timber moisture content',
    unit: '% MC',
    min: 4,
    max: 60,
    means:
      'The mass of water in the timber as a percentage of its oven-dry mass, as read by a resistance meter calibrated for timber.',
    notThis: 'It is only a moisture content on timber, at the right species and temperature setting.',
  },
  {
    id: 'wme',
    label: 'Wood moisture equivalent (WME)',
    unit: '% WME',
    min: 4,
    max: 100,
    means: 'What the same electrical reading would mean on timber. It is an indication on a timber-like scale.',
    notThis:
      'A reading of 25 % WME on masonry does not mean the masonry holds 25 % water. It is an electrical reading shown on a timber scale.',
  },
  {
    id: 'relative',
    label: 'Relative scale (non-invasive)',
    unit: 'relative',
    min: 0,
    max: 100,
    means:
      'An unscaled instrument reading, useful to compare one place with another on the same material with the same instrument and mode.',
    notThis: 'It is not a percentage of anything, and it is not comparable between instruments or modes.',
  },
  {
    id: 'gravimetric',
    label: 'Gravimetric moisture content',
    unit: '% by mass',
    min: 0,
    max: 100,
    means:
      'The mass of water in a sample as a percentage of its dry mass, from weighing it wet and oven-dry. The reference method.',
    notThis: 'It describes the sample taken, at the depth and place it came from.',
  },
  {
    id: 'carbide',
    label: 'Calcium carbide moisture content',
    unit: '% CM',
    min: 0,
    max: 30,
    means:
      'Moisture in a crushed sample from the gas produced when it reacts with calcium carbide, as a percentage of the sample mass.',
    notThis: 'It is a result for the sample and the method, and it is mainly used for screeds and concrete.',
  },
  {
    id: 'insituRH',
    label: 'In-situ relative humidity',
    unit: '% RH',
    min: 0,
    max: 100,
    means: 'The relative humidity of the air in a sealed hole in the material once it has settled.',
    notThis: 'It describes the air in the hole, at that depth and temperature, not the water content of the material.',
  },
  {
    id: 'erh',
    label: 'Equilibrium relative humidity (hygroscopic)',
    unit: '% ERH',
    min: 0,
    max: 100,
    means: 'The relative humidity of the air that a sample of the material is in balance with.',
    notThis: 'It indicates how wet the material is relative to humid air; it is not a water content.',
  },
];

export const scaleProfile = (id: ScaleId): ScaleProfile => SCALES.find((s) => s.id === id)!;

export const METHODS: Array<{ id: MeterMethod; label: string; scales: ScaleId[]; how: string }> = [
  {
    id: 'pin',
    label: 'Pin-type (resistance between pins)',
    scales: ['timberMC', 'wme'],
    how: 'Two pins driven into the material measure how easily current passes between them. Water, but also dissolved salts, makes it pass more easily.',
  },
  {
    id: 'capacitance',
    label: 'Non-invasive (capacitance or radio frequency)',
    scales: ['relative', 'wme'],
    how: 'An electrode on the surface sets up a field a short way into the material and the instrument reads how the material changes it. It reads shallow, and density, metal and salts change the reading.',
  },
  {
    id: 'deepProbe',
    label: 'Deep-wall probe',
    scales: ['wme', 'relative'],
    how: 'Insulated probes reach further into the wall to read at depth. Surface moisture can still affect the reading unless the probe is insulated, and salts raise it.',
  },
  {
    id: 'resistance',
    label: 'Resistance (timber meter with a probe)',
    scales: ['timberMC', 'wme'],
    how: 'A resistance reading with a probe or hammer electrodes, at a depth set by the electrodes.',
  },
  {
    id: 'sample',
    label: 'Sample taken for testing',
    scales: ['gravimetric', 'carbide'],
    how: 'A sample is taken at a stated depth and weighed or tested, which gives the moisture in the sample itself.',
  },
  {
    id: 'hygrometer',
    label: 'Relative humidity probe',
    scales: ['insituRH', 'erh'],
    how: 'A humidity probe in a sealed hole or box reads the relative humidity of the air in balance with the material.',
  },
];

export const methodProfile = (id: MeterMethod) => METHODS.find((m) => m.id === id)!;

/** Does this scale belong to this method? A reading on a scale the method cannot give is refused. */
export const scaleFitsMethod = (method: MeterMethod, scale: ScaleId): boolean =>
  methodProfile(method).scales.includes(scale);

export interface MeterReading {
  id: string;
  wallId: string;
  visitId: string;
  /** Position along the wall from its left edge, mm. */
  xMm: number;
  /** Height above floor level, mm. */
  yMm: number;
  /** Depth into the material in mm, or null for the surface. */
  depthMm: number | null;
  method: MeterMethod;
  scale: ScaleId;
  value: number;
  material: MaterialId;
  /** Make, model and mode, as the surveyor describes it. */
  instrument: string;
  note: string;
}

/** The level at which a quantity has a published screening meaning on its own, or null where there is none. */
export interface ScreeningLevel {
  level: number;
  label: string;
  source: string;
}

/**
 * Timber decay generally needs timber to stay above about 20 % moisture content, which is the level commonly used to
 * screen timber (BRE and BS EN 335 give the basis). In-situ relative humidity of 75 % is the level commonly used
 * before a moisture-sensitive floor finish goes on a screed or concrete base (BS 8203). Both are screening levels, not
 * proof of a problem, and each applies only to its own quantity. Check the current edition of each document.
 */
export function screeningFor(scale: ScaleId, material: MaterialId): ScreeningLevel | null {
  if (scale === 'timberMC' && material === 'timber')
    return {
      level: 20,
      label: 'about 20 % moisture content, below which timber decay is not generally expected',
      source: 'BRE guidance and BS EN 335 (check current editions)',
    };
  if (scale === 'insituRH' && (material === 'screed' || material === 'concrete'))
    return {
      level: 75,
      label: '75 % relative humidity, the level commonly used before a moisture-sensitive floor finish is laid',
      source: 'BS 8203 (check the current edition)',
    };
  return null;
}

export type ReadingClass = 'aboveScreening' | 'belowScreening' | 'comparativeOnly';

export interface ReadingMeaning {
  kind: ReadingClass;
  /** One plain sentence on what this reading is. */
  summary: string;
  /** What it must not be taken for. */
  notThis: string;
  cautions: string[];
  screening: ScreeningLevel | null;
}

/** What a single reading means. Without a published level for its quantity it is comparative only: no invented bands. */
export function interpretReading(
  r: Pick<MeterReading, 'scale' | 'method' | 'material' | 'value' | 'depthMm'>,
): ReadingMeaning {
  const scale = scaleProfile(r.scale);
  const screening = screeningFor(r.scale, r.material);
  const cautions = [...materialProfile(r.material).cautions];
  if (r.method === 'capacitance')
    cautions.push('A non-invasive reading is shallow: it says little about moisture deeper in the wall.');
  if (r.method === 'pin' && r.scale === 'wme' && r.material !== 'timber')
    cautions.push(
      'A pin reading on a material other than timber is an indication on a timber scale, not a moisture content.',
    );
  if (r.depthMm === null && (r.method === 'pin' || r.method === 'resistance'))
    cautions.push('Surface readings with pins can be affected by moisture on the surface alone.');
  const kind: ReadingClass = screening
    ? r.value >= screening.level
      ? 'aboveScreening'
      : 'belowScreening'
    : 'comparativeOnly';
  return {
    kind,
    summary: screening
      ? `${r.value} ${scale.unit} is ${r.value >= screening.level ? 'at or above' : 'below'} ${screening.label}.`
      : `${r.value} ${scale.unit} on this scale has no published dry, damp or wet band that can be applied here. Compare it with other readings on the same scale, in the same mode, on the same material.`,
    notThis: scale.notThis,
    cautions,
    screening,
  };
}

/**
 * The moisture content timber settles at in air at the given temperature and relative humidity, in per cent of its
 * oven-dry mass. It is the Hailwood and Horrobin sorption relation with the coefficients of Simpson (1973), as given in
 * the USDA Wood Handbook, chapter 4. It is a long-term balance for timber in that air, not what any piece of timber
 * holds now, and species differ by a point or two.
 */
export function timberEquilibriumMoisture(relativeHumidity: number, temperatureC: number): number {
  const h = Math.min(0.99, Math.max(0.01, relativeHumidity / 100));
  const T = temperatureC * 1.8 + 32; // the coefficients are for °F
  const W = 330 + 0.452 * T + 0.00415 * T * T;
  const K = 0.791 + 4.63e-4 * T - 8.44e-7 * T * T;
  const K1 = 6.34 + 7.75e-4 * T - 9.35e-5 * T * T;
  const K2 = 1.09 + 2.84e-2 * T - 9.04e-5 * T * T;
  return (
    (1800 / W) *
    ((K * h) / (1 - K * h) + (K1 * K * h + 2 * K1 * K2 * K * K * h * h) / (1 + K1 * K * h + K1 * K2 * K * K * h * h))
  );
}

/** Is the reading something this tool will accept? The value must sit on the scale and the scale must suit the method. */
export function checkReading(
  r: Pick<MeterReading, 'scale' | 'method' | 'value' | 'xMm' | 'yMm' | 'depthMm'>,
): string | null {
  const scale = scaleProfile(r.scale);
  if (!Number.isFinite(r.value)) return 'The reading must be a number.';
  if (r.value < scale.min || r.value > scale.max)
    return `${scale.label} readings run from ${scale.min} to ${scale.max} ${scale.unit}.`;
  if (!scaleFitsMethod(r.method, r.scale))
    return `A ${methodProfile(r.method).label.toLowerCase()} reading is not given on the ${scale.label.toLowerCase()} scale.`;
  if (!Number.isFinite(r.xMm) || !Number.isFinite(r.yMm) || r.xMm < 0 || r.yMm < 0)
    return 'The position must be on the wall.';
  if (r.depthMm !== null && (!Number.isFinite(r.depthMm) || r.depthMm < 0 || r.depthMm > 1000))
    return 'Depth must be between 0 and 1,000 mm.';
  return null;
}

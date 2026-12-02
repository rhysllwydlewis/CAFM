/**
 * Materials a moisture meter is used on, and what is known to disturb its readings on each. These are cautions, not
 * thresholds: a meter reading on masonry depends on the instrument, its mode, the material and its contents.
 */

export type MaterialId =
  | 'timber'
  | 'brick'
  | 'stone'
  | 'limePlaster'
  | 'gypsumPlaster'
  | 'cementRender'
  | 'concrete'
  | 'screed'
  | 'plasterboard'
  | 'other';

export interface MaterialProfile {
  id: MaterialId;
  label: string;
  /** What commonly disturbs an electrical or capacitance reading on this material. */
  cautions: string[];
}

export const MATERIALS: MaterialProfile[] = [
  {
    id: 'timber',
    label: 'Timber',
    cautions: [
      'Resistance meters are calibrated for a timber species at a reference temperature; other species and temperatures need a correction.',
      'The reading is at the pins. A dry surface can sit over a wetter core, and the reverse.',
      'Preservative treatments, fire retardants and some glues can change the reading.',
    ],
  },
  {
    id: 'brick',
    label: 'Brick masonry',
    cautions: [
      'Soluble salts make a masonry reading higher without more water being present.',
      'Mortar, brick and any plaster are different materials with different readings, even when equally wet.',
      'A reading near the surface may not represent the wall behind it.',
    ],
  },
  {
    id: 'stone',
    label: 'Stone masonry',
    cautions: [
      'Stone varies a great deal in density and porosity, so readings are only comparable on the same stone.',
      'Soluble salts raise the reading without more water being present.',
      'Rubble-filled walls are not uniform through the thickness.',
    ],
  },
  {
    id: 'limePlaster',
    label: 'Lime plaster',
    cautions: [
      'Hygroscopic salts in the plaster can hold moisture from the air and raise readings.',
      'Readings are comparative: there is no single dry value for lime plaster.',
    ],
  },
  {
    id: 'gypsumPlaster',
    label: 'Gypsum plaster',
    cautions: [
      'Gypsum plaster is a different material from the masonry behind it, so a reading is mostly of the plaster.',
      'Moisture in the plaster can come from the room air rather than the wall.',
    ],
  },
  {
    id: 'cementRender',
    label: 'Cement render',
    cautions: [
      'Dense cement can hide moisture behind it or hold it in, and a dry-looking face can overlie a wet wall.',
      'Metal lath or beading under the render disturbs capacitance readings.',
    ],
  },
  {
    id: 'concrete',
    label: 'Concrete',
    cautions: [
      'Reinforcement disturbs capacitance and radio-frequency readings.',
      'Electrical meters are not a reliable measure of moisture in concrete: sampling or in-situ humidity gives a better measure.',
    ],
  },
  {
    id: 'screed',
    label: 'Screed',
    cautions: [
      'Electrical meters are not a reliable measure of moisture in a screed: in-situ relative humidity or a sample is used before a floor finish is laid.',
      'Under-floor heating pipes and mesh disturb readings.',
    ],
  },
  {
    id: 'plasterboard',
    label: 'Plasterboard',
    cautions: [
      'The reading is of the board and its paper, which take up moisture from the air as well as from leaks.',
      'Foil backing and metal fixings disturb capacitance readings.',
    ],
  },
  {
    id: 'other',
    label: 'Other material',
    cautions: ['Readings on a material the meter was not calibrated for are only comparative.'],
  },
];

export const materialProfile = (id: MaterialId): MaterialProfile =>
  MATERIALS.find((m) => m.id === id) ?? MATERIALS[MATERIALS.length - 1]!;

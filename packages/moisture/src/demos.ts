/**
 * Example investigations to load without any equipment. The numbers are made up but internally consistent: each was
 * checked against the calculations (see the tests) so what an example says it shows is what the readings show.
 * They are always marked as illustrative.
 */
import { blankInvestigation, type Investigation } from './investigation';

export interface Demo {
  id: string;
  title: string;
  blurb: string;
  investigation: Investigation;
}

type SurfaceTemps = Partial<
  Record<'externalWall' | 'externalCorner' | 'windowReveal' | 'internalWall' | 'ceiling' | 'floor', number>
>;

function demo(
  id: string,
  title: string,
  blurb: string,
  room: string,
  inside: [number, number],
  outside: [number, number] | null,
  surfaces: SurfaceTemps,
  observations: string,
): Demo {
  const inv = blankInvestigation();
  inv.title = title;
  inv.room = room;
  inv.example = true;
  inv.observations = observations;
  inv.inside = { temperature: inside[0], humidityKind: 'relativeHumidity', humidity: inside[1] };
  if (outside) inv.outside = { temperature: outside[0], humidityKind: 'relativeHumidity', humidity: outside[1] };
  inv.surfaces = inv.surfaces.map((s) => ({ ...s, temperature: surfaces[s.kind as keyof SurfaceTemps] ?? null }));
  return { id, title, blurb, investigation: inv };
}

export const DEMOS: Demo[] = [
  demo(
    'cold-bedroom',
    'A cold bedroom with high humidity',
    'A north-facing bedroom on a cold morning: the window reveal is below the dew point and the corner is close behind.',
    'Bedroom',
    [17.5, 68],
    [4, 88],
    { externalWall: 15.0, externalCorner: 12.4, windowReveal: 10.8, internalWall: 17.2, ceiling: 16.8 },
    'Illustrative example. Readings taken early morning with the heating off overnight.',
  ),
  demo(
    'bathroom',
    'A bathroom after a shower',
    'Warm, very humid air meets cooler surfaces: most of the room is at or below the dew point.',
    'Bathroom',
    [23, 85],
    [9, 80],
    { externalWall: 17.0, externalCorner: 15.5, windowReveal: 12.5, internalWall: 21.5, ceiling: 18.5 },
    'Illustrative example. Readings ten minutes after a shower, extract fan off.',
  ),
  demo(
    'window-reveal',
    'A cold window reveal',
    'A comfortable-looking room where only the window reveal is cold enough for condensation.',
    'Living room',
    [20, 62],
    [3, 85],
    { externalWall: 17.8, externalCorner: 15.9, windowReveal: 11.8, internalWall: 19.4, ceiling: 19.0 },
    'Illustrative example. Single-glazed unit set in an uninsulated masonry opening.',
  ),
  demo(
    'external-corner',
    'An external corner with elevated surface humidity',
    'No condensation anywhere, but the corner’s surface humidity is far higher than the wall a metre away, in the same air.',
    'Bedroom',
    [21, 58],
    [6, 90],
    { externalWall: 18.9, externalCorner: 13.4, windowReveal: 16.8, internalWall: 20.6, ceiling: 20.0 },
    'Illustrative example. A solid brick wall with a cold external corner above a bay.',
  ),
  demo(
    'warm-vs-cold-air',
    'Warm indoor air against cold outdoor air',
    'The classic surprise: damp-feeling 90 % outside air is far drier in absolute terms than 65 % room air.',
    'Living room',
    [20, 65],
    [5, 90],
    {},
    'Illustrative example. Air readings only, to show relative humidity against the water the air holds.',
  ),
];

export const demoById = (id: string): Demo | undefined => DEMOS.find((d) => d.id === id);

/**
 * Example investigations to load without any equipment. The numbers are made up but internally consistent: each was
 * checked against the calculations (see the tests) so what an example says it shows is what the readings show.
 * They are always marked as illustrative.
 */
import { blankInvestigation, type Investigation } from './investigation';
import type { Channel } from './logger';
import type { MaterialId } from './materials';
import type { MeterMethod, MeterReading, ScaleId } from './meter';
import type { Observations } from './wall';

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

// Examples with moisture meter readings. The readings are made up. They are on a generic relative (non-invasive) scale,
// so no manufacturer's scale is implied, and an example never says more than readings of that kind can.
type Point = [x: number, y: number, value: number];

function meterDemo(
  id: string,
  title: string,
  blurb: string,
  room: string,
  inside: [number, number],
  outside: [number, number],
  walls: Array<{ id: string; name: string; widthMm: number; heightMm: number }>,
  visits: Array<{ id: string; label: string; date: string }>,
  readings: Array<{
    wall: string;
    visit: string;
    points: Point[];
    method?: MeterMethod;
    scale?: ScaleId;
    material?: MaterialId;
    depthMm?: number | null;
  }>,
  observations: Partial<Observations>,
  notes: string,
): Demo {
  const base = demo(id, title, blurb, room, inside, outside, {}, notes);
  const inv = base.investigation;
  inv.meter.walls = walls.map((w) => ({ ...w, hasPhoto: false }));
  inv.meter.visits = visits;
  let n = 0;
  for (const set of readings) {
    for (const [x, y, value] of set.points) {
      const reading: MeterReading = {
        id: `r${++n}`,
        wallId: set.wall,
        visitId: set.visit,
        xMm: x,
        yMm: y,
        depthMm: set.depthMm ?? null,
        method: set.method ?? 'capacitance',
        scale: set.scale ?? 'relative',
        value,
        material: set.material ?? 'brick',
        instrument: 'Generic non-invasive meter, search mode',
        note: '',
      };
      inv.meter.readings.push(reading);
    }
  }
  inv.meter.observations = { ...inv.meter.observations, ...observations };
  return base;
}

DEMOS.push(
  meterDemo(
    'low-level-readings',
    'A wall with elevated low-level moisture readings',
    'Readings highest at the foot of the wall and falling with height, with a tide mark and salts. The evidence view says what that does and does not show.',
    'Hall',
    [18, 58],
    [7, 84],
    [{ id: 'south', name: 'South wall', widthMm: 4000, heightMm: 2400 }],
    [{ id: 'v1', label: 'First visit', date: '2026-10-05' }],
    [
      {
        wall: 'south',
        visit: 'v1',
        points: [
          [1000, 150, 78],
          [1000, 300, 70],
          [1000, 450, 61],
          [1000, 600, 52],
          [1000, 900, 38],
          [1000, 1200, 30],
          [1000, 1500, 27],
          [2600, 150, 74],
          [2600, 300, 68],
          [2600, 450, 57],
          [2600, 600, 49],
          [2600, 900, 40],
          [2600, 1200, 31],
          [2600, 1500, 26],
        ],
      },
    ],
    { tideMark: true, efflorescence: true },
    'Illustrative example. Non-invasive readings only: nothing here measures the water in the wall.',
  ),
  meterDemo(
    'plumbing-leak',
    'A suspected plumbing leak',
    'One wet place in an otherwise low wall, with a pipe behind it, and it has not fallen between two visits.',
    'Bathroom',
    [21, 62],
    [8, 82],
    [{ id: 'party', name: 'Bathroom wall', widthMm: 3000, heightMm: 2400 }],
    [
      { id: 'v1', label: 'First visit', date: '2026-10-01' },
      { id: 'v2', label: 'Three weeks later', date: '2026-10-22' },
    ],
    [
      {
        wall: 'party',
        visit: 'v1',
        points: [
          [500, 600, 24],
          [500, 1200, 22],
          [1500, 600, 38],
          [1500, 1100, 88],
          [1500, 1600, 41],
          [2500, 600, 23],
          [2500, 1200, 21],
        ],
      },
      {
        wall: 'party',
        visit: 'v2',
        points: [
          [500, 600, 23],
          [500, 1200, 22],
          [1500, 600, 39],
          [1500, 1100, 90],
          [1500, 1600, 42],
          [2500, 600, 22],
          [2500, 1200, 21],
        ],
      },
    ],
    { pipeNearby: true },
    'Illustrative example. A supply pipe runs up the wall at the high place.',
  ),
  meterDemo(
    'rainwater-goods',
    'A wall affected by defective rainwater goods',
    'Readings highest high up on a gable wall under a leaking gutter joint, after wet weather.',
    'Bedroom',
    [19, 60],
    [8, 90],
    [{ id: 'gable', name: 'East gable wall', widthMm: 4500, heightMm: 2400 }],
    [{ id: 'v1', label: 'Wet-weather visit', date: '2026-11-12' }],
    [
      {
        wall: 'gable',
        visit: 'v1',
        points: [
          [3500, 300, 28],
          [3500, 900, 33],
          [3500, 1500, 52],
          [3500, 2100, 84],
          [2200, 300, 26],
          [2200, 900, 29],
          [2200, 1500, 36],
          [2200, 2100, 49],
          [900, 300, 25],
          [900, 900, 27],
          [900, 1500, 30],
          [900, 2100, 38],
        ],
      },
    ],
    { rainwaterDefect: true, wetWeather: true },
    'Illustrative example. The gutter joint above the high readings was seen to drip.',
  ),
  meterDemo(
    'drying-after-leak',
    'A building drying following a repaired leak',
    'The same six places read on three visits after a leak was repaired: the readings fall, which fits drying out.',
    'Kitchen',
    [20, 55],
    [9, 80],
    [{ id: 'kitchen', name: 'Kitchen wall', widthMm: 3000, heightMm: 2400 }],
    [
      { id: 'v1', label: 'Week 0', date: '2026-09-14' },
      { id: 'v2', label: 'Week 3', date: '2026-10-05' },
      { id: 'v3', label: 'Week 6', date: '2026-10-26' },
    ],
    [
      {
        wall: 'kitchen',
        visit: 'v1',
        points: [
          [600, 300, 80],
          [600, 900, 72],
          [600, 1500, 55],
          [1800, 300, 76],
          [1800, 900, 68],
          [1800, 1500, 50],
        ],
      },
      {
        wall: 'kitchen',
        visit: 'v2',
        points: [
          [600, 300, 62],
          [600, 900, 55],
          [600, 1500, 43],
          [1800, 300, 60],
          [1800, 900, 52],
          [1800, 1500, 40],
        ],
      },
      {
        wall: 'kitchen',
        visit: 'v3',
        points: [
          [600, 300, 44],
          [600, 900, 40],
          [600, 1500, 33],
          [1800, 300, 43],
          [1800, 900, 38],
          [1800, 1500, 31],
        ],
      },
    ],
    { recentLeak: true },
    'Illustrative example. A supply pipe was repaired just before the first visit.',
  ),
  meterDemo(
    'inconclusive-moisture',
    'An inconclusive moisture investigation',
    'A few scattered readings, no pattern, and nothing recorded about the building. The tool says what it cannot conclude and what would help.',
    'Hall',
    [19, 52],
    [10, 78],
    [{ id: 'hall', name: 'Hall wall', widthMm: 3000, heightMm: 2400 }],
    [{ id: 'v1', label: 'Single visit', date: '2026-10-19' }],
    [
      {
        wall: 'hall',
        visit: 'v1',
        points: [
          [500, 400, 42],
          [1500, 1700, 55],
          [2300, 800, 38],
          [2800, 1300, 51],
        ],
      },
    ],
    {},
    'Illustrative example. Four readings, no samples, and no observations of the building.',
  ),
);

export const demoById = (id: string): Demo | undefined => DEMOS.find((d) => d.id === id);

// An example with a week of logger readings. They are made up by a formula, so they are the same every time: a cold
// bedroom whose humidity peaks in the early morning, a corner that falls below the dew point on cold mornings, and an
// eight-hour gap in the record.
function loggerDemo(): Demo {
  const base = demo(
    'logger-week',
    'A week of logger readings in a cold bedroom',
    'Seven days of readings every 30 minutes: room humidity peaks in the early morning and a cold corner falls below the dew point then. There is a gap in the record.',
    'Bedroom',
    [17, 68],
    [5, 88],
    {},
    'Illustrative example. The readings are made up by a formula to show what logger data can show.',
  );
  const start = Date.UTC(2026, 10, 2, 0, 0); // 2 November 2026, wall-clock time
  const step = 30 * 60000;
  const count = 7 * 48;
  const make = (fn: (h: number, i: number) => number, round = 10) => {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < count; i++) {
      const t = start + i * step;
      const hour = ((t - start) / 3600000) % 24;
      // An eight-hour gap on the fourth day, in every channel.
      if (t >= start + (3 * 24 + 9) * 3600000 && t < start + (3 * 24 + 17) * 3600000) continue;
      const noise = Math.sin(i * 12.9898) * 0.2;
      pts.push([t, Math.round((fn(hour, i) + noise) * round) / round]);
    }
    return pts;
  };
  const wave = (h: number, peak: number) => Math.sin(((h - peak + 6) / 24) * 2 * Math.PI);
  const inside = make((h) => 17.2 + 2.6 * wave(h, 15));
  const insideRh = make((h) => 63 + 9 * Math.cos(((h - 7) / 24) * 2 * Math.PI));
  const outside = make((h, i) => 5 + 3 * wave(h, 14) + 0.4 * Math.sin(i / 40));
  const outsideRh = make((h) => 87 - 11 * wave(h, 14));
  const corner = make((h) => 17.2 + 2.6 * wave(h, 15) - 5.4);
  const ch = (id: string, label: string, role: Channel['role'], points: Array<[number, number]>): Channel => ({
    id,
    label,
    role,
    points,
  });
  base.investigation.logger = {
    source: 'Example logger data (made up)',
    channels: [
      ch('c1', 'Bedroom temperature', 'insideTemperature', inside),
      ch('c2', 'Bedroom humidity', 'insideHumidity', insideRh),
      ch('c3', 'Outside temperature', 'outsideTemperature', outside),
      ch('c4', 'Outside humidity', 'outsideHumidity', outsideRh),
      { ...ch('c5', 'North-east corner, 1.2 m up', 'surfaceTemperature', corner), surfaceKind: 'externalCorner' },
    ],
  };
  return base;
}
DEMOS.push(loggerDemo());

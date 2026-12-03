/**
 * Educational cross-sections of how moisture gets into and moves in buildings. Each scene is drawn from a few shapes and
 * animated flows, and each has switches for the defects that drive it. They illustrate a mechanism. They are not drawn to
 * scale, they do not calculate how much water moves, and nothing in them is evidence about a particular building: the
 * evidence view says what the readings show.
 */

export type Tone =
  | 'ground'
  | 'masonry'
  | 'plaster'
  | 'finish'
  | 'water'
  | 'defect'
  | 'pipe'
  | 'insul'
  | 'slate'
  | 'steel'
  | 'salt'
  | 'cold'
  | 'timber'
  | 'warn';

export type El =
  | { t: 'rect'; x: number; y: number; w: number; h: number; tone: Tone; label?: string; opacity?: number }
  | { t: 'path'; d: string; tone: Tone; flow?: boolean; width?: number }
  | { t: 'drops'; x: number; y: number; w: number; h: number; n: number; tone?: Tone }
  | {
      t: 'dots';
      x: number;
      y: number;
      w: number;
      h: number;
      n: number;
      dir: 'up' | 'down' | 'left' | 'right';
      tone?: Tone;
    }
  | { t: 'crystals'; x: number; y: number; w: number; n: number }
  | { t: 'text'; x: number; y: number; text: string; anchor?: 'start' | 'middle' | 'end' }
  | { t: 'stain'; x: number; y: number; w: number; h: number; fade?: boolean };

export interface Switch {
  id: string;
  label: string;
  on: boolean;
}

export interface Mechanism {
  id: string;
  title: string;
  /** One line for the picker. */
  blurb: string;
  switches: Switch[];
  scene: (on: Record<string, boolean>) => El[];
  how: string;
  /** What readings and observations are often seen. They describe, and do not diagnose. */
  looksLike: string[];
  cannot: string[];
  next: string[];
  /** The ids (prefixes) of evidence assessments that bear on this mechanism. */
  evidence: string[];
}

const ground = (): El[] => [
  { t: 'rect', x: 0, y: 300, w: 330, h: 160, tone: 'ground' },
  { t: 'text', x: 16, y: 326, text: 'Outside ground' },
];
const wall = (opts: { top?: number; bottom?: number; label?: boolean } = {}): El[] => [
  { t: 'rect', x: 330, y: opts.top ?? 80, w: 100, h: (opts.bottom ?? 380) - (opts.top ?? 80), tone: 'masonry' },
  { t: 'rect', x: 424, y: opts.top ?? 80, w: 6, h: 300 - (opts.top ?? 80), tone: 'plaster' },
  ...(opts.label === false ? [] : [{ t: 'text', x: 380, y: 72, text: 'Wall', anchor: 'middle' } as El]),
];
const floor = (): El[] => [
  { t: 'rect', x: 430, y: 300, w: 370, h: 14, tone: 'finish' },
  { t: 'text', x: 600, y: 292, text: 'Inside', anchor: 'middle' },
];
const dpc = (): El[] => [{ t: 'rect', x: 330, y: 296, w: 100, h: 6, tone: 'defect', label: 'Damp-proof course' }];

export const MECHANISMS: Mechanism[] = [
  {
    id: 'condensation',
    title: 'Surface condensation',
    blurb: 'Warm, humid room air meets a surface colder than its dew point.',
    switches: [{ id: 'cold', label: 'The wall surface is cold', on: true }],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      ...(on.cold ? [{ t: 'rect', x: 418, y: 90, w: 12, h: 210, tone: 'cold', opacity: 0.8 } as El] : []),
      { t: 'dots', x: 450, y: 110, w: 310, h: 180, n: 30, dir: 'left', tone: 'water' },
      ...(on.cold ? [{ t: 'drops', x: 400, y: 120, w: 22, h: 170, n: 9 } as El] : []),
      {
        t: 'text',
        x: 610,
        y: 120,
        text: on.cold ? 'Surface below the dew point: water can form' : 'Warm surface: no condensation',
        anchor: 'middle',
      },
    ],
    how: 'Air holds more water vapour the warmer it is. Where air touches a surface colder than its dew point it is cooled to saturation, and the water it cannot keep can form as droplets. Which surfaces are cold, and how humid the air is, decide where it happens.',
    looksLike: [
      'Water on cold surfaces such as windows, reveals and corners, often worse on cold mornings.',
      'Surface temperatures lower than the dew point of the room air, and a high humidity of the air (see the condensation lab).',
      'Mould staining at cold corners over time.',
    ],
    cannot: [
      'That condensation is the only source of moisture: leaks and other mechanisms can be present at the same time.',
      'How often it happens from one set of readings: that needs conditions logged over days.',
    ],
    next: [
      'Log room temperature and humidity and surface temperatures over several days.',
      'Look for other sources of moisture before settling on one.',
    ],
    evidence: ['surfaceCondensation'],
  },
  {
    id: 'thermalBridge',
    title: 'Thermal bridging',
    blurb: 'A path through the insulation lets heat out, leaving a colder spot inside.',
    switches: [
      { id: 'bridge', label: 'A lintel passes through the insulation', on: true },
      { id: 'humid', label: 'The room air is humid', on: true },
    ],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      { t: 'rect', x: 402, y: 80, w: 22, h: 220, tone: 'insul' },
      ...(on.bridge ? [{ t: 'rect', x: 402, y: 150, w: 22, h: 36, tone: 'steel', label: 'Lintel' } as El] : []),
      { t: 'path', d: 'M470 120 H300', tone: 'warn', flow: true, width: 3 },
      { t: 'path', d: 'M470 260 H300', tone: 'warn', flow: true, width: 3 },
      ...(on.bridge
        ? [
            { t: 'path', d: 'M470 168 H300', tone: 'warn', flow: true, width: 7 } as El,
            { t: 'rect', x: 418, y: 140, w: 12, h: 56, tone: 'cold', opacity: 0.9 } as El,
          ]
        : []),
      ...(on.bridge && on.humid ? [{ t: 'drops', x: 400, y: 150, w: 20, h: 46, n: 4 } as El] : []),
      {
        t: 'text',
        x: 610,
        y: 215,
        text: on.bridge ? 'More heat escapes at the lintel: a colder spot inside' : 'Insulation continuous',
        anchor: 'middle',
      },
    ],
    how: 'Heat travels fastest through the best conductor. Where something conductive, such as a lintel, a beam end or a wall junction, bridges the insulation, the inside surface there is colder than the wall around it, and condensation or mould is more likely at that spot.',
    looksLike: [
      'A cold spot, corner or line on an inside surface compared with the wall around it, in the same air.',
      'A surface temperature factor lower than the wall beside it.',
    ],
    cannot: [
      'That a thermal bridge is present from a cold surface alone: draughts, furniture and the thermal mass of the surface also change it.',
      'Where the insulation is missing, without thermography or opening up.',
    ],
    next: [
      'Compare the spot with the wall beside it on a cold day with steady heating.',
      'Look at junction details, or take a thermographic survey in suitable conditions.',
    ],
    evidence: ['thermalBridging'],
  },
  {
    id: 'penetrating',
    title: 'Penetrating damp',
    blurb: 'Rain gets through the outside face by a defect.',
    switches: [
      { id: 'pointing', label: 'Open or eroded pointing', on: true },
      { id: 'crack', label: 'A crack in the render', on: false },
    ],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      { t: 'drops', x: 200, y: 60, w: 130, h: 240, n: 14, tone: 'water' },
      ...(on.pointing
        ? [
            { t: 'rect', x: 328, y: 186, w: 14, h: 5, tone: 'defect', label: 'Open pointing' } as El,
            { t: 'path', d: 'M332 188 C360 190 392 196 420 206', tone: 'water', flow: true, width: 3 } as El,
            { t: 'stain', x: 410, y: 190, w: 20, h: 70 } as El,
          ]
        : []),
      ...(on.crack
        ? [
            { t: 'rect', x: 328, y: 120, w: 12, h: 4, tone: 'defect', label: 'Crack' } as El,
            { t: 'path', d: 'M332 122 C360 124 392 130 420 140', tone: 'water', flow: true, width: 3 } as El,
            { t: 'stain', x: 410, y: 124, w: 20, h: 60 } as El,
          ]
        : []),
      { t: 'text', x: 600, y: 160, text: 'Water enters at the defect and travels in', anchor: 'middle' },
    ],
    how: 'Wind-driven rain wets the outside face. Through a defect, such as open pointing, a cracked render or a poor sill, water can travel through the wall to the inside, and shows most after wet weather.',
    looksLike: [
      'Readings higher where the wall is exposed to rain, or below a defect, and changing with the weather.',
      'Staining that lines up with a defect on the outside.',
      'A visible defect on the outside face.',
    ],
    cannot: [
      'That the defect you can see is the route: the wet area has to line up with it.',
      'That rain is the only source.',
    ],
    next: [
      'Compare readings in dry spells and after rain.',
      'Inspect the outside face, pointing, render, sills and flashings, and test a defect with water where that is safe.',
    ],
    evidence: ['penetrating'],
  },
  {
    id: 'groundMoisture',
    title: 'Ground moisture and rising damp',
    blurb: 'Water from the ground moves up through porous masonry.',
    switches: [
      { id: 'noDpc', label: 'No damp-proof course, or it has failed', on: true },
      { id: 'salts', label: 'Salts carried up with the water', on: false },
    ],
    scene: (on) => [
      ...ground(),
      { t: 'rect', x: 0, y: 340, w: 330, h: 120, tone: 'water', opacity: 0.35 },
      ...wall(),
      ...floor(),
      ...(on.noDpc ? [] : dpc()),
      { t: 'dots', x: 340, y: on.noDpc ? 190 : 306, w: 80, h: on.noDpc ? 190 : 74, n: 12, dir: 'up', tone: 'water' },
      ...(on.noDpc ? [{ t: 'stain', x: 424, y: 200, w: 8, h: 100 } as El] : []),
      ...(on.salts && on.noDpc ? [{ t: 'crystals', x: 426, y: 196, w: 4, n: 5 } as El] : []),
      {
        t: 'text',
        x: 600,
        y: 200,
        text: on.noDpc ? 'Water rises by capillary action' : 'The damp-proof course stops it',
        anchor: 'middle',
      },
    ],
    how: 'Brick, stone and mortar have fine pores that draw water up from wet ground, like a wick. A damp-proof course is a barrier that stops it. Without one, or where it is bridged or has failed, water can rise a little way, and carry salts that stain and attract moisture.',
    looksLike: [
      'Readings highest at low level and falling with height, with a tide mark or staining.',
      'Salt crystals on the surface.',
    ],
    cannot: [
      'That a low-level pattern in electronic readings is rising damp: salts, leaks, condensation or a wet floor edge can give the same pattern.',
      'How much water the wall holds, from meter readings alone.',
    ],
    next: [
      'Take samples at several heights and depths and test them.',
      'Check the damp-proof course, ground levels and drainage, and test for salts.',
    ],
    evidence: ['groundMoisture'],
  },
  {
    id: 'bridgedDpc',
    title: 'A bridged damp-proof course',
    blurb: 'Something connects the ground to the wall above the damp-proof course.',
    switches: [
      { id: 'bridge', label: 'Ground or render covers the damp-proof course', on: true },
      { id: 'floorUp', label: 'Inside floor above the damp-proof course', on: false },
    ],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      ...dpc(),
      ...(on.bridge
        ? [
            { t: 'rect', x: 300, y: 262, w: 40, h: 38, tone: 'ground' } as El,
            { t: 'path', d: 'M320 290 C336 280 336 262 350 250 L360 220', tone: 'water', flow: true, width: 3 } as El,
          ]
        : []),
      ...(on.floorUp ? [{ t: 'rect', x: 430, y: 280, w: 60, h: 20, tone: 'finish', label: 'Raised floor' } as El] : []),
      {
        t: 'dots',
        x: 346,
        y: on.bridge ? 200 : 310,
        w: 74,
        h: on.bridge ? 90 : 0,
        n: on.bridge ? 8 : 0,
        dir: 'up',
        tone: 'water',
      },
      {
        t: 'text',
        x: 600,
        y: 200,
        text: on.bridge ? 'Water goes around the barrier' : 'The barrier works',
        anchor: 'middle',
      },
    ],
    how: 'A damp-proof course only works if water cannot go round it. Soil, render, paving or a raised floor that covers it gives water a path to the wall above, so a wall with a sound damp-proof course can still be damp at low level.',
    looksLike: [
      'A damp pattern at low level in a wall that has a damp-proof course.',
      'Outside ground, render or paving at or above the damp-proof course.',
    ],
    cannot: [
      'That the bridge is the cause: the wet area has to be shown to line up with it.',
      'That the damp-proof course itself is sound, without testing it.',
    ],
    next: [
      'Check ground and paving levels and any render over the damp-proof course.',
      'Take samples above and below it.',
    ],
    evidence: ['groundMoisture'],
  },
  {
    id: 'rainwaterGoods',
    title: 'Defective rainwater goods',
    blurb: 'A leaking or blocked gutter or downpipe wets the wall below.',
    switches: [
      { id: 'leak', label: 'A leaking joint in the gutter', on: true },
      { id: 'blocked', label: 'The gutter is blocked and overflows', on: false },
    ],
    scene: (on) => [
      ...ground(),
      ...wall({ label: false }),
      ...floor(),
      { t: 'rect', x: 300, y: 80, w: 130, h: 10, tone: 'slate' },
      { t: 'rect', x: 296, y: 90, w: 34, h: 14, tone: on.blocked ? 'defect' : 'steel', label: 'Gutter' },
      ...(on.leak
        ? [
            { t: 'drops', x: 322, y: 106, w: 8, h: 150, n: 6 } as El,
            { t: 'stain', x: 330, y: 110, w: 30, h: 150 } as El,
          ]
        : []),
      ...(on.blocked
        ? [
            { t: 'path', d: 'M320 98 C316 140 322 200 326 260', tone: 'water', flow: true, width: 5 } as El,
            { t: 'stain', x: 330, y: 100, w: 50, h: 190 } as El,
          ]
        : []),
      { t: 'text', x: 600, y: 160, text: 'Water runs down the face below the fault', anchor: 'middle' },
    ],
    how: 'A gutter joint that leaks, a downpipe that is blocked or cracked, or a gutter that overflows, puts concentrated water on the same part of the wall. That area stays wet, shows algae and staining outside, and can be wet inside after rain.',
    looksLike: [
      'A wet area below a gutter joint or downpipe, higher up the wall than ground moisture.',
      'Green staining or damp on the outside face under the fault.',
      'Readings that change with rain.',
    ],
    cannot: [
      'That the fault is the only cause.',
      'That the water has come through the wall at that spot: it can travel.',
    ],
    next: [
      'Inspect the gutter during rain, and clear and repair it.',
      'Repeat readings after the repair, in similar weather.',
    ],
    evidence: ['penetrating'],
  },
  {
    id: 'roofLeak',
    title: 'A roof leak',
    blurb: 'Water gets past the roof covering or a gutter.',
    switches: [
      { id: 'slipped', label: 'A slipped or missing slate', on: true },
      { id: 'gutter', label: 'A blocked, overflowing gutter', on: false },
    ],
    // The picture is the eaves of a pitched slate roof: slates on rafters, a ceiling joist and plasterboard ceiling under
    // loft insulation, a brick wall, and a cast iron gutter. The slate surface runs from about (285, 140) up to (490, 0).
    scene: (on) => [
      { t: 'rect', x: 440, y: 184, w: 360, h: 6, tone: 'finish', label: 'Ceiling' },
      ...(on.slipped
        ? [
            { t: 'rect', x: 370, y: 76, w: 26, h: 8, tone: 'defect', label: 'Slipped slate' } as El,
            { t: 'path', d: 'M384 86 L398 126', tone: 'water', flow: true, width: 3 } as El,
            { t: 'drops', x: 396, y: 128, w: 8, h: 10, n: 3 } as El,
            { t: 'stain', x: 436, y: 186, w: 110, h: 14 } as El,
            { t: 'drops', x: 470, y: 202, w: 10, h: 60, n: 4 } as El,
          ]
        : []),
      ...(on.gutter
        ? [
            { t: 'rect', x: 248, y: 158, w: 40, h: 8, tone: 'defect', label: 'Blocked gutter' } as El,
            { t: 'path', d: 'M262 168 L300 200 L326 250', tone: 'water', flow: true, width: 3 } as El,
            { t: 'stain', x: 326, y: 196, w: 18, h: 90 } as El,
          ]
        : []),
      { t: 'text', x: 620, y: 270, text: 'Water enters above, and shows below', anchor: 'middle' },
    ],
    how: 'Water gets through a gap in the covering or a failed flashing and runs along timbers or masonry before it drips or stains, so the visible damp is often not under the fault. It shows after rain, and in lofts and at ceilings and upper walls.',
    looksLike: [
      'Staining on a ceiling or high on a wall, wet after rain.',
      'Readings highest high up, with a visible defect above.',
    ],
    cannot: [
      'Where the water entered, from where it shows: it can travel a long way.',
      'Whether the leak is still active.',
    ],
    next: ['Inspect the roof, flashings and loft in and after rain.', 'Repeat readings after a repair.'],
    evidence: ['penetrating'],
  },
  {
    id: 'plumbing',
    title: 'A plumbing leak',
    blurb: 'A pipe leaks inside a wall or floor.',
    switches: [
      { id: 'leak', label: 'The pipe is leaking', on: true },
      { id: 'pressure', label: 'Under mains pressure', on: false },
    ],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      { t: 'rect', x: 350, y: 196, w: 70, h: 8, tone: 'pipe', label: 'Pipe' },
      ...(on.leak
        ? [
            { t: 'drops', x: 380, y: 206, w: 10, h: on.pressure ? 90 : 60, n: on.pressure ? 8 : 4 } as El,
            { t: 'stain', x: 356, y: 190, w: 64, h: 90 } as El,
            { t: 'stain', x: 424, y: 190, w: 6, h: 40 } as El,
          ]
        : []),
      { t: 'text', x: 600, y: 190, text: on.leak ? 'One wet place that keeps its value' : 'Dry', anchor: 'middle' },
    ],
    how: 'A leaking joint or pipe wets the material around it and spreads, usually with one wettest place near the leak. Unlike rain or the ground, a leak does not follow the weather, so it stays wet through dry spells until it is repaired.',
    looksLike: [
      'One place much wetter than the rest, with pipes behind it, that does not fall between visits.',
      'A rising water meter reading when nothing is in use.',
    ],
    cannot: [
      'That a pipe is leaking, without testing or inspecting it.',
      'That a high place near a pipe has the same cause as the rest of the wall.',
    ],
    next: [
      'Pressure test or inspect the pipe, and check the meter.',
      'Repeat the readings to see whether the high place keeps its value.',
    ],
    evidence: ['plumbing'],
  },
  {
    id: 'lateral',
    title: 'Lateral moisture from retained ground',
    blurb: 'Wet soil against a wall pushes water sideways through it.',
    switches: [
      { id: 'wet', label: 'The soil is saturated (no drainage)', on: true },
      { id: 'membrane', label: 'A waterproof membrane on the face', on: false },
    ],
    scene: (on) => [
      { t: 'rect', x: 0, y: 160, w: 330, h: 300, tone: 'ground' },
      ...(on.wet ? [{ t: 'rect', x: 0, y: 160, w: 330, h: 300, tone: 'water', opacity: 0.3 } as El] : []),
      ...wall({ top: 120, bottom: 400 }),
      { t: 'rect', x: 430, y: 300, w: 370, h: 14, tone: 'finish' },
      ...(on.membrane ? [{ t: 'rect', x: 326, y: 160, w: 5, h: 240, tone: 'defect', label: 'Membrane' } as El] : []),
      ...(on.wet && !on.membrane
        ? [
            { t: 'path', d: 'M300 220 H430', tone: 'water', flow: true, width: 4 } as El,
            { t: 'path', d: 'M300 280 H430', tone: 'water', flow: true, width: 4 } as El,
            { t: 'stain', x: 410, y: 170, w: 20, h: 130 } as El,
          ]
        : []),
      { t: 'text', x: 600, y: 200, text: 'Water moves sideways through the wall', anchor: 'middle' },
    ],
    how: 'Where ground is built up against a wall, wet soil presses water into the wall from the side. Water moves through porous masonry from the wet side to the dry side, and shows on the inside face as damp, staining or salts below ground level.',
    looksLike: [
      'Damp across the whole height of a wall that is against retained ground.',
      'Readings that rise after wet weather and high ground water.',
    ],
    cannot: ['How much water reaches the wall.', 'Whether the wall is protected, without checking how it was built.'],
    next: [
      'Find out how the wall is protected and drained.',
      'Check outside ground levels, drainage and anything that sends water towards the wall.',
    ],
    evidence: ['belowGround'],
  },
  {
    id: 'basement',
    title: 'Basement moisture',
    blurb: 'Ground water presses on a wall and floor below ground.',
    switches: [
      { id: 'tanking', label: 'Waterproof tanking', on: false },
      { id: 'drain', label: 'A land drain lowers the water level', on: false },
    ],
    scene: (on) => [
      // The picture is soil against a thick brick wall, cropped above and below, with the floor slab at about y 352.
      { t: 'rect', x: 0, y: on.drain ? 380 : 220, w: 330, h: on.drain ? 80 : 240, tone: 'water', opacity: 0.35 },
      { t: 'rect', x: 440, y: 352, w: 360, h: 58, tone: 'finish', label: 'Floor slab' },
      { t: 'text', x: 620, y: 250, text: 'Basement', anchor: 'middle' },
      ...(on.drain ? [{ t: 'rect', x: 270, y: 396, w: 34, h: 12, tone: 'pipe', label: 'Drain' } as El] : []),
      ...(on.tanking ? [{ t: 'rect', x: 424, y: 0, w: 6, h: 352, tone: 'defect', label: 'Tanking' } as El] : []),
      ...(on.tanking
        ? []
        : [
            { t: 'path', d: 'M310 300 H430', tone: 'water', flow: true, width: 4 } as El,
            { t: 'path', d: 'M310 360 H430', tone: 'water', flow: true, width: 4 } as El,
            { t: 'dots', x: 440, y: 300, w: 40, h: 52, n: 5, dir: 'up', tone: 'water' } as El,
          ]),
    ],
    how: 'Below ground a wall and floor sit in damp soil, and where the water table is high they carry water pressure. Without tanking or drainage, water moves through the wall and up through the floor, and it is worse after wet seasons.',
    looksLike: [
      'Damp at all levels of a below-ground wall and at the floor edges.',
      'Readings that vary with the season and ground water.',
    ],
    cannot: [
      'How much water is in the ground, or how the basement was built.',
      'Whether tanking has failed, without opening it up.',
    ],
    next: ['Find out how the basement is waterproofed and drained.', 'Monitor over a wet season.'],
    evidence: ['belowGround'],
  },
  {
    id: 'salts',
    title: 'Hygroscopic salts',
    blurb: 'Salts in the wall take moisture from the air and keep it damp.',
    switches: [
      { id: 'humid', label: 'A humid day', on: true },
      { id: 'salts', label: 'Salts are present in the plaster', on: true },
    ],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      { t: 'dots', x: 450, y: 110, w: 100, h: 180, n: on.humid ? 14 : 4, dir: 'left', tone: 'water' },
      ...(on.salts
        ? [
            { t: 'crystals', x: 426, y: 130, w: 3, n: 10 } as El,
            { t: 'stain', x: 420, y: 130, w: 10, h: 150, fade: true } as El,
          ]
        : []),
      {
        t: 'text',
        x: 620,
        y: 130,
        text: on.salts
          ? on.humid
            ? 'Salts take up water from the air'
            : 'Drier air: less water taken up'
          : 'No salts: nothing to attract it',
        anchor: 'middle',
      },
    ],
    how: 'Many salts, left behind where water has evaporated, take up water vapour from humid air and become damp. A wall with salts can read wet on humid days and drier on dry ones, even when no new water is entering. Salts also raise electrical meter readings.',
    looksLike: [
      'Electrical readings that are high where a measured sample is not, and that vary with the humidity of the air.',
      'Crystals or powdery deposits, and a damp patch that comes and goes.',
    ],
    cannot: [
      'How much salt is present, or which salts, without a laboratory test.',
      'That salts are the only reason for the readings.',
    ],
    next: ['Take samples for a salt analysis and a moisture content.', 'Compare readings on dry and humid days.'],
    evidence: ['salts'],
  },
  {
    id: 'interstitial',
    title: 'Interstitial condensation',
    blurb: 'Water vapour condenses inside the wall, in its layers.',
    switches: [{ id: 'barrier', label: 'A vapour barrier on the warm side', on: false }],
    scene: (on) => [
      ...ground(),
      { t: 'rect', x: 330, y: 80, w: 30, h: 220, tone: 'masonry' },
      { t: 'rect', x: 360, y: 80, w: 44, h: 220, tone: 'insul' },
      { t: 'rect', x: 404, y: 80, w: 26, h: 220, tone: 'plaster' },
      { t: 'text', x: 322, y: 100, text: 'Outer leaf', anchor: 'end' },
      { t: 'text', x: 382, y: 66, text: 'Insulation', anchor: 'middle' },
      { t: 'text', x: 436, y: 100, text: 'Inner finish', anchor: 'start' },
      ...(on.barrier
        ? [
            { t: 'rect', x: 402, y: 80, w: 3, h: 220, tone: 'defect' } as El,
            { t: 'text', x: 436, y: 120, text: 'Vapour barrier', anchor: 'start' } as El,
          ]
        : []),
      ...floor(),
      { t: 'dots', x: 440, y: 110, w: 90, h: 170, n: 12, dir: 'left', tone: 'water' },
      ...(on.barrier
        ? []
        : [
            { t: 'dots', x: 360, y: 110, w: 70, h: 170, n: 8, dir: 'left', tone: 'water' } as El,
            { t: 'drops', x: 340, y: 130, w: 18, h: 130, n: 6 } as El,
            { t: 'stain', x: 336, y: 120, w: 20, h: 150 } as El,
          ]),
      {
        t: 'text',
        x: 620,
        y: 165,
        text: on.barrier ? 'The barrier stops vapour entering the wall' : 'Vapour cools in the wall and condenses',
        anchor: 'middle',
      },
    ],
    how: 'Water vapour moves outwards through a wall as it cools. If it reaches a layer colder than its dew point, for example the cold side of the insulation, it can condense inside the wall where it cannot be seen. Whether it does depends on the layers, their resistance to vapour, and the conditions through the year.',
    looksLike: ['Damp or rot in a wall with no leak, no visible surface condensation and a tight inner finish.'],
    cannot: [
      'Whether it is happening, from a surface reading: it needs the build-up and a calculation (BS EN ISO 13788, or BS EN 15026 for a dynamic method).',
    ],
    next: [
      'Record the make-up of the wall and work through the calculation.',
      'Open up a small area if a defect is suspected.',
    ],
    evidence: ['interstitial'],
  },
  {
    id: 'construction',
    title: 'Construction moisture',
    blurb: 'Water built into new work is released as it dries.',
    switches: [{ id: 'sealed', label: 'A floor finish is laid before the screed is dry', on: false }],
    scene: (on) => [
      ...ground(),
      ...wall(),
      // The ground under the new floor and under the wall, so the section has no gap beneath it.
      { t: 'rect', x: 430, y: 314, w: 370, h: 146, tone: 'ground' },
      { t: 'rect', x: 330, y: 380, w: 100, h: 80, tone: 'ground' },
      { t: 'rect', x: 430, y: 280, w: 370, h: 34, tone: 'plaster', label: 'New screed' },
      { t: 'rect', x: 430, y: 272, w: 370, h: 8, tone: 'finish', label: on.sealed ? 'Floor finish' : '' },
      {
        t: 'dots',
        x: 450,
        y: on.sealed ? 276 : 140,
        w: 330,
        h: on.sealed ? 6 : 140,
        n: on.sealed ? 3 : 16,
        dir: 'up',
        tone: 'water',
      },
      ...(on.sealed ? [{ t: 'stain', x: 450, y: 274, w: 320, h: 8 } as El] : []),
      {
        t: 'text',
        x: 620,
        y: 130,
        text: on.sealed ? 'The water is trapped under the finish' : 'Drying out into the room',
        anchor: 'middle',
      },
    ],
    how: 'New masonry, plaster and screeds hold a lot of mixing water, and it takes weeks or months to leave. The time depends on the thickness, the material and how well the room is ventilated and heated. A finish laid too soon traps the water, and it can lift it or grow mould.',
    looksLike: ['High readings in new work that fall over visits.', 'A recent build, plastering or screeding.'],
    cannot: ['When it will finish drying: that is not calculated here.', 'That nothing else is adding moisture.'],
    next: [
      'Repeat the same readings in similar conditions over weeks.',
      'Test a screed with in-situ relative humidity before a finish goes on.',
    ],
    evidence: ['residual'],
  },
  {
    id: 'trapped',
    title: 'Trapped moisture',
    blurb: 'An impermeable layer holds water in.',
    switches: [{ id: 'breathable', label: 'A breathable finish instead', on: false }],
    scene: (on) => [
      ...ground(),
      ...wall({ label: false }),
      ...floor(),
      {
        t: 'rect',
        x: 326,
        y: 80,
        w: 6,
        h: 220,
        tone: on.breathable ? 'plaster' : 'defect',
      },
      { t: 'text', x: 320, y: 100, text: on.breathable ? 'Lime render' : 'Cement render', anchor: 'end' },
      {
        t: 'rect',
        x: 428,
        y: 80,
        w: 4,
        h: 220,
        tone: on.breathable ? 'plaster' : 'defect',
      },
      { t: 'text', x: 438, y: 100, text: on.breathable ? 'Breathable paint' : 'Vinyl finish', anchor: 'start' },
      {
        t: 'dots',
        x: 340,
        y: 120,
        w: 80,
        h: 160,
        n: on.breathable ? 5 : 12,
        dir: on.breathable ? 'left' : 'up',
        tone: 'water',
      },
      ...(on.breathable ? [] : [{ t: 'stain', x: 340, y: 120, w: 80, h: 150 } as El]),
      {
        t: 'text',
        x: 620,
        y: 140,
        text: on.breathable ? 'Moisture can leave through the face' : 'Moisture cannot leave either face',
        anchor: 'middle',
      },
    ],
    how: 'A dense cement render, a tanking coat or a vinyl finish stops moisture leaving the wall. Water that got in by any route stays, and keeps the wall wet behind a face that looks dry. Replacing it with something breathable lets the wall dry, if the source has been stopped.',
    looksLike: [
      'A wall that reads wet at depth but looks dry on the surface.',
      'Blown render or a finish lifting off.',
    ],
    cannot: ['Where the water came from, which has to be found separately.'],
    next: ['Check the finish for cracks, and stop the source.', 'Compare surface and depth readings.'],
    evidence: ['interstitial'],
  },
  {
    id: 'subfloor',
    title: 'Subfloor moisture',
    blurb: 'Damp ground under a floor wets the timber or slab.',
    switches: [
      { id: 'blocked', label: 'The airbricks are blocked', on: true },
      { id: 'noMembrane', label: 'No damp-proof membrane', on: true },
    ],
    // The picture is a suspended timber floor in section: floorboards on a joist, a ventilated void from about y 262 to 332,
    // a thin concrete oversite under it, and an airbrick through the wall at about y 296, above the outside ground.
    scene: (on) => [
      { t: 'rect', x: 436, y: 192, w: 364, h: 10, tone: 'finish', label: 'Floorboards' },
      {
        t: 'rect',
        x: 336,
        y: 296,
        w: 24,
        h: 16,
        tone: on.blocked ? 'defect' : 'insul',
        label: on.blocked ? 'Blocked airbrick' : 'Open airbrick',
      },
      ...(on.noMembrane ? [{ t: 'dots', x: 484, y: 270, w: 300, h: 62, n: 12, dir: 'up', tone: 'water' } as El] : []),
      ...(!on.blocked ? [{ t: 'path', d: 'M300 304 H790', tone: 'insul', flow: true, width: 3 } as El] : []),
      ...(on.blocked && on.noMembrane ? [{ t: 'stain', x: 480, y: 244, w: 300, h: 18 } as El] : []),
      {
        t: 'text',
        x: 620,
        y: 130,
        text:
          on.blocked && on.noMembrane ? 'Damp air and no airflow: timber stays wet' : 'Airflow carries the damp away',
        anchor: 'middle',
      },
    ],
    how: 'Ground under a suspended floor gives off moisture. Airbricks let air through the void to carry it away. Where they are blocked, or the ground has no covering, the air in the void stays humid and floor timbers can take up moisture and decay.',
    looksLike: [
      'Timber moisture content above its balance with the air, and a musty smell.',
      'Blocked airbricks, raised ground outside, or bare soil in the void.',
    ],
    cannot: ['The condition of timber, from meter readings alone: it needs inspecting.'],
    next: [
      'Inspect the void and clear or add ventilation.',
      'Check timber moisture content with a calibrated meter, and compare it with its balance with the air.',
    ],
    evidence: [],
  },
  {
    id: 'residual',
    title: 'Residual moisture after a repair',
    blurb: 'A wall that was wet is still drying out after the leak was stopped.',
    switches: [{ id: 'vent', label: 'Heating and ventilation help it dry', on: true }],
    scene: (on) => [
      ...ground(),
      ...wall(),
      ...floor(),
      { t: 'stain', x: 350, y: 150, w: 76, h: 140, fade: true },
      { t: 'dots', x: 440, y: 150, w: 60, h: 130, n: on.vent ? 10 : 4, dir: 'right', tone: 'water' },
      {
        t: 'text',
        x: 620,
        y: 150,
        text: on.vent
          ? 'Drying out into the room, and the readings fall'
          : 'Drying slowly, and the readings fall slowly',
        anchor: 'middle',
      },
    ],
    how: 'After a leak is repaired the wall still holds water, and it leaves slowly into the room by evaporation. Readings at the same places fall over visits, quicker with warmth and ventilation. If they do not fall, a source may still be adding water.',
    looksLike: ['Readings at the same places falling across visits.', 'A recent repair, with no new wetting.'],
    cannot: ['How long drying will take.', 'That nothing else is adding moisture.'],
    next: ['Repeat the same readings at the same places over weeks, with the same instrument and mode.'],
    evidence: ['residual'],
  },
];

export const mechanismById = (id: string): Mechanism | undefined => MECHANISMS.find((m) => m.id === id);

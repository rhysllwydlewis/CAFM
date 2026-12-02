import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The public Building Moisture Visualiser (docs/building-moisture-visualiser.md). Each screen is a snapshot of the built
// page with an example investigation loaded ("A cold bedroom with high humidity", illustrative data): the markup from
// mockups/fragments/moisture, styled by the page's own stylesheet so the mockup cannot drift from it. The moving parts
// (particles, droplets, arrows) are drawn in their resting state. The page was built to the owner's brief and this
// mockup records it; change the page and refresh the fragments together.
const here = path.dirname(fileURLToPath(import.meta.url));
const stylesheet = fs.readFileSync(
  path.join(here, '../../../apps/web/app/(marketing)/tools/building-moisture-visualiser/tool.module.css'),
  'utf8',
);
const fragmentHtml = (name) => fs.readFileSync(path.join(here, '../fragments/moisture', `${name}.html`), 'utf8');

// The page's styles are CSS modules, so their class names cannot collide with the design system's. Here they are plain
// names beside the design system's own styles (a .badge, a .callout, a .metrics), so each is given an "mm-" prefix, in
// the markup and in the stylesheet together. The design system's own classes (btn, primary, danger, lg) are left alone.
const GLOBAL = new Set(['btn', 'primary', 'danger', 'lg']);
const owned = new Set([...stylesheet.matchAll(/(?<![\w)\d])\.([A-Za-z][\w-]*)/g)].map((m) => m[1]).filter((n) => !GLOBAL.has(n)));
const prefixCss = stylesheet.replace(/(?<![\w)\d])\.([A-Za-z][\w-]*)/g, (all, n) => (owned.has(n) ? `.mm-${n}` : all));
const prefixHtml = (html) =>
  html.replace(/\bclass="([^"]*)"/g, (all, list) => `class="${list.split(/\s+/).map((n) => (owned.has(n) ? `mm-${n}` : n)).join(' ')}"`);
// A mockup is a still: animations are switched off so the picture is its finished state, not a frame of a fade.
const css = `<style>${prefixCss}\n.mm-simple *, .mm-simple { animation: none !important; }</style>`;
const fragment = (name) => prefixHtml(fragmentHtml(name));
const page = (name) => `${css}<div class="mm-page"><div class="mm-toolWrap" style="padding-top:24px">${fragment(name)}</div></div>`;

const group = 'Public tools: Building Moisture Visualiser';

export default [
  {
    id: 'tools-01-moisture-room',
    group,
    title: 'Room and surfaces',
    desc: 'The room cross-section with every surface coloured by its calculated surface humidity, the readings on the left, and the selected surface explained: surface humidity, margin to the dew point, the coldest it can be, the most humid the room can be, and the temperature factor.',
    viewport: 'tablet',
    html: page('room'),
  },
  {
    id: 'tools-02-moisture-condensation',
    group,
    title: 'Condensation lab',
    desc: 'Air cooling towards a cold surface in bands, each with its relative humidity, beside the saturation curve with the air, its dew point and the surface marked. Three sliders; the readout says what the calculation shows.',
    viewport: 'tablet',
    html: page('condensation'),
  },
  {
    id: 'tools-03-moisture-humidity',
    group,
    title: 'Relative humidity against the water in the air',
    desc: 'Jars for outside air, inside air and outside air warmed, drawn on one scale: the outline is the most the air could hold, the fill is the water it holds. Warming the outside air with no water added lowers its relative humidity and keeps its humidity ratio.',
    viewport: 'tablet',
    html: page('humidity'),
  },
  {
    id: 'tools-04-moisture-whatif',
    group,
    title: 'What if conditions changed',
    desc: 'The measured conditions stay as the baseline. Sliders change the room air and, separately, each surface; tables compare measured and scenario air and each surface, and sentences are written for a client. Marked as a scenario, not a prediction.',
    viewport: 'tablet',
    html: page('whatif'),
  },
  {
    id: 'tools-05-moisture-chart',
    group,
    title: 'Psychrometric chart',
    desc: 'Relative humidity curves with the saturation curve, the inside and outside air as selectable points with their dew points, and the properties of the selected point. A simple view and an engineering view with wet-bulb and enthalpy lines.',
    viewport: 'tablet',
    html: page('chart'),
  },
  {
    id: 'tools-06-moisture-evidence',
    group,
    title: 'What the evidence shows',
    desc: 'Each possible explanation with its status, what supports it, what weighs against it, what cannot be concluded and what would help. No percentages.',
    viewport: 'tablet',
    html: page('evidence'),
  },
  {
    id: 'tools-07-moisture-presentation',
    group,
    title: 'Client presentation',
    desc: 'The full-screen presentation for a client, on a landscape tablet: what is happening at the surfaces, with the room coloured by surface humidity and each surface in plain words. Six steps built from the readings.',
    viewport: 'tablet',
    html: `${css}${fragment('presentation')}`,
  },
  {
    id: 'tools-08-moisture-meter',
    group,
    title: 'Moisture meter readings',
    desc: 'Walls and visits, a form for a reading with its method, scale and material (a scale only offers what the method gives), each reading with what it can and cannot mean, and a checklist of observations that are yes, no or not known.',
    viewport: 'tablet',
    html: page('meter'),
  },
  {
    id: 'tools-09-moisture-wall-map',
    group,
    title: 'Wall moisture map',
    desc: 'A wall elevation with measured readings as solid circles and an estimate between them as faint hatched colour that is marked as an estimate, a vertical and a horizontal profile, a comparison between visits and a photograph of the wall behind the readings.',
    viewport: 'tablet',
    html: page('wall'),
  },
  {
    id: 'tools-10-moisture-mechanisms',
    group,
    title: 'How moisture gets into buildings',
    desc: 'Sixteen mechanisms as animated cross-sections with switches for the defects behind them, what is often seen, what cannot be concluded and what would help, and a separate panel for what the entered readings say about that mechanism.',
    viewport: 'tablet',
    html: page('mechanisms'),
  },
  {
    id: 'tools-11-moisture-evidence-meter',
    group,
    title: 'Evidence from meter readings',
    desc: 'Ground-related moisture and hygroscopic salts as possible mechanisms for a low-level pattern with a tide mark and salts, with what supports each, what cannot be concluded (rising damp is not diagnosed from electronic readings alone) and what would help.',
    viewport: 'tablet',
    html: page('evidence-meter'),
  },
  {
    id: 'tools-12-moisture-logger',
    group,
    title: 'Logger data over time',
    desc: 'A week of readings from a temperature and humidity logger: what the record shows in sentences (gaps, time at a humidity level, time a recorded surface was at or below the dew point), a player that steps the room view through the record, and charts of temperature, humidity, water in the air and surface humidity with gaps hatched and lines that stop at them. Nothing is estimated across a gap; a surface appears only when a surface was recorded.',
    viewport: 'tablet',
    html: page('logger'),
  },
  {
    id: 'tools-13-moisture-simple-warm',
    group,
    title: 'Simple view: warm air holds more',
    desc: 'The view the page opens on. A switch at the top chooses Simple or Full tool. Each step is one animated picture, a heading and one short line, and the steps move on by themselves with Back, Next, Pause and step markers. This step shows the same water in a jar that grows as the air warms, with the percentage falling; with reduced motion two still jars are shown. Every picture is labelled as an illustration.',
    viewport: 'tablet',
    html: page('simple-warm'),
  },
  {
    id: 'tools-14-moisture-simple-cooling',
    group,
    title: 'Simple view: cool it and it lets go',
    desc: 'Room air cooling band by band to its dew point, with its humidity climbing to 100 %, and water forming on a colder surface. The numbers are the engine\'s, for made-up readings.',
    viewport: 'tablet',
    html: page('simple-cooling'),
  },
  {
    id: 'tools-15-moisture-simple-room',
    group,
    title: 'Simple view: cold spots go first',
    desc: 'The full tool\'s room cross-section with made-up readings, its caption text left out: the cold corner and window reveal are below the dew point and the warm surfaces are not.',
    viewport: 'tablet',
    html: page('simple-room'),
  },
  {
    id: 'tools-16-moisture-simple-end',
    group,
    title: 'Simple view: now try it',
    desc: 'The last step offers the full tool or an example to start from. The Simple and Full tool switch stays at the top, and the choice is remembered in the browser.',
    viewport: 'tablet',
    html: page('simple-end'),
  },
];

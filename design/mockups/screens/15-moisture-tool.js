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
const css = `<style>${prefixCss}</style>`;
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
];

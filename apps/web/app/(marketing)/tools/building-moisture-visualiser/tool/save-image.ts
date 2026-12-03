/**
 * Saves the pictures on screen as one PNG. Each SVG is copied with the styles the browser worked out for it (the page's
 * colours come from CSS variables, which a stand-alone SVG cannot see), drawn onto a canvas and written out. Nothing
 * leaves the browser. Things that move (molecules, droplets) are drawn where they happen to be; a droplet marked data-rest
 * is drawn in full, because it spends part of its cycle invisible and the image should not depend on the moment it is taken.
 * Painted pictures and textures are put inside the SVG as data, because an image drawn from a data URL loads no files.
 */

const PROPERTIES = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'paint-order',
  'color',
  'stop-color',
  'stop-opacity',
  'mix-blend-mode',
  // Points are placed with a CSS transform, so without these they would all sit at the corner.
  'transform',
  'transform-origin',
  'transform-box',
  'clip-path',
  'filter',
  'visibility',
];

function inlineStyles(source: Element, copy: Element) {
  const computed = getComputedStyle(source);
  if (computed.display === 'none') {
    copy.remove();
    return;
  }
  const style = PROPERTIES.map((p) => `${p}:${computed.getPropertyValue(p)}`).join(';');
  copy.setAttribute('style', source.hasAttribute('data-rest') ? `${style};opacity:1;transform:none` : style);
  // Animations would be frozen mid-way, so take them off.
  copy.removeAttribute('class');
  const a = Array.from(source.children);
  const b = Array.from(copy.children);
  a.forEach((child, i) => {
    if (b[i]) inlineStyles(child, b[i]!);
  });
}

function backgroundOf(el: Element): string {
  let node: Element | null = el;
  while (node) {
    const c = getComputedStyle(node).backgroundColor;
    if (c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)') return c;
    node = node.parentElement;
  }
  return '#ffffff';
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The picture could not be drawn.'));
    img.src = url;
  });
}

export interface ImageOptions {
  /** Shown above the pictures. */
  heading: string;
  /** Shown below them. */
  footer: string;
}

/** The SVGs in a container that are marked to be saved, in page order. */
export function savableSvgs(root: Element): SVGSVGElement[] {
  return Array.from(root.querySelectorAll<SVGSVGElement>('svg[data-image]'));
}

interface LegendEntry {
  text: string;
  sample: HTMLImageElement | null;
  swatch: { background: string; border: string } | null;
}

interface Item {
  img: HTMLImageElement;
  width: number;
  height: number;
  title: string;
  legend: LegendEntry[];
  /** Sentences that explain the colours, from the page's own captions. */
  notes: string[];
}

const dataUrls = new Map<string, Promise<string | null>>();

/** A file of this site as a data URL, kept for next time. A picture drawn from a data URL cannot load files of its own. */
function asDataUrl(path: string): Promise<string | null> {
  let found = dataUrls.get(path);
  if (!found) {
    found = fetch(path)
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) =>
        blob
          ? new Promise<string | null>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(blob);
            })
          : null,
      )
      .catch(() => null);
    dataUrls.set(path, found);
  }
  return found;
}

/** Paintings and textures in a picture are files of this site. They are put inside it, so the saved image has them. */
async function inlineImages(copy: SVGSVGElement) {
  const images = Array.from(copy.querySelectorAll('image')).filter((el) => {
    const href = el.getAttribute('href') ?? '';
    return href.startsWith('/') && !href.startsWith('//');
  });
  await Promise.all(
    images.map(async (el) => {
      const url = await asDataUrl(el.getAttribute('href')!);
      if (url) el.setAttribute('href', url);
      else el.remove();
    }),
  );
}

async function svgImage(svg: SVGSVGElement, width: number, height: number): Promise<HTMLImageElement> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  inlineStyles(svg, copy);
  await inlineImages(copy);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  copy.removeAttribute('role');
  const text = new XMLSerializer().serializeToString(copy);
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`);
}

/** The key under a chart: a picture of each line or a swatch, with its words. Without it the colours mean nothing. */
async function legendOf(svg: SVGSVGElement): Promise<LegendEntry[]> {
  const list = svg.closest('figure')?.querySelector('ul');
  if (!list) return [];
  return Promise.all(
    Array.from(list.querySelectorAll('li')).map(async (li) => {
      const sample = li.querySelector('svg');
      const swatch = li.querySelector('span');
      const box = sample?.getBoundingClientRect();
      const style = swatch ? getComputedStyle(swatch) : null;
      return {
        text: (li.textContent ?? '').replace(/\s+/g, ' ').trim(),
        sample: sample ? await svgImage(sample as SVGSVGElement, box?.width || 30, box?.height || 10) : null,
        swatch: style ? { background: style.backgroundColor, border: style.borderTopColor } : null,
      };
    }),
  );
}

/** The captions a picture points to with data-image-notes, as plain text. */
function notesOf(svg: SVGSVGElement): string[] {
  return (svg.getAttribute('data-image-notes') ?? '')
    .split(' ')
    .map((id) => {
      const el = document.getElementById(id);
      // innerText keeps the break between separate lines of a caption; textContent would run them together.
      return (el?.innerText ?? el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean);
}

/** Breaks text into lines no wider than the width, for the canvas. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function svgsToPng(svgs: SVGSVGElement[], options: ImageOptions): Promise<Blob> {
  if (svgs.length === 0) throw new Error('There is no picture to save.');
  const WIDTH = 1000;
  const PAD = 28;
  const TITLE = 26;
  const GAP = 22;
  const LEGEND_ROW = 22;
  const scale = 2;
  const inner = WIDTH - PAD * 2;
  const background = backgroundOf(svgs[0]!);
  const ink = getComputedStyle(svgs[0]!.parentElement ?? document.body).color;

  const items: Item[] = await Promise.all(
    svgs.map(async (svg) => {
      const vb = svg.viewBox.baseVal;
      const w = vb && vb.width ? vb.width : svg.getBoundingClientRect().width;
      const h = vb && vb.height ? vb.height : svg.getBoundingClientRect().height;
      // Small pictures (a jar) are drawn at a modest size and sit side by side; wide ones fill the row.
      const width = Math.min(inner, Math.round(w * 2));
      const height = Math.round((width * h) / w);
      return {
        img: await svgImage(svg, width, height),
        width,
        height,
        title: svg.getAttribute('data-image') ?? '',
        legend: await legendOf(svg),
        notes: notesOf(svg),
      };
    }),
  );

  // Lay the pictures out in rows, left to right.
  const rows: Item[][] = [];
  let used = 0;
  for (const item of items) {
    if (rows.length === 0 || used + item.width > inner) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1]!.push(item);
    used += item.width + GAP;
  }

  const NOTE_LINE = 18;
  const legendHeight = (item: Item, ctx: CanvasRenderingContext2D) => {
    let height = 0;
    if (item.legend.length > 0) {
      let x = 0;
      let lines = 1;
      for (const e of item.legend) {
        const w = 40 + ctx.measureText(e.text).width + 18;
        if (x + w > item.width) {
          lines += 1;
          x = 0;
        }
        x += w;
      }
      height += lines * LEGEND_ROW + 4;
    }
    for (const note of item.notes) height += wrapText(ctx, note, item.width).length * NOTE_LINE + 6;
    return height + (item.notes.length > 0 && item.legend.length === 0 ? 14 : 0);
  };

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('This browser cannot make an image.');
  measure.font = '13px system-ui, sans-serif';
  const rowHeights = rows.map((row) => Math.max(...row.map((i) => TITLE + i.height + legendHeight(i, measure))) + GAP);
  const HEAD = 44;
  const FOOT = 40;
  const total = HEAD + rowHeights.reduce((a, b) => a + b, 0) + FOOT;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = total * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot make an image.');
  ctx.scale(scale, scale);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, total);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(options.heading, PAD, 32, inner);
  let y = HEAD;
  rows.forEach((row, r) => {
    let x = PAD;
    for (const item of row) {
      ctx.fillStyle = ink;
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText(item.title, x, y + 16, item.width);
      ctx.drawImage(item.img, x, y + TITLE, item.width, item.height);
      let lx = 0;
      let ly = y + TITLE + item.height + 18;
      ctx.font = '13px system-ui, sans-serif';
      for (const e of item.legend) {
        const w = 40 + ctx.measureText(e.text).width + 18;
        if (lx + w > item.width) {
          lx = 0;
          ly += LEGEND_ROW;
        }
        if (e.sample) ctx.drawImage(e.sample, x + lx, ly - 9, 30, 10);
        else if (e.swatch) {
          const solid = e.swatch.background !== 'rgba(0, 0, 0, 0)' && e.swatch.background !== 'transparent';
          ctx.save();
          ctx.beginPath();
          ctx.rect(x + lx, ly - 11, 24, 12);
          ctx.clip();
          if (solid) {
            ctx.fillStyle = e.swatch.background;
            ctx.globalAlpha = 0.5;
            ctx.fillRect(x + lx, ly - 11, 24, 12);
          } else {
            // A hatched swatch has no fill colour of its own, so draw the hatching.
            ctx.strokeStyle = e.swatch.border;
            for (let k = -12; k < 24; k += 5) {
              ctx.beginPath();
              ctx.moveTo(x + lx + k, ly + 1);
              ctx.lineTo(x + lx + k + 12, ly - 11);
              ctx.stroke();
            }
          }
          ctx.restore();
          ctx.strokeStyle = e.swatch.border;
          ctx.strokeRect(x + lx, ly - 11, 24, 12);
        }
        ctx.fillStyle = ink;
        ctx.globalAlpha = 0.85;
        ctx.fillText(e.text, x + lx + 36, ly);
        ctx.globalAlpha = 1;
        lx += w;
      }
      // The page's own captions, so the colours and shading are explained in the image too.
      let ny = item.legend.length > 0 ? ly + LEGEND_ROW : ly;
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.85;
      for (const note of item.notes) {
        for (const line of wrapText(ctx, note, item.width)) {
          ctx.fillText(line, x, ny);
          ny += NOTE_LINE;
        }
        ny += 6;
      }
      ctx.globalAlpha = 1;
      x += item.width + GAP;
    }
    y += rowHeights[r]!;
  });
  ctx.fillStyle = ink;
  ctx.font = '13px system-ui, sans-serif';
  ctx.globalAlpha = 0.75;
  ctx.fillText(options.footer, PAD, total - 16, inner);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be made.'))), 'image/png'),
  );
}

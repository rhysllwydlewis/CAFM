/**
 * A small PDF writer for the reports. It uses the built-in Helvetica fonts (so no font is embedded and nothing is
 * fetched), A4 pages, wrapped text, tables, boxed notes, simple line charts and JPEG photographs. It runs in the
 * browser and in Node, and has no dependencies.
 *
 * It is deliberately small: it lays out one column of blocks from the top of each page and starts a new page when the
 * next block does not fit. Text is written in WinAnsi, so characters outside it are replaced with a plain equivalent
 * rather than dropped.
 */

declare function atob(data: string): string;

export type FontName = 'regular' | 'bold' | 'italic';

/** Helvetica advance widths, 1000 units to the em, for the printable ASCII range 32 to 126. */
const REGULAR_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
];
const BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611,
  556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389,
  280, 389, 584,
];

/** Characters outside ASCII that WinAnsi has, by Unicode code point, with their byte and their width in regular and bold. */
const WINANSI: Record<number, [number, number, number]> = {
  0x2018: [0x91, 222, 278],
  0x2019: [0x92, 222, 278],
  0x201c: [0x93, 333, 500],
  0x201d: [0x94, 333, 500],
  0x2013: [0x96, 556, 556],
  0x2014: [0x97, 1000, 1000],
  0x2022: [0x95, 350, 350],
  0x2026: [0x85, 1000, 1000],
  0x20ac: [0x80, 556, 556],
  0xa0: [0xa0, 278, 278],
  0xa3: [0xa3, 556, 556],
  0xb0: [0xb0, 400, 400],
  0xb1: [0xb1, 584, 584],
  0xb2: [0xb2, 333, 333],
  0xb3: [0xb3, 333, 333],
  0xb5: [0xb5, 556, 611],
  0xb7: [0xb7, 278, 278],
  0xd7: [0xd7, 584, 584],
  0xf7: [0xf7, 584, 584],
  0xe9: [0xe9, 556, 611],
  0xe8: [0xe8, 556, 611],
  0xe0: [0xe0, 556, 556],
  0xe2: [0xe2, 556, 556],
  0xea: [0xea, 556, 611],
  0xf6: [0xf6, 556, 611],
  0xfc: [0xfc, 556, 611],
};

/** Things WinAnsi lacks, written as something readable instead. */
const REPLACEMENTS: Array<[RegExp, string]> = [
  [/\u2265/g, '>='],
  [/\u2264/g, '<='],
  [/\u2192/g, '->'],
  [/\u2190/g, '<-'],
  [/\u2212/g, '-'],
  [/\u2248/g, '~'],
  [/[\u2002\u2003\u2007\u2009\u202f]/g, ' '],
  [/\u00ad/g, ''],
  [/[\u200b-\u200d\ufeff]/g, ''],
];

export function toWinAnsiText(text: string): string {
  let out = text;
  for (const [re, to] of REPLACEMENTS) out = out.replace(re, to);
  let result = '';
  for (const ch of out) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 32 && cp <= 126) || WINANSI[cp] || cp === 10) result += ch;
    else if (cp >= 0xc0 && cp <= 0x17f) result += ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')[0] ?? '?';
    else result += '?';
  }
  return result;
}

function charWidth(cp: number, font: FontName): number {
  const bold = font === 'bold';
  if (cp >= 32 && cp <= 126) return (bold ? BOLD_WIDTHS : REGULAR_WIDTHS)[cp - 32]!;
  const w = WINANSI[cp];
  if (w) return bold ? w[2] : w[1];
  return 556;
}

/** The width of text in points at a size. */
export function textWidth(text: string, size: number, font: FontName = 'regular'): number {
  let units = 0;
  for (const ch of text) units += charWidth(ch.codePointAt(0)!, font);
  return (units * size) / 1000;
}

function winAnsiHex(text: string): string {
  let hex = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const byte = cp >= 32 && cp <= 126 ? cp : (WINANSI[cp]?.[0] ?? 0x3f);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();

/** A run of text in one font. */
export interface Run {
  text: string;
  font?: FontName;
}

export type RGB = [number, number, number];
const INK: RGB = [0.1, 0.12, 0.15];
const MUTED: RGB = [0.36, 0.4, 0.45];
const LINE: RGB = [0.78, 0.8, 0.83];
const BRAND: RGB = [0.05, 0.37, 0.4];
const rgb = (c: RGB) => `${num(c[0])} ${num(c[1])} ${num(c[2])}`;

export interface JpegInfo {
  width: number;
  height: number;
  components: number;
  bytes: Uint8Array;
}

/** Reads the size and colour components from a JPEG, or null when it is not a baseline or progressive JPEG. */
export function readJpeg(bytes: Uint8Array): JpegInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      const components = bytes[i + 9]!;
      if (!width || !height || ![1, 3, 4].includes(components)) return null;
      return { width, height, components, bytes };
    }
    i += 2 + length;
  }
  return null;
}

/** Decodes a base64 JPEG data URL. */
export function jpegFromDataUrl(url: string): JpegInfo | null {
  const m = /^data:image\/jpe?g;base64,([A-Za-z0-9+/=\s]+)$/.exec(url);
  if (!m) return null;
  let binary: string;
  try {
    binary = atob(m[1]!.replace(/\s/g, ''));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let k = 0; k < binary.length; k++) bytes[k] = binary.charCodeAt(k);
  return readJpeg(bytes);
}

export interface ChartSeries {
  label: string;
  /** A null breaks the line: it is used where the record has a gap. */
  points: Array<[number, number] | null>;
  colour: RGB;
  dash?: number[];
}
export interface ChartBand {
  start: number;
  end: number;
  kind: 'gap' | 'finding';
}
export interface PdfChart {
  title: string;
  unit: string;
  series: ChartSeries[];
  bands?: ChartBand[];
  /** Formats a value on the horizontal axis. */
  formatX: (v: number) => string;
  /** A horizontal reference level, with its label. */
  level?: { value: number; label: string };
  /** Alternative text for the chart, written into the report as a caption. */
  summary: string;
}

interface ImageObject {
  name: string;
  info: JpegInfo;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 54;
const TOP = 60;
const BOTTOM = 62;
const CONTENT_W = PAGE_W - MARGIN * 2;

interface Page {
  ops: string[];
  images: Set<string>;
}

export interface PdfOptions {
  title: string;
  author?: string;
  subject?: string;
  /** Text at the foot of every page, before the page number. */
  footer: string;
  /** A fixed creation date makes the same report the same bytes. Defaults to now. */
  created?: Date;
}

/** Builds a PDF a block at a time. Call finish() once for the bytes. */
export class PdfBuilder {
  private pages: Page[] = [];
  private y = 0;
  private images: ImageObject[] = [];

  constructor(private opts: PdfOptions) {
    this.newPage();
  }

  private override: Page | null = null;
  private get page(): Page {
    return this.override ?? this.pages[this.pages.length - 1]!;
  }
  private newPage() {
    this.pages.push({ ops: [], images: new Set() });
    this.y = TOP;
  }
  private room(): number {
    return PAGE_H - BOTTOM - this.y;
  }
  /** Starts a new page when less than the height is left. */
  ensure(height: number) {
    if (this.room() < height) this.newPage();
  }
  space(points: number) {
    this.y += points;
  }

  // ---- low-level drawing; y is measured down from the top of the page ----
  private text(x: number, baseline: number, text: string, size: number, font: FontName, colour: RGB) {
    const f = font === 'bold' ? 'F2' : font === 'italic' ? 'F3' : 'F1';
    this.page.ops.push(
      `BT /${f} ${num(size)} Tf ${rgb(colour)} rg ${num(x)} ${num(PAGE_H - baseline)} Td <${winAnsiHex(text)}> Tj ET`,
    );
  }
  private rect(x: number, top: number, w: number, h: number, fill: RGB | null, stroke: RGB | null, lineWidth = 0.6) {
    const op = fill && stroke ? 'B' : fill ? 'f' : 'S';
    this.page.ops.push(
      `${fill ? `${rgb(fill)} rg ` : ''}${stroke ? `${rgb(stroke)} RG ${num(lineWidth)} w ` : ''}${num(x)} ${num(PAGE_H - top - h)} ${num(w)} ${num(h)} re ${op}`,
    );
  }
  private line(x1: number, y1: number, x2: number, y2: number, colour: RGB, width = 0.6, dash: number[] = []) {
    this.page.ops.push(
      `${rgb(colour)} RG ${num(width)} w [${dash.map(num).join(' ')}] 0 d ${num(x1)} ${num(PAGE_H - y1)} m ${num(x2)} ${num(PAGE_H - y2)} l S [] 0 d`,
    );
  }

  /** Breaks runs into lines no wider than the width. */
  private wrap(runs: Run[], size: number, width: number): Run[][] {
    const lines: Run[][] = [];
    let line: Run[] = [];
    let used = 0;
    const flush = () => {
      if (line.length) {
        const last = line[line.length - 1]!;
        last.text = last.text.trimEnd();
      }
      lines.push(line);
      line = [];
      used = 0;
    };
    for (const run of runs) {
      const font = run.font ?? 'regular';
      const paragraphs = toWinAnsiText(run.text).split('\n');
      paragraphs.forEach((para, pi) => {
        if (pi > 0) flush();
        for (const word of para.match(/\S+\s*|\s+/g) ?? []) {
          const w = textWidth(word, size, font);
          const trimmed = textWidth(word.trimEnd(), size, font);
          if (used > 0 && used + trimmed > width) flush();
          // A single word wider than the line is broken wherever it fits.
          if (trimmed > width) {
            let part = '';
            for (const ch of word) {
              if (textWidth(part + ch, size, font) > width && part) {
                line.push({ text: part, font });
                flush();
                part = '';
              }
              part += ch;
            }
            if (part) {
              line.push({ text: part, font });
              used = textWidth(part, size, font);
            }
            continue;
          }
          const prev = line[line.length - 1];
          if (prev && (prev.font ?? 'regular') === font) prev.text += word;
          else line.push({ text: word, font });
          used += w;
        }
      });
    }
    if (line.length) flush();
    return lines.length ? lines : [[]];
  }

  private drawLines(
    lines: Run[][],
    x: number,
    top: number,
    size: number,
    leading: number,
    colour: RGB,
    base: FontName = 'regular',
  ) {
    let baseline = top + size;
    for (const line of lines) {
      let cx = x;
      for (const run of line) {
        const font = run.font ?? base;
        if (run.text) this.text(cx, baseline, run.text, size, font, colour);
        cx += textWidth(run.text, size, font);
      }
      baseline += leading;
    }
  }

  // ---- blocks ----
  title(text: string, sub?: string) {
    const lines = this.wrap([{ text, font: 'bold' }], 22, CONTENT_W);
    this.ensure(lines.length * 28 + 30);
    this.drawLines(lines, MARGIN, this.y, 22, 28, INK, 'bold');
    this.y += lines.length * 28;
    if (sub) this.paragraph(sub, { colour: MUTED });
    this.rule();
  }

  heading(text: string, level: 1 | 2 | 3 = 1) {
    const size = level === 1 ? 15 : level === 2 ? 12.5 : 11;
    const leading = size * 1.3;
    this.ensure(leading + 70);
    this.y += level === 1 ? 14 : 9;
    const lines = this.wrap([{ text, font: 'bold' }], size, CONTENT_W);
    this.drawLines(lines, MARGIN, this.y, size, leading, level === 1 ? BRAND : INK, 'bold');
    this.y += lines.length * leading + 4;
  }

  rule() {
    this.ensure(10);
    this.y += 4;
    this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, LINE, 0.8);
    this.y += 8;
  }

  paragraph(text: string | Run[], options: { size?: number; colour?: RGB; indent?: number; gap?: number } = {}) {
    const size = options.size ?? 10.5;
    const leading = size * 1.4;
    const indent = options.indent ?? 0;
    const lines = this.wrap(typeof text === 'string' ? [{ text }] : text, size, CONTENT_W - indent);
    let i = 0;
    while (i < lines.length) {
      // Keep at least two lines together, and never leave a single line at the foot of a page.
      const fit = Math.max(1, Math.floor(this.room() / leading));
      if (fit < Math.min(2, lines.length - i)) {
        this.newPage();
        continue;
      }
      const remaining = lines.length - i;
      let take = Math.min(fit, remaining);
      if (take < remaining && remaining - take < 2) take = Math.max(1, take - 1);
      this.drawLines(lines.slice(i, i + take), MARGIN + indent, this.y, size, leading, options.colour ?? INK);
      this.y += take * leading;
      i += take;
      if (i < lines.length) this.newPage();
    }
    this.y += options.gap ?? 5;
  }

  /** A paragraph that starts with a bold label. */
  labelled(label: string, text: string) {
    this.paragraph([{ text: `${label} `, font: 'bold' }, { text }]);
  }

  bullets(items: string[], options: { size?: number } = {}) {
    const size = options.size ?? 10.5;
    for (const item of items) {
      const leading = size * 1.4;
      const lines = this.wrap([{ text: item }], size, CONTENT_W - 16);
      this.ensure(Math.min(lines.length, 2) * leading);
      let i = 0;
      while (i < lines.length) {
        const fit = Math.max(1, Math.floor(this.room() / leading));
        const take = Math.min(fit, lines.length - i);
        if (i === 0) this.text(MARGIN + 3, this.y + size, '•', size, 'regular', INK);
        this.drawLines(lines.slice(i, i + take), MARGIN + 16, this.y, size, leading, INK);
        this.y += take * leading;
        i += take;
        if (i < lines.length) this.newPage();
      }
      this.y += 2;
    }
    this.y += 3;
  }

  /** A shaded box for a caution or a note that must not be missed. */
  note(text: string, label?: string) {
    const size = 10;
    const leading = 14;
    const runs: Run[] = label ? [{ text: `${label} `, font: 'bold' }, { text }] : [{ text }];
    const lines = this.wrap(runs, size, CONTENT_W - 20);
    const height = lines.length * leading + 14;
    this.ensure(Math.min(height, 200));
    if (height > this.room()) {
      // Too tall for the page that is left: flow it as a paragraph instead of splitting a box.
      this.paragraph(runs);
      return;
    }
    this.rect(MARGIN, this.y, CONTENT_W, height, [0.95, 0.96, 0.97], LINE);
    this.rect(MARGIN, this.y, 3, height, BRAND, null);
    this.drawLines(lines, MARGIN + 12, this.y + 7, size, leading, INK);
    this.y += height + 8;
  }

  /** A table. Column widths are shares of the width; the header repeats on each page. */
  table(head: string[], rows: string[][], shares?: number[]) {
    const size = 9;
    const leading = 12;
    const pad = 4;
    const total = (shares ?? head.map(() => 1)).reduce((a, b) => a + b, 0);
    const widths = (shares ?? head.map(() => 1)).map((s) => (s / total) * CONTENT_W);
    const cell = (text: string, w: number, font: FontName) => this.wrap([{ text, font }], size, w - pad * 2);
    const drawRow = (cells: string[], header: boolean) => {
      const wrapped = cells.map((c, i) => cell(c, widths[i]!, header || i === 0 ? 'bold' : 'regular'));
      const lines = Math.max(...wrapped.map((w) => w.length));
      const height = lines * leading + pad * 2;
      return { wrapped, height };
    };
    const headRow = drawRow(head, true);
    const paintHead = () => {
      this.rect(MARGIN, this.y, CONTENT_W, headRow.height, [0.92, 0.94, 0.95], null);
      let x = MARGIN;
      headRow.wrapped.forEach((lines, i) => {
        this.drawLines(lines, x + pad, this.y + pad, size, leading, INK, 'bold');
        x += widths[i]!;
      });
      this.y += headRow.height;
    };
    this.ensure(headRow.height + 40);
    paintHead();
    for (const cells of rows) {
      const row = drawRow(
        cells.map((c) => c ?? ''),
        false,
      );
      if (row.height > this.room()) {
        this.newPage();
        paintHead();
      }
      let x = MARGIN;
      row.wrapped.forEach((lines, i) => {
        this.drawLines(lines, x + pad, this.y + pad, size, leading, INK, i === 0 ? 'bold' : 'regular');
        x += widths[i]!;
      });
      this.y += row.height;
      this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, LINE, 0.5);
    }
    this.y += 8;
  }

  /** A photograph with a caption. Returns false when the image cannot be read. */
  image(info: JpegInfo | null, caption: string, maxWidth = 300, maxHeight = 260): boolean {
    if (!info) return false;
    const scale = Math.min(maxWidth / info.width, maxHeight / info.height, 1.5);
    const w = info.width * scale;
    const h = info.height * scale;
    this.ensure(h + 30);
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, info });
    this.page.images.add(name);
    this.page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(MARGIN)} ${num(PAGE_H - this.y - h)} cm /${name} Do Q`);
    this.y += h + 4;
    this.paragraph(caption, { size: 9, colour: MUTED });
    return true;
  }

  /** A line chart: dashes as well as colour tell the series apart, so it survives a black and white printer. */
  chart(chart: PdfChart) {
    const plotX = MARGIN + 38;
    const plotW = CONTENT_W - 38 - 6;
    const plotH = 150;
    const legend = chart.series.length + (chart.bands?.length ? 2 : 0);
    const height = 20 + plotH + 26 + legend * 13 + 8;
    this.ensure(height);
    this.text(MARGIN, this.y + 10, toWinAnsiText(chart.title), 10, 'bold', INK);
    {
      const unit = toWinAnsiText(chart.unit);
      this.text(PAGE_W - MARGIN - textWidth(unit, 8.5), this.y + 10, unit, 8.5, 'regular', MUTED);
    }
    this.y += 20;
    const top = this.y;
    const all = chart.series.flatMap((s) => s.points.filter((p): p is [number, number] => p !== null));
    if (all.length === 0) {
      this.y += 10;
      return;
    }
    const xMin = Math.min(...all.map((p) => p[0]));
    let xMax = Math.max(...all.map((p) => p[0]));
    if (xMax === xMin) xMax = xMin + 1;
    let yMin = Math.min(...all.map((p) => p[1]), chart.level?.value ?? Infinity);
    let yMax = Math.max(...all.map((p) => p[1]), chart.level?.value ?? -Infinity);
    const span = yMax - yMin || 1;
    yMin -= span * 0.06;
    yMax += span * 0.06;
    const X = (v: number) => plotX + ((v - xMin) / (xMax - xMin)) * plotW;
    const Y = (v: number) => top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
    for (const b of chart.bands ?? []) {
      const x1 = X(Math.max(xMin, b.start));
      const x2 = X(Math.min(xMax, b.end));
      if (x2 <= x1) continue;
      if (b.kind === 'finding') this.rect(x1, top, x2 - x1, plotH, [0.99, 0.92, 0.75], null);
      else {
        this.rect(x1, top, x2 - x1, plotH, [0.93, 0.93, 0.93], null);
        for (let hx = x1 - plotH; hx < x2; hx += 6) {
          const ax = Math.max(x1, hx);
          const bx = Math.min(x2, hx + plotH);
          if (bx > ax) this.line(ax, top + plotH - (ax - hx), bx, top + plotH - (bx - hx), [0.7, 0.7, 0.7], 0.4);
        }
      }
    }
    const ticks = 4;
    for (let t = 0; t <= ticks; t++) {
      const v = yMin + ((yMax - yMin) * t) / ticks;
      const ty = Y(v);
      this.line(plotX, ty, plotX + plotW, ty, [0.9, 0.91, 0.92], 0.4);
      const label = Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1);
      this.text(plotX - 4 - textWidth(label, 8), ty + 3, label, 8, 'regular', MUTED);
    }
    this.rect(plotX, top, plotW, plotH, null, LINE);
    const xt = 4;
    for (let t = 0; t <= xt; t++) {
      const v = xMin + ((xMax - xMin) * t) / xt;
      const label = toWinAnsiText(chart.formatX(v));
      const lw = textWidth(label, 8);
      const lx = Math.min(Math.max(X(v) - lw / 2, MARGIN), PAGE_W - MARGIN - lw);
      this.text(lx, top + plotH + 12, label, 8, 'regular', MUTED);
    }
    if (chart.level) {
      const ly = Y(chart.level.value);
      this.line(plotX, ly, plotX + plotW, ly, [0.75, 0.45, 0.05], 0.7, [4, 3]);
      this.text(plotX + 3, ly - 3, toWinAnsiText(chart.level.label), 7.5, 'regular', [0.5, 0.3, 0]);
    }
    for (const s of chart.series) {
      let prev: [number, number] | null = null;
      // A null point breaks the line, so it never crosses missing readings.
      for (const p of s.points) {
        if (p === null) {
          prev = null;
          continue;
        }
        if (prev) this.line(X(prev[0]), Y(prev[1]), X(p[0]), Y(p[1]), s.colour, 1.1, s.dash ?? []);
        prev = p;
      }
    }
    this.y = top + plotH + 22;
    for (const s of chart.series) {
      this.line(MARGIN, this.y + 6, MARGIN + 26, this.y + 6, s.colour, 1.4, s.dash ?? []);
      this.text(MARGIN + 32, this.y + 9, toWinAnsiText(s.label), 8.5, 'regular', INK);
      this.y += 13;
    }
    if (chart.bands?.some((b) => b.kind === 'gap')) {
      this.rect(MARGIN, this.y + 1, 26, 8, [0.93, 0.93, 0.93], [0.7, 0.7, 0.7]);
      this.text(MARGIN + 32, this.y + 9, 'Gap in the record', 8.5, 'regular', INK);
      this.y += 13;
    }
    if (chart.bands?.some((b) => b.kind === 'finding')) {
      this.rect(MARGIN, this.y + 1, 26, 8, [0.99, 0.92, 0.75], null);
      this.text(MARGIN + 32, this.y + 9, 'Condensation conditions, or above the level', 8.5, 'regular', INK);
      this.y += 13;
    }
    this.paragraph(chart.summary, { size: 9, colour: MUTED });
  }

  /**
   * A wall seen from the front, drawn to scale, with each measured reading as a circle at the place it was taken. Only
   * measurements are drawn: nothing is estimated between them.
   */
  wallMap(map: {
    widthMm: number;
    heightMm: number;
    points: Array<{ xMm: number; yMm: number; label: string; colour: RGB }>;
    caption: string;
  }) {
    const scale = Math.min(CONTENT_W / map.widthMm, 250 / map.heightMm, 0.45);
    const w = map.widthMm * scale;
    const h = map.heightMm * scale;
    const gutter = 34; // room for the height scale on the left
    const height = h + 40;
    this.ensure(height + 36);
    const left = MARGIN + gutter;
    const top = this.y + 6;
    this.rect(left, top, w, h, [0.96, 0.97, 0.98], LINE);
    // A light grid every metre, so positions can be read off.
    for (let mm = 1000; mm < map.widthMm; mm += 1000)
      this.line(left + mm * scale, top, left + mm * scale, top + h, [0.88, 0.9, 0.92], 0.4);
    for (let mm = 1000; mm < map.heightMm; mm += 1000)
      this.line(left, top + h - mm * scale, left + w, top + h - mm * scale, [0.88, 0.9, 0.92], 0.4);
    const mmLabel = (text: string, x: number, y: number, anchor: 'start' | 'end' | 'middle') => {
      const t = toWinAnsiText(text);
      const tw = textWidth(t, 8);
      this.text(anchor === 'end' ? x - tw : anchor === 'middle' ? x - tw / 2 : x, y, t, 8, 'regular', MUTED);
    };
    mmLabel('0', left, top + h + 12, 'start');
    mmLabel(`${map.widthMm} mm`, left + w, top + h + 12, 'end');
    mmLabel('0', left - 4, top + h, 'end');
    mmLabel(`${map.heightMm} mm`, left - 4, top + 8, 'end');
    for (const p of map.points) {
      const cx = left + Math.min(map.widthMm, Math.max(0, p.xMm)) * scale;
      const cy = top + h - Math.min(map.heightMm, Math.max(0, p.yMm)) * scale;
      this.page.ops.push(
        `${rgb(p.colour)} rg ${rgb([1, 1, 1])} RG 1.2 w ${num(cx + 9)} ${num(PAGE_H - cy)} m ${[
          [cx + 9, PAGE_H - cy + 4.97, cx + 4.97, PAGE_H - cy + 9, cx, PAGE_H - cy + 9],
          [cx - 4.97, PAGE_H - cy + 9, cx - 9, PAGE_H - cy + 4.97, cx - 9, PAGE_H - cy],
          [cx - 9, PAGE_H - cy - 4.97, cx - 4.97, PAGE_H - cy - 9, cx, PAGE_H - cy - 9],
          [cx + 4.97, PAGE_H - cy - 9, cx + 9, PAGE_H - cy - 4.97, cx + 9, PAGE_H - cy],
        ]
          .map((c) => `${c.map(num).join(' ')} c`)
          .join(' ')} B`,
      );
      const label = toWinAnsiText(p.label);
      const lw = textWidth(label, 7.5, 'bold');
      // White on a dark circle, near-black on a light one, so the number can always be read.
      const light = 0.299 * p.colour[0] + 0.587 * p.colour[1] + 0.114 * p.colour[2] > 0.62;
      this.text(cx - lw / 2, cy + 2.6, label, 7.5, 'bold', light ? [0.1, 0.12, 0.15] : [1, 1, 1]);
    }
    this.y = top + h + 20;
    this.paragraph(map.caption, { size: 9, colour: MUTED });
  }

  // ---- output ----
  finish(): Uint8Array {
    const total = this.pages.length;
    const footer = toWinAnsiText(this.opts.footer);
    this.pages.forEach((page, i) => {
      const label = `Page ${i + 1} of ${total}`;
      this.override = page;
      this.line(MARGIN, PAGE_H - 44, PAGE_W - MARGIN, PAGE_H - 44, LINE, 0.5);
      this.text(MARGIN, PAGE_H - 30, footer, 8, 'regular', MUTED);
      this.text(PAGE_W - MARGIN - textWidth(label, 8), PAGE_H - 30, label, 8, 'regular', MUTED);
    });
    this.override = null;
    return this.serialise();
  }

  private serialise(): Uint8Array {
    const enc = { encode: (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff) };
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (data: Uint8Array | string) => {
      const bytes = typeof data === 'string' ? enc.encode(data) : data;
      chunks.push(bytes);
      length += bytes.length;
    };
    const beginObject = (id: number) => {
      offsets[id] = length;
      push(`${id} 0 obj\n`);
    };

    // Object numbers: 1 catalog, 2 pages, 3 to 5 fonts, then images, then a page and its content for each page.
    const imageBase = 6;
    const pageBase = imageBase + this.images.length;
    const pageId = (i: number) => pageBase + i * 2;
    const contentId = (i: number) => pageBase + i * 2 + 1;
    const lastId = pageBase + this.pages.length * 2 - 1;

    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    beginObject(1);
    push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    beginObject(2);
    push(
      `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>\nendobj\n`,
    );
    for (const [id, name] of [
      [3, 'Helvetica'],
      [4, 'Helvetica-Bold'],
      [5, 'Helvetica-Oblique'],
    ] as const) {
      beginObject(id);
      push(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>\nendobj\n`);
    }
    this.images.forEach((img, i) => {
      beginObject(imageBase + i);
      const cs = img.info.components === 1 ? '/DeviceGray' : img.info.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
      const decode = img.info.components === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
      push(
        `<< /Type /XObject /Subtype /Image /Width ${img.info.width} /Height ${img.info.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode${decode} /Length ${img.info.bytes.length} >>\nstream\n`,
      );
      push(img.info.bytes);
      push('\nendstream\nendobj\n');
    });
    this.pages.forEach((page, i) => {
      const imageNames = [...page.images];
      const xobjects = imageNames.length
        ? ` /XObject << ${imageNames.map((n) => `/${n} ${imageBase + this.images.findIndex((im) => im.name === n)} 0 R`).join(' ')} >>`
        : '';
      beginObject(pageId(i));
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_W)} ${num(PAGE_H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>${xobjects} >> /Contents ${contentId(i)} 0 R >>\nendobj\n`,
      );
      const stream = enc.encode(page.ops.join('\n'));
      beginObject(contentId(i));
      push(`<< /Length ${stream.length} >>\nstream\n`);
      push(stream);
      push('\nendstream\nendobj\n');
    });

    const infoId = lastId + 1;
    const created = this.opts.created ?? new Date();
    const stamp = `D:${created.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;
    beginObject(infoId);
    push(
      `<< /Title <${winAnsiHex(toWinAnsiText(this.opts.title))}> /Producer <${winAnsiHex('FM Stead building moisture visualiser')}>${this.opts.author ? ` /Author <${winAnsiHex(toWinAnsiText(this.opts.author))}>` : ''}${this.opts.subject ? ` /Subject <${winAnsiHex(toWinAnsiText(this.opts.subject))}>` : ''} /CreationDate (${stamp}) >>\nendobj\n`,
    );

    const xrefAt = length;
    push(`xref\n0 ${infoId + 1}\n0000000000 65535 f \n`);
    for (let id = 1; id <= infoId; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${infoId + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

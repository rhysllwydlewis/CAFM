import { describe, expect, it } from 'vitest';
import { PdfBuilder, readJpeg, textWidth, toWinAnsiText, jpegFromDataUrl } from '../src';

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** A 1x1 baseline JPEG. */
const TINY_JPEG =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function offsetsAreRight(bytes: Uint8Array) {
  const text = latin1(bytes);
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
  expect(text.slice(start, start + 4)).toBe('xref');
  const lines = text.slice(start).split('\n');
  const [, count] = lines[1]!.split(' ');
  for (let id = 1; id < Number(count); id++) {
    const entry = lines[2 + id]!;
    const at = Number(entry.slice(0, 10));
    expect(text.slice(at, at + `${id} 0 obj`.length)).toBe(`${id} 0 obj`);
  }
}

describe('the PDF writer', () => {
  it('writes a file whose cross-reference table points at every object', () => {
    const pdf = new PdfBuilder({ title: 'Test', footer: 'Footer', created: new Date(Date.UTC(2026, 0, 2)) });
    pdf.title('A title', 'A subtitle');
    pdf.heading('A heading');
    pdf.paragraph('Some text with a degree sign 20 °C and a quote “like this”.');
    const bytes = pdf.finish();
    expect(latin1(bytes.slice(0, 8))).toBe('%PDF-1.4');
    expect(latin1(bytes.slice(-6))).toBe('%%EOF\n');
    offsetsAreRight(bytes);
  });
  it('is the same bytes for the same content and date', () => {
    const make = () => {
      const pdf = new PdfBuilder({ title: 'T', footer: 'F', created: new Date(Date.UTC(2026, 0, 2)) });
      pdf.paragraph('Same');
      return latin1(pdf.finish());
    };
    expect(make()).toBe(make());
  });
  it('flows long text across pages, with the page count in every footer', () => {
    const pdf = new PdfBuilder({ title: 'Long', footer: 'Foot', created: new Date(0) });
    for (let i = 0; i < 80; i++)
      pdf.paragraph(`Paragraph ${i}. ${'The quick brown fox jumps over the lazy dog. '.repeat(6)}`);
    const text = latin1(pdf.finish());
    const pages = (text.match(/\/Type \/Page /g) ?? []).length;
    expect(pages).toBeGreaterThan(3);
    for (let i = 1; i <= pages; i++) expect(text).toContain(Buffer.from(`Page ${i} of ${pages}`).toString('hex'));
  });
  it('repeats a table heading on each page and does not lose rows', () => {
    const pdf = new PdfBuilder({ title: 'T', footer: 'F', created: new Date(0) });
    pdf.table(
      ['Name', 'Value'],
      Array.from({ length: 120 }, (_, i) => [`Row ${i}`, `${i}`]),
      [2, 1],
    );
    const text = latin1(pdf.finish());
    expect((text.match(new RegExp(Buffer.from('Name').toString('hex'), 'g')) ?? []).length).toBeGreaterThan(1);
    expect(text).toContain(Buffer.from('Row 119').toString('hex'));
  });
  it('replaces characters WinAnsi lacks with something readable', () => {
    expect(toWinAnsiText('≥ 80 % → ≤ 5 − 3 ≈ 2')).toBe('>= 80 % -> <= 5 - 3 ~ 2');
    expect(toWinAnsiText('café')).toBe('café');
    expect(toWinAnsiText('日本')).toBe('??');
  });
  it('measures text with the font metrics', () => {
    // From the Helvetica metrics: "Hello" is 722+556+222+222+556 units.
    expect(textWidth('Hello', 10)).toBeCloseTo(((722 + 556 + 222 + 222 + 556) * 10) / 1000, 6);
    expect(textWidth('Hello', 10, 'bold')).toBeGreaterThan(textWidth('Hello', 10));
  });
  it('embeds a JPEG and refuses what is not one', () => {
    const info = jpegFromDataUrl(`data:image/jpeg;base64,${TINY_JPEG}`);
    expect(info).toMatchObject({ width: 1, height: 1, components: 1 });
    expect(readJpeg(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
    expect(jpegFromDataUrl('data:image/png;base64,AAAA')).toBeNull();
    const pdf = new PdfBuilder({ title: 'T', footer: 'F', created: new Date(0) });
    expect(pdf.image(info, 'A caption')).toBe(true);
    expect(pdf.image(null, 'Nothing')).toBe(false);
    const bytes = pdf.finish();
    expect(latin1(bytes)).toContain('/Filter /DCTDecode');
    offsetsAreRight(bytes);
  });
  it('draws a chart whose line stops at a break', () => {
    const pdf = new PdfBuilder({ title: 'T', footer: 'F', created: new Date(0) });
    pdf.chart({
      title: 'Temperature',
      unit: '°C',
      series: [{ label: 'Room', colour: [0, 0, 1], points: [[0, 1], [1, 2], null, [3, 2], [4, 1]] }],
      bands: [{ start: 1, end: 3, kind: 'gap' }],
      formatX: (v) => `${v}`,
      summary: 'A chart.',
    });
    offsetsAreRight(pdf.finish());
  });
});

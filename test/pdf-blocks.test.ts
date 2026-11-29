import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractBlocks } from '../tools/extract/html-act.ts';
import { pdfBlocks } from '../tools/extract/pdf-blocks.ts';

// An invented Act as pdftohtml -xml writes a PDF's text layer: every run of text with its place on the page.
// The text of a page lies between 100 and 600 across; a page is 1000 high.
const t = (top: number, left: number, width: number, inner: string): string => `<text top="${top}" left="${left}" width="${width}" height="12" font="0">${inner}</text>`;
const page = (n: number, ...texts: string[]): string => `<page number="${n}" position="absolute" top="0" left="0" height="1000" width="700">\n${texts.join('\n')}\n</page>`;
const XML = [
  '<?xml version="1.0" encoding="UTF-8"?>\n<pdf2xml producer="poppler" version="26.03.0">',
  page(
    1,
    t(100, 290, 120, 'SAMPLE PIERS (HARBOUR'),
    t(120, 320, 60, 'DUES) ACT'),
    t(140, 270, 160, 'ARRANGEMENT OF SECTIONS'),
    t(160, 100, 60, '1. Dues.'),
    t(180, 100, 90, '2. Short title.'),
    t(200, 100, 60, 'SCHEDULE'),
    t(240, 290, 120, '<b>SAMPLE PIERS (HARBOUR</b>'),
    t(260, 320, 60, '<b>DUES) ACT</b>'),
    t(280, 260, 180, '<b>An Act to provide for piers.</b>'),
    // The text of the line is written before the heading it follows, and a point lower.
    t(321, 170, 430, '(1) A due is payable on every vessel that lies at a pier'),
    t(320, 100, 60, '<b>1. Dues</b>'),
    t(340, 100, 320, 'for longer than a tide, as sub‐section (2) provides.'),
    t(950, 345, 10, '1'),
  ),
  page(
    2,
    t(40, 100, 90, 'Sample Piers Act'),
    // A word set in two runs that touch, then a gap.
    t(100, 100, 80, '(2) The regis'),
    t(100, 180, 20, 'ter'),
    t(100, 210, 390, 'of dues is kept by the Board &amp; its clerk.'),
    t(950, 340, 20, '- 2 -'),
  ),
  page(
    3,
    t(40, 100, 90, 'Sample Piers Act'),
    t(100, 100, 500, '<b>2. Short title</b> This Act may be cited as the Sample Piers (Harbour Dues) Act.'),
    t(950, 330, 40, 'Page 3 of 4'),
  ),
  page(
    4,
    t(40, 100, 90, 'Sample Piers Act'),
    t(100, 320, 60, 'SCHEDULE'),
    t(120, 100, 500, 'The due for a vessel of the first class, for each tide &bogus; it lies at a pier:'),
    t(140, 340, 20, '40'),
    t(160, 100, 90, '<i>Fees in naira.</i>'),
    t(950, 345, 10, '4'),
  ),
  '</pdf2xml>',
].join('\n');

test('the text layer of a PDF becomes its printed lines', () => {
  const unknown: string[] = [];
  const out = pdfBlocks(XML, (name) => unknown.push(name));
  // Runs on one line are joined in reading order; page numbers and the running head are left out; the title over
  // two lines is one, above the Arrangement and where it is printed again.
  assert.deepEqual(out.map((b) => b.text), [
    'SAMPLE PIERS (HARBOUR DUES) ACT',
    'ARRANGEMENT OF SECTIONS',
    '1. Dues.',
    '2. Short title.',
    'SCHEDULE',
    'SAMPLE PIERS (HARBOUR DUES) ACT',
    'An Act to provide for piers.',
    '1. Dues (1) A due is payable on every vessel that lies at a pier',
    'for longer than a tide, as sub-section (2) provides.',
    '(2) The register of dues is kept by the Board & its clerk.',
    '2. Short title This Act may be cited as the Sample Piers (Harbour Dues) Act.',
    'SCHEDULE',
    'The due for a vessel of the first class, for each tide &bogus; it lies at a pier:',
    '40',
    'Fees in naira.',
  ]);
  assert.deepEqual(unknown, ['bogus']);
  const by = (text: string, from = 0) => out.find((b, i) => i >= from && b.text.startsWith(text));
  // Bold throughout, or only at the start: what tells a heading from the text that follows it on the line.
  assert.deepEqual([out[0]?.bold, out[5]?.bold, by('An Act')?.bold], [false, true, true]);
  assert.deepEqual([by('1. Dues (1)')?.bold, by('1. Dues (1)')?.boldLead, by('2. Short title This')?.boldLead], [false, '1. Dues', '2. Short title']);
  assert.equal(by('Fees in naira')?.italic, true);
  // Centred: set in from both edges of the text, about its middle.
  assert.deepEqual(out.map((b) => b.center), [true, true, false, false, false, true, true, false, false, false, false, true, false, true, false]);
  assert.ok(out.every((b) => b.item === null && !b.table));
});

test('the lines of a PDF are read as an Act is from its page', () => {
  const act = extractBlocks(pdfBlocks(XML));
  assert.deepEqual([act.title, act.lastSection, act.schedules, act.warnings], ['SAMPLE PIERS (HARBOUR DUES) ACT', 2, true, []]);
  assert.deepEqual(act.items.flatMap((i) => (i.kind === 'section' ? [[i.section.heading, ...i.section.lines]] : [])), [
    ['Dues', '(1) A due is payable on every vessel that lies at a pier for longer than a tide, as sub-section (2) provides.', '(2) The register of dues is kept by the Board & its clerk.'],
    ['Short title', 'This Act may be cited as the Sample Piers (Harbour Dues) Act.'],
  ]);
});

test('a file with no text layer gives no lines', () => {
  assert.deepEqual(pdfBlocks(`<pdf2xml>${page(1)}${page(2)}</pdf2xml>`), []);
});

# Corpus

Plain-text Nigerian law, one file per instrument. These files are the source of truth; the database is built from them by `npm run ingest`.

Licence: CC0 1.0 (`LICENSES/CC0-1.0.txt`). Statute text is public law; the structure and corrections here are dedicated to the public domain.

## Status: unreviewed

Every file is machine-extracted and has **not** had its second check against the official source. The schema will not publish a version until a reviewer other than its author is recorded, so nothing here is served as reviewed text. Do not rely on it as an authoritative copy.

| File | Coverage | Text state | Source | Source sha256 |
| --- | --- | --- | --- | --- |
| `ng/constitution-1999-chapter-4.md` | Chapter IV, sections 33 to 46 | Laws of the Federation 2004 text, Alteration Acts not applied | [placng.org C23.pdf](https://placng.org/lawsofnigeria/laws/C23.pdf), page scans, OCR | `3fc548030d7c3a272654085906251cf0885d44a12c3a1767e008802b9afbce7c` |
| `ng/acja-2015.md` | Sections 1 to 495, schedules omitted | As enacted, later amendments not applied | [policinglaw.info copy](https://www.policinglaw.info/assets/downloads/2015_Administration_of_Criminal_Justice_Act.pdf), PDF text layer | `acd895f94edc66df88563e89c8e1788c00f0dd674a75043e85e8c3fbd2ec4335` |

The ACJA source is a third-party copy, not the Official Gazette. The Constitution's `effective_date` (1999-05-29) has not been checked against a source.

## File format

- Front matter between `---` lines, `key: value`. `reviewed_by` is added only by a human reviewer.
- `# PART 2 - ...` or `# CHAPTER IV - ...` opens a division.
- `## 6. Heading` opens a section. The heading is the marginal note.
- One paragraph per line. A line opening `(2)` starts subsection 2. Lettered paragraphs `(a)`, `(i)` stay inside their provision.
- References: `ACJA 2015 s.6(2)`, `CFRN 1999 s.35(2)`.

## Rules for the text

1. No text is written from memory. Everything comes from a source file named in the front matter.
2. Section numbers must run in sequence to a known last section, or extraction fails.
3. An OCR correction is made only after reading the page image, and only as an entry in the `fixes` list of the source config (`tools/extract/sources/`), with the page and the reason. The Constitution file carries 33 such corrections.
4. Irregularities in the source are kept as printed and listed below.

## Source irregularities kept as printed

Administration of Criminal Justice Act 2015:

- The body prints `PART 48` twice: "Appeals from Magistrate Courts to High Courts" and "Fees and Miscellaneous Provisions". The Act's arrangement of sections calls the second one Part 49. The second is referenced as `ACJA 2015 Part 48 [2]`.
- The first Part 48 heading is printed "MAGISTRSTE".
- Sections 39, 210, 360 and 416 have no full stop after the section number.
- Section 173 has no subsection (3). Section 468 has no "(1)" label.
- Section 296(4) letters its paragraphs (a), (b), (d).
- Part headings use different dashes and spacing.

## Not in this release

- **Police Act 2020.** The only copy found is a scan too degraded for reliable OCR. Needs a clean or gazette copy.
- **Anti-Torture Act 2017.** The available scan crops the margin that carries the section numbers, its arrangement of sections lists 13 sections where the body has 14 marginal notes, and no second copy could be retrieved to settle the numbering. Needs the Official Gazette copy. ACJA s.8 and Constitution s.34 cover the prohibition of torture meanwhile.

## Regenerating

```bash
pdftotext -layout act.pdf act.txt
node tools/extract/text-layer.ts act.txt tools/extract/sources/acja-2015.json corpus/ng/acja-2015.md
```

Scanned sources go through `tools/extract/ocr.swift` (macOS Vision) and `tools/extract/ocr-layout.ts`.

# Corpus

Plain-text Nigerian law, one file per instrument. These files are the source of truth; the database is built from them by `npm run ingest`.

Licence: CC0 1.0 (`LICENSES/CC0-1.0.txt`). Statute text is public law; the structure and corrections here are dedicated to the public domain.

## Status: unreviewed

Every file is machine-extracted and has **not** had its second check against the official source. The schema will not publish a version until a reviewer other than its author is recorded, so nothing here is served as reviewed text. Do not rely on it as an authoritative copy.

| File | Coverage | Text state | Source | Source sha256 |
| --- | --- | --- | --- | --- |
| `ng/constitution-1999.md` | Chapters I to VIII, sections 1 to 320, and the First to Seventh Schedules | Laws of the Federation 2004 text, with the Fifth Alteration Acts 2023 Nos. 1 to 6, 8 and 37 applied to sections 54, 96, 121, 291 and 311, Part I of the First Schedule and Part II of the Third Schedule; no other Alteration Act applied | [placng.org C23.pdf](https://placng.org/lawsofnigeria/laws/C23.pdf), page scans, OCR, 511 corrections read off the page images (380 in the sections, 131 in the Schedules); the eight Alteration Acts from placng.org, listed with their checksums in the file's `alteration_sources` line (Nos. 1 to 6 and 8 the Gazette's text layer, No. 37 a scanned enrolled copy read by OCR) | `3fc548030d7c3a272654085906251cf0885d44a12c3a1767e008802b9afbce7c` |
| `ng/acja-2015.md` | Sections 1 to 495, schedules omitted | As enacted, later amendments not applied | [policinglaw.info copy](https://www.policinglaw.info/assets/downloads/2015_Administration_of_Criminal_Justice_Act.pdf), PDF text layer | `acd895f94edc66df88563e89c8e1788c00f0dd674a75043e85e8c3fbd2ec4335` |
| `ng/labour-act.md` | Sections 1 to 92, schedule omitted | Laws of the Federation 2004 text | [placng.org L1.pdf](https://placng.org/lawsofnigeria/laws/L1.pdf), the scan's embedded OCR text layer, 247 corrections read off the page images | `cc7a9a8835ca1decd02d79d318053e3eb6f09d535a5f29a9fd02d512b6056341` |
| `ng/la-tenancy-law-2011.md` | Sections 1 to 49, forms schedule not in the source copy | As enacted in the Official Gazette, later amendments not applied | [faolex.fao.org nig120551.pdf](https://faolex.fao.org/docs/pdf/nig120551.pdf), PDF text layer | `feca8a8cb8fc01005dcffe69dce24c9d0ce593e0bd8d620ec4d4f903d405a6c6` |
| `ng/land-use-act.md` | Sections 1 to 52 | Laws of the Federation 2004 text | [faolex.fao.org nig67625.pdf](https://faolex.fao.org/docs/pdf/nig67625.pdf), PDF text layer | `f6c4941db41a264ba32f94acf693b4eefbbfb37a4467daa954e6b325aaa71553` |
| `ng/matrimonial-causes-act.md` | Sections 1 to 115, schedules omitted | Laws of the Federation 2004 text | [placng.org M7.pdf](https://placng.org/lawsofnigeria/laws/M7.pdf), PDF text layer | `b816334658362ca37e824cc1859ad95ba546577060f70260ac7fd4fdef6ce936` |
| `ng/childs-rights-act-2003.md` | Sections 1 to 278, schedules omitted | Laws of the Federation 2004 text | [placng.org C50.pdf](https://placng.org/lawsofnigeria/laws/C50.pdf), PDF text layer | `4d0694acbfb3e5ef1ad7eab475a4141cd1b036672f909633668ae17d0f012ed7` |
| `ng/cama-2020.md` | Sections 1 to 870, schedules omitted | As enacted, later amendments not applied | [nipc.gov.ng gazetted copy](https://nipc.gov.ng/assets/resources/companies-and-allied-matters-act-2020/cama-2020-gazetted.pdf), PDF text layer | `3723358a6a4d1c582921a5e626a5c215a0bf611efa997ec0fca53763b7887726` |
| `ng/anti-torture-act-2017.md` | Sections 1 to 14 | As enacted in the Official Gazette, later amendments not applied | [Wikisource copy of the gazette](https://upload.wikimedia.org/wikisource/en/9/90/Anti-Torture_Act%2C_2017.pdf), page scans, OCR | `aac8ea69f1fa31a9a12be9bbcccc6a6e8868b1f44a734148bc92334137f8a2ee` |
| `ng/police-act-2020.md` | Sections 1 to 142, schedule omitted | As enacted in the Official Gazette, later amendments not applied | [Wikisource copy of the gazette](https://upload.wikimedia.org/wikisource/en/4/4f/Nigeria_Police_Act%2C_2020.pdf), page scans, OCR, 641 corrections read off the page images | `df156bafc42f79b15b27f83d7afeefeb160221171e85751eb33e11bb69d766ef` |
| `ng/employees-compensation-act-2010.md` | Sections 1 to 74, schedules omitted | Authenticated copy of the Bill as passed and assented to, not the Official Gazette print | [placng.org copy](https://placng.org/i/wp-content/uploads/2019/12/Employees-Compensation-Act-2010.pdf), page scans, OCR, 244 corrections read off the page images | `dac254308175b31fa6ea16d892fc58fc504f3933eb1e5b9dd8eb0f81a8784cbf` |
| `ng/pension-reform-act-2014.md` | Sections 1 to 121, schedules omitted | Authenticated copy of the Bill as passed and assented to, not the Official Gazette print | [pencom.gov.ng copy](https://www.pencom.gov.ng/wp-content/uploads/2018/01/PRA_2014.pdf), page scans, OCR, 206 corrections read off the page images | `66c91953049132f1eb69f030282b8c0005ec89f31af8e1f87546a03f7f413889` |
| `ng/nigeria-tax-act-2025.md` | Sections 1 to 202 and the Fourth Schedule (income tax rates for individuals), other schedules omitted | As enacted in the Official Gazette, later amendments not applied | [Premium Times copy](https://media.premiumtimesng.com/wp-content/files/2026/01/Final-Approved-Copy-for-Print-NIGERIA-TAX-ACT-2025.pdf) of the certified true copy the National Assembly released on 3 January 2026, PDF text layer | `41abf6887bc58a3c97116fd9a048aa91ad49c1cab156f39065a58401c0fce94f` |
| `ng/nigeria-tax-administration-act-2025.md` | Sections 1 to 148, schedules omitted | As enacted in the Official Gazette, later amendments not applied | [Premium Times copy](https://media.premiumtimesng.com/wp-content/files/2026/01/Approved-Copy-to-Print-NIGERIA-TAX-ADMINISTRATION-ACT-2025.pdf.pdf) of the certified true copy the National Assembly released on 3 January 2026, a re-export of the gazette pages, PDF text layer | `3c07ddde3bc6e9b717792084d9d37499d62d753ac9e9960f8d421bf7c3dc8b33` |
| `ng/consumer-lending-regulations-2025.md` | Regulations 1 to 32, schedules omitted | As made by the Federal Competition and Consumer Protection Commission on 21 July 2025, later amendments not applied | [fccpc.gov.ng copy](https://fccpc.gov.ng/wp-content/uploads/2025/11/Digital-Electronic-Online-or-Non-Traditional-Consumer-Lending-Regulations-2025.pdf), set as a Gazette supplement with the Gazette number and date left blank, PDF text layer | `88a7d28752d716077479f53ef507143f8e03674e135928863518a2744ead442e` |
| `ng/kd-penal-code-law-2017.md` | Sections 1 to 400 | As enacted in 2017, with section 258 as substituted by the Kaduna State Penal Code (Amendment) Law, 2020; no other amendment applied | [kdsg.gov.ng copy](https://kdsg.gov.ng/download/2941/laws/21672/2017_lawv_penal-code), page scans, OCR, 120 corrections read off the page images; the amending Law from the [signed copy on kdsg.gov.ng](https://kdsg.gov.ng/download/2941/laws/21718/kaduna-state-penal-code-amendment-law-2020), sha256 `a5e42bfa8e5da798f8a604d6e3e1fb6ee35d4cbdb01b1de17a91a34abcbba2bf` | `d745bc6da9afbd5018086d238e754463dd65b31a2c046c304e57192bfc03489e` |
| `ng/plac/*.md`, 452 Acts and 78 instruments printed with them | Each Act's sections, 1 to its last, and each instrument's regulations, rules or paragraphs, 1 to its last; long titles, schedules and instruments with no Arrangement of their own omitted | **Unverified**: as PLAC publishes it in its Laws of Nigeria collection, later amendment or repeal not checked | [placng.org Laws of Nigeria](https://placng.org/lawsofnigeria/), one HTML page or PDF file per Act | One per source, in `tools/extract/sources/plac-laws-of-nigeria.json` and `plac-laws-of-nigeria-pdf.json` |

The ACJA source is a third-party copy, not the Official Gazette. The Constitution's `effective_date` (1999-05-29) has not been checked against a source. The two tax Acts come from a newspaper's site, not a government one: Premium Times hosts the files with [its report](https://www.premiumtimesng.com/news/top-news/847380-download-certified-true-copies-of-nigerias-new-tax-laws.html) that the National Assembly released them as certified true copies. The Nigeria Revenue Service's own copies sit behind a CAPTCHA and are not used. No Act the two repeal is in the corpus. The Consumer Lending Regulations come from the Commission's own site, and the Act they are made under, the Federal Competition and Consumer Protection Act 2018, is not in the corpus: see below. Only Chapter IV of the Constitution (sections 33 to 46, the fundamental rights) is marked `always_retrievable`: the line takes `true` for a whole file or a range of sections such as `33-46`.

Where a law applies only in part of the country, its front matter says so in `applies`, in words taken from the law itself. The Tenancy Law binds Lagos State only, and not in the areas its section 1 excludes. The Penal Code Law 2017 is a Law of the Kaduna State House of Assembly and binds Kaduna State only; other states have their own criminal codes, none of them held here. The Child's Rights Act binds a state only once that state has adopted it; the Act itself does not say which states have, so its file has no `applies` line. The Matrimonial Causes Act covers marriages under the Marriage Act, not customary or Islamic marriages.

## File format

- Front matter between `---` lines, `key: value`. `reviewed_by` is added only by a human reviewer.
- `# PART 2 - ...` or `# CHAPTER IV - ...` opens a division.
- `## 6. Heading` opens a section. The heading is the marginal note.
- One paragraph per line. A line opening `(2)` starts subsection 2. Lettered paragraphs `(a)`, `(i)` stay inside their provision.
- References: `ACJA 2015 s.6(2)`, `CFRN 1999 s.35(2)`. A regulation is cited the same way: `Consumer Lending Regs 2025 s.19` is regulation 19. One printed without a marginal note has no heading: `## 2.`
- `## FOURTH SCHEDULE. Title` opens a schedule kept with its Act. Its lines are never split into subsections, and its reference is the Act's prefix and its name: `NTA 2025 Fourth Schedule`. A long schedule is kept as its printed Parts and lettered heads, each a unit of its own: `## THIRD SCHEDULE PART I F. Title` is `CFRN 1999 Third Schedule Part I F`, and `## SIXTH SCHEDULE B. Title` is `CFRN 1999 Sixth Schedule B`. The title joins the titles printed over the unit with " - ", and a table row is written with ` | ` between its columns.

A court judgment uses the same file with `kind: judgment` and no `norm_tier`. Each `## 37. Speaker` holds paragraph 37 as the judgment numbers it, and lines inside a paragraph never become subsections. The reference is the case's neutral citation and the paragraph, such as `2014 NGSC 15 para 37`. No judgment is in this release: see below.

## Rules for the text

1. No text is written from memory. Everything comes from a source file named in the front matter.
2. Section numbers must run in sequence to a known last section, or extraction fails.
3. An OCR correction is made only after reading the page image, and only as an entry in the `fixes` list of the source config (`tools/extract/sources/`), with the page and the reason. The Constitution file carries 380 such corrections (and three more made to the OCR rows before layout, in its `preFixes` list), the Labour Act 250 and the Anti-Torture Act 73.
5. A source is used only where its site allows it. NigeriaLII marks its pages `ai-input=no`, and lawnigeria.com disallows AI crawlers, so neither is used. LawPavilion and NWLR are never used.
4. Irregularities in the source are kept as printed and listed below. A misprint that is corrected instead is listed there too, with its entry in the `fixes` list.
6. An amending Act is applied only as an entry in the `alterations` list of the source config, from a copy that shows the assent and is named in the file's `alteration_sources` line. Each change swaps one whole unit (a section, a subsection, a paragraph) for the amending Act's own words and names the section of the amending Act that makes it. An amendment that changes words inside a unit is applied only where the text held is known to be the text it amends.

## Source irregularities kept as printed

Constitution of the Federal Republic of Nigeria 1999:

- The text is the Laws of the Federation 2004 print, with eight Alteration Acts of 2023 applied and no other: see "Not in this release". A section that another Alteration Act changed or added, such as those on the National Industrial Court, reads here as it did in 2004 or is absent.
- Applied: the Fifth Alteration (No. 6) Act 2023, section 2 (section 121(3) substituted, (3A) to (3H) inserted); the Fifth Alteration (No. 8) Act 2023 (sections 54(1A) and 96(1A) inserted, section 311(2) to (5) substituted and (6) deleted); the Fifth Alteration (No. 37) Act 2023 (section 291 substituted). Each replaces or adds whole units, so the result does not depend on the earlier Alteration Acts. The other subsections of sections 54, 96, 121 and 311 read as they did in 2004.
- The copy of No. 37 is an enrolled copy headed "A Bill For", with the commencement date left blank; it carries the President's assent, dated 8 June 2023. Nos. 6 and 8 are the Official Gazette's print, assented to on 3 March 2023.
- Only the words inside the amending Act's quotation marks are taken. Sections 54(1A) and 96(1A) end without a full stop: the Gazette prints it after the closing quotation mark. Section 311(5) ends without one for the same reason. No. 6 prints no closing quotation mark after the new section 121(3)(b) or after (3H); the "; and" that follows (3)(b) is read as joining the amending Act's own paragraphs (a) and (b), as it does after section 311(5) in No. 8, so section 121(3)(b) ends without a stop.
- Kept as printed in the altered text: "monthly installments", "installment" and "apportioning the approved budget on figures by twelve equal installments" in section 121(3B) and (3D); "Accountant-General of the State" and other members of the Disbursement Committee listed without "the" in section 121(3A); "be entitled for pension for life", "pro-rata" and "any other retirement benefit" in section 291(2); "section 6 (5)" in section 291(1); "section 105 of the Constitution" in section 311(4), where the rest of the section prints "this Constitution".
- Section 311(1) still says the section has effect "until the National Assembly or a House of Assembly exercises the powers conferred upon it by section 60 or 101"; No. 8 did not change it.
- The new section 291 prints no marginal note, so the heading printed in 2004 stays.
- The altered text follows the file's typography: no space before a semicolon or a dash, "(f)" for the Gazette's "(f )", and a hyphen for the dash the Gazette prints in "members–elect".
- The preamble is not in the file. The seven Schedules (pages 133 to 163 of the scan) follow section 320 as 41 units: each Schedule, or each Part of it, or each lettered head of a Part, as printed. The Third Schedule alone is 19. Paragraph numbers stay inside the unit, so a paragraph is cited by its unit, `CFRN 1999 Third Schedule Part I M`, not by its number. Four units are longer than 5,000 characters and are still held whole: Part I of the First Schedule (the States and their local government areas), the Exclusive Legislative List, Part I of the Fifth Schedule (the Code of Conduct) and the Seventh Schedule (the oaths). A unit this long ranks low in lexical search, which favours short provisions: of the three evaluation questions added with the Schedules, plain search puts none of the units they need in its top 5. The model is told the units' names and reads one by its reference, as it reads a section it knows by citation.
- Applied to the Schedules: the Fifth Alteration Acts 2023 Nos. 1 to 5, each of which substitutes names in the table of States in Part I of the First Schedule (Afikpo North and Afikpo South to Afikpo and Edda in Ebonyi, Kunchi to Ghari in Kano, Egbado North and Egbado South to Yewa North and Yewa South in Ogun, Atigbo to Atisbo in Oyo, Obia/Akpor to Obio/Akpor in Rivers), and section 3 of No. 6, which substitutes the heading of Part II of the Third Schedule with "STATE BODIES" and inserts a head "AA", State House of Assembly Service Commission, with a paragraph 1A. Everything else in the Schedules reads as it did in 2004, and other Alteration Acts that were not read may have changed it: see "Not in this release".
- Where the Schedule alterations go is this file's reading, because the Acts name a Schedule and not a line. The 2004 table has no paragraph or line numbers; each old name occurs once in it. The heading of Part II of the Third Schedule is one printed line, "States' executive bodies (established by section 197)", and the whole line is replaced by "STATE BODIES". No. 6 does not say where head AA and paragraph 1A go: they are placed after the paragraphs of head A, State Civil Service Commission, and before head B. Paragraph 1A ends without a full stop, which the Gazette prints after the closing quotation mark. Nos. 2 and 5 print the assent as "3rd Day of March, 2022" and the commencement as 3 March 2023; the assent is recorded as 3 March 2023, as in the other Acts of the set.
- Not reproduced from the Schedules: the column heads "Item" and "Extent of Federal and State Legislative Powers" over the Legislative Lists, the repeated "SCHEDULE - continued" heads, and source notes in square brackets. A blank to be filled in, printed as a row of dots, is written as eight dots.
- Kept as printed in the Schedules: the local government names "Yenegoa" (also the capital of Bayelsa), "Shomgom", "Aiyekire", "Olamabolo" and "Urue - Offong/Oruko"; "licencing" in paragraph 1(k)(vi) of the Fourth Schedule; in the Seventh Schedule, the heading "Oaths of Allegiance", "I, ........do solemnly" with no space in the Vice-President's oath, "Special Adviser to ........ except" with no comma, and "State/Minister/ Commissioner/Special Adviser." with a space after the second stroke. A paragraph that opens with its own heading, such as "7. Federal Character Commission", has the heading on the numbered line with no stop and the text on the next line. Part III of the Third Schedule prints "Judicial Service Committee of the Federal Capital Territory, Abuja" twice, as a centred heading and as the heading of paragraph 1; both are kept. Part II of the First Schedule prints no title.
- Corrected in the Schedules, not kept: "Tafawa-Balewa,Toro", printed with no space, reads "Tafawa-Balewa, Toro"; "sub-" at a line end before "paragraph" on page 154 reads "sub-paragraph"; "Grand Kadi/" at a line end before "Kadi" reads "Grand Kadi/Kadi". Each is in the `fixes` list.
- Lettered cross-headings printed between sections, such as "A. Composition and staff of National Assembly", and lines printed in square brackets are not reproduced.
- Parts are numbered afresh in each Chapter, so a repeated Part number is referenced as `CFRN 1999 Part I [2]`, `CFRN 1999 Part II [3]` and so on, in the order printed.
- Part I of Chapter V is headed "National assembly", with a small "a".
- Section 94 prints its first subsection without "(1)"; it is held as the opening text of the section, before subsection (2).
- Section 146(2) prints "an election of new President", with no article.
- Corrected, not kept: section 56(1) prints "in any other ease", the first letter damaged; the text reads "case", as section 96(1) prints the same sentence for a House of Assembly. It is in the `fixes` list.

Administration of Criminal Justice Act 2015:

- The body prints `PART 48` twice: "Appeals from Magistrate Courts to High Courts" and "Fees and Miscellaneous Provisions". The Act's arrangement of sections calls the second one Part 49. The second is referenced as `ACJA 2015 Part 48 [2]`.
- Corrected, not kept: "thesuspect" (s.39(3)), "Cap. .L5" in the marginal note of s.326 and "MAGISTRSTE" in the first Part 48 heading; the text reads "the suspect", "Cap. L5" and "MAGISTRATE". Each is in the `fixes` list.
- Section 202(2) prints "any any bank or currency note".
- Sections 39, 210, 360 and 416 have no full stop after the section number.
- Section 173 has no subsection (3). Section 468 has no "(1)" label.
- Section 296(4) letters its paragraphs (a), (b), (d).
- Part headings use different dashes and spacing.

Labour Act:

- The naira sign prints as N.
- Section 39(2) has two paragraphs (b). Section 40(2) letters its paragraphs out of order.
- The cross-references in s.31 and s.33 are kept as printed.
- Corrected, not kept: "Subjection" (s.56(2)), "exiting" (s.66) and "maybe" (s.68(2)(d)); the text reads "Subsection", "existing" and "may be". Each is in the `fixes` list.
- Quotation marks print as doubled apostrophes.
- Section 39(2)(e): the scan is not legible at "passed fit to perform"; the text layer's reading is kept.

Tenancy Law 2011 (Lagos):

- Printed wording kept: the heading of s.39 ("may be used be issued") and "Form TLA" in s.15.
- Corrected, not kept: the source copy prints "faci1ities" (s.2(3)), "efflux ion" (s.13(5)), "an .order" (s.25(1)), "mense profits" (s.31 heading), "b4i1ding" (s.44(1)(a)), "injoint" and "tules" (s.47); the text reads "facilities", "effluxion", "an order", "mesne profits", "building", "in joint" and "rules". Each is in the `fixes` list.
- Section 30 prints subsection (5) after (3).
- The forms in the schedule are not in the source copy.
- Section 16 prints a line out of place ("cause the tenant to As soon as the term ..."). Section 47 prints "lodgings. gaming".

Land Use Act:

- The commencement note "[Commencement.)" is not reproduced. The title of Part II, printed over two lines, is joined.
- Section 28(2) labels its first paragraph "(c)". Section 39 prints "Act. .".
- Corrected, not kept: section 29(6)(b) prints "corps"; the text reads "crops". The entry is in the `fixes` list.
- Section 51(1) prints "includes the planting of any crops of economic value;" twice. Its definition of "occupier" breaks "sub-lessee" across a line, so the first spelling of the pair "sublessee or sub-lessee" is not certain.

Penal Code Law 2017 (Kaduna):

- The 2020 amendment. Section 258 is the text of the Kaduna State Penal Code (Amendment) Law, 2020 (Law No. 11 of 2020), whose section 4 substitutes the whole section, marginal note included. It is applied as the one entry in the `alterations` list of the source config, read on both pages of the signed copy, which commenced and was signed by the Governor on 11 September 2020. Section 3 of the amending Law defines "Bilateral Salpingectomy" ("removal of fallopian tubes") and "Castration" ("the removal of the testicles of a male person") without saying where in the principal Law the definitions go, so they are not in the text held: section 258 uses both terms and section 3 of the file does not define them. Section 258 as substituted is kept as signed: "Surgical Castration" and "surgical castration", "Sub-section (1) & (2)", and no punishment stated for rape of a person of exactly fourteen ("below the age of fourteen (14) years" in subsection (1), "above fourteen (14) years" in subsection (4)). No other amending Law was looked for beyond the one on the state's site.
- Headings. Sections 97 and 172 have no marginal note and so no heading. Section 21 has two notes, both kept. The notes of sections 50 to 53 sit one section off, and those of sections 241 and 242 are swapped; each is kept beside the section it is printed against. Kept as printed: the headings of sections 107, 136, 147, 195, 217, 242, 302 and 303 ("Dishonesty receiving"), 311, 326 ("death of bodily harm"), 346 and 366.
- Printed wording kept: "LKS" (s.78); "(LKDS CAP26)", "(Cap 26 LKDS, 1991)", `Year"` with no opening quotation mark and the definition of "State" with no stop (s.3); "bodily harm bodily harm" (ss.29, 165, 240(b), 257(1)(c), 281 three times, 285 and 326); "Naira.; and" (s.63(a)); "race club in State" (s.174); "Six Months r or with" (s.176); the wording of s.188; "the adult:" at the end of s.211; "any person harm" and "the person bodily harm" (ss.225 and 226); "One Year s" (s.240(a)); "owner or rarer of such cattle" (s.272); "flint-luck gun" (s.288); "himself or other any person" (s.306); "Whosoever" (s.355); `"weapon means` with no closing quotation mark (s.389).
- Cross-references kept as printed, though several point at the wrong section or at the section itself: section 81 (its note says "Sections 81 - 88 and 148", its text "sections 80 - 87 and 147"), section 84 ("the circumstances mentioned in section 84"), section 85 ("section 81, 82 or 85"), section 126 ("any certificate mentioned in section 127"), section 136 ("in any case not provided for in section 136") and section 386 ("section 383 (1) paragraphs (a), (b), (c), (d), or (e)", where section 385 defines an idle person).
- Numbering kept as printed: section 182 runs (i) then (k); section 385(1) opens "(i) (a)"; sections 257(2), 272(1) and 395(1) open "(2) (a)" or "(1) (a)" and go on with "(b)"; sections 246 and 256 are lettered (a), (b), (c) where subsections would be expected. Sections 61, 80, 81, 82, 96, 97, 98, 122, 137, 226, 257, 272, 346 and 392 end without a full stop.
- Corrected, not kept: the marginal note of section 307 prints "heating"; the text reads "cheating". Section 58 prints "(a)" twice; the second reads "(b)". "sweep- stake" and "ill- treatment" are joined. Each entry is in the `fixes` list.

Matrimonial Causes Act:

- Printed wording kept: "decree or restitution" (s.15(2)(g)); "sections 1]' to 14" (s.99(1)), where the first figure cannot be read; "any maner" (s.112(2)), which could be "matter" or "manner"; "Nigeria . ." at the end of s.113.
- Corrected, not kept: the source copy prints "cornpetent" (s.1(4)), "ofrestitution" (s.2), "ajudge" (s.4(1)), "(if)" for paragraph (f), "a least" and "his Act" (s.15(2)), "anyone period" (s.17(2)), "Whertr-" (s.22), "jndicial" (s.45), "practiceable" (s.54(4)), ".do so" (s.74(1)), "partiesr-" (s.81(2)), "le-gal" (s.108(5)(c)), "atfi.rmation" and "informa pauperis" (s.112(1)); the text reads "competent", "of restitution", "a judge", "(f)", "at least", "this Act", "any one period", "Where-", "judicial", "practicable", "do so", "parties-", "legal", "affirmation" and "in forma pauperis". Each is in the `fixes` list.

Child's Rights Act 2003:

- Section 38 prints subsection (5) after (3). Section 165 prints (6) and (7) after (4) and (5).
- Section 248 labels subsection 1 "(i)". Section 277 has no "(1)" label.
- Printed wording kept: "encourage of favour" (s.50(k)), "at anytime" (s.171(9)), "Schedule to to this Act" (s.277), and "; ." at the end of sections 30(2)(b), 65(b), 171 and 264(l).
- Corrected, not kept: the source copy prints "psycho tropic" and "psychotopic" (s.25(1)), "L.F.N. 20004" (s.30(2)(f)), "child,it" (s.45(2)), "c)" for paragraph (c) of s.65, "lo lake" (s.66), "(Iii)" for sub-paragraph (iii) of s.101(b), "oilier" twice (s.209(2)), "Stat Government" (s.224(2)), ".other" (s.253(3)) and "supercede" (s.274(1)); the text reads "psychotropic", "L.F.N. 2004", "child, it", "(c)", "to take", "(iii)", "other", "State Government", "other" and "supersede". Each is in the `fixes` list.
- Section 38 carries the source's own note "[Editorial Note: Subsection (4) omitted. Numbering as per Gazette.]".
- Section 277 prints "; ." after several definitions, closes some with no punctuation, and defines "contact order" twice.

Companies and Allied Matters Act 2020:

- Page A 91 (sections 125 to 127) is printed mirrored in the source PDF and is read in reverse.
- Spaces before punctuation are kept as printed. Section 443(3) prints "extra curia administrator".
- Corrected, not kept: "them,the" (s.126(1)(b)), "other- wise" (s.595(1)) and "Twelveth Schedule" (s.653(2)); the text reads "them, the", "otherwise" and "Twelfth Schedule". Each is in the `fixes` list.
- The italic label "(f)" carries a gap in the text layer and is closed in all 50 places it occurs.
- The 105 cross-headings between groups of sections are not reproduced; they are not part of any section.
- Cross-references the extractor could not match to a section are kept as printed (14).

Anti-Torture Act 2017:

- The arrangement of sections lists 13 sections; the body numbers 14, and the body is followed.
- Sections 5, 7 and 8 print a dash between the section number and "(1)". It is not reproduced.
- Sections 1(a) and 2(2)(a)(xiv) end " : and". Spaces before semicolons are kept as printed.
- The closing words of section 2(1) are their own paragraph, after paragraph (c).
- The scan prints most commas as full stops; each one corrected is in the `fixes` list.

Police Act 2020:

- Two Parts are numbered XV (Traffic Warden Service, and Police Public Complaints and Discipline) and none is numbered XVI. The cross-headings A to E inside Part VII are not reproduced.
- Section 104(1) has no full stop at its end.
- Marginal notes kept as printed: "Appointment tenure and removal" (s.7), "Where reasonable suspicion never exist" (s.54), "Instruction of traffic warden" (s.130).
- Printed wording kept: "Police of shall" (s.7(4)), "provisions this Act" (s.13(1)), "sections 4" (s.13(1)(b)), "section 51" (s.50(1)), "possession; or conveying" (s.49(2)(a)), "as the case may, for" (s.62(3)), "Administration of the Criminal Justice Act" (s.66), "everyday he visits" (s.89(1)(e)), "is be construed" (s.103), "member of the special constable" (s.106(4)(c)), "subsections (1) -(5)" (s.120(6)), "Commissioner of Police a State" (s.134) and "is deem to be service" (s.140(5)).
- Corrected, not kept: section 116(2) prints "Committtee"; the text reads "Committee". The entry is in the `fixes` list.
- Section 108(1) is garbled in print ("as police in that State", "breach of the has taken may reasonably") and is kept.
- Section 141 opens the definition of "Superintendent of Police" with a quotation mark and never closes it.
- Spaces before semicolons are kept where the scan shows them. The closing words of sections 55(3) and 106(3) are their own paragraphs.
- Each page of the scan carries a red watermark. It is painted out before OCR: a pixel whose red exceeds its green and its blue by more than 25 is made white.
- In this gazette a paragraph's later lines start at the left margin, so the extractor cannot tell them from closing words; the 42 it split are joined in the `fixes` list.

Employees' Compensation Act 2010:

- The source is the National Assembly's enrolled copy, headed "A Bill For". Its last pages carry the Clerk's certificate under the Acts Authentication Act and the President's assent of 17 December 2010, so it is the Act as passed and not a draft. The commencement bracket is blank in this copy, so `effective_date` is empty.
- The cover prints "Employee's Compensation Act, 2010"; section 74 gives the short title as "Employees' Compensation Act, 2010", and that is used.
- Sections 21, 51, 52 and 53 have no full stop after the section number. Section 38(1) has no full stop at its end.
- Section 32 has a subsection (2) and no "(1)" label. Section 39(1)(b) numbers a third item "(iii)" that reads as paragraph (c). Section 17(12) letters two runs of paragraphs (a) and (b). The closing words of section 71(2) are their own paragraph.
- A full stop is printed where a comma is expected in sections 9(8), 12(3), 38(4) and 53(3), and in the definitions of "employee", "monthly payments", "permanent partial disability" and "permanent total disability" in section 73.
- Printed wording kept: "reduction or earnings" (s.10(3)), "The employee" (s.11(c)), "monthly rate or compensation" (s.17(1)(b)(ii)), "is permitted to practises" (s.27(4)), "by a decision adopt" (s.43), "the Fund subsection (1)" (s.70(2)).
- Section 73 opens "member" with a double quotation mark and closes it with a single one, ends the definition of "Board" with a full stop and the definition of "reasonable hour" with nothing.
- The copy prints hyphens and short dashes alike before paragraphs; both are written as a hyphen. The naira sign is printed as ₦.
- Statute references printed beside the marginal notes ("Second Schedule", "Cap. M8 LFN. 2004", "Act No. 2, 2004") are not reproduced.
- Vision skipped five printed lines (in sections 17(7), 17(11), 26(5) and 53(3)). Each was found by counting the lines of ink on every page against the OCR rows, and is restored in the `fixes` list.

Pension Reform Act 2014:

- The source is the National Assembly's enrolled copy, headed "A Bill For", on the National Pension Commission's site. Its last pages carry the Clerk's certificate under the Acts Authentication Act and the President's assent, dated 1 July 2014 by hand over a typed "June". The commencement bracket is blank in this copy; the Official Gazette print (No. 4 of 2014) gives 1 July 2014, and `effective_date` takes it from there. The gazette scan found lacks page A 60, so it is not the source of the text.
- The copy still says "this Bill" in sections 10(1), 21(f), 113(5) and 116(1), in the definition of "Pension Fund Custodian" in section 120, and in the marginal note of section 119. Each is kept as printed.
- Section 21 letters its paragraphs (a), (b), (c), (d), (c), (d), (e), (f). Section 47 has a subsection (2) and no "(1)" label. The closing words of sections 16(2), 52, 74(2), 92(1), 103 and 104 are their own paragraphs.
- Printed wording kept: "this Bill t shall form" (s.10(1)), "employee;." (s.50(a)), "(Miscellaneous Provisions (Amendment) Act, 2012" with one bracket not closed (s.7(1)(d)), "shall be" with no dash before its paragraphs (s.52), no comma after "Trade Union Congress of Nigeria" (s.19(2)(d)(iv)), a comma at the end of the definition of "PIN" (s.120).
- The naira sign is printed as a struck N and is written ₦. Sections 59(1) and 91 print a plain "N", which is kept, as are the spaces printed inside some amounts.
- Dashes are written as hyphens. Labels and words the copy prints closed up ("(1)The") are given their space; each is in the `fixes` list.
- Statute references printed beside the marginal notes ("Cap. N88 LFN, 2004", "First Schedule") are not reproduced.
- Vision skipped six short last lines (in sections 5(1), 43(1), 45(f), 53(4), 63(c) and 66(c)) and two "(f)" labels (sections 57 and 86). Each was found by counting the lines of ink on every page against the OCR rows, and is restored in the `fixes` list.

Nigeria Tax Act 2025:

- The source is the Official Gazette print (No. 117 of 26 June 2025, Vol. 112, pages A 385 to A 599), set in PageMaker with a clean text layer. Its commencement note prints 1st January, 2026, and `effective_date` takes it from there.
- The Fourth Schedule (income tax rates for individuals, which section 58 applies) is kept. The First to Third and Fifth to Fourteenth Schedules are not extracted: a section that refers to one is held, the Schedule is not. "Section 58", printed under the Fourth Schedule's name, is not reproduced.
- The enacting words print "ENECTED"; they are outside the extracted text.
- The first Part of Chapter Two is numbered "PART 1" and the others in roman numerals. Chapters One and Two print a dash before their titles and Chapters Three to Nine do not. Sections 148 and 154 have no full stop after the section number.
- Printed wording kept: "deductable" (s.27(6)), "subsection 91 (1) (j) of section 91" (s.94), "subsection( 4 )" (s.97), "section(5) (2)(c)" (s.162), "user-data" (s.17), "field(s)" (s.85), "the rate under shall be reduced" with no full stop at its end (s.56), and "subsection of (1) of section 30" in the Fourth Schedule. Spaces before semicolons are kept as printed.
- The closing words of section 55 run on in the last paragraph's line and stay with it.
- The naira sign is printed as a struck N, which the text layer gives as a plain N. It is written ₦ before a figure: 16 amounts in the sections and 6 in the Fourth Schedule.
- Statute references printed beside the marginal notes ("First Schedule", "Cap. C21, LFN, 2004", "Act No. 32, 2022") are not reproduced.
- Corrected, not kept, each in the `fixes` list: "facili tating", "pr duced", "inrespect", "rspect", "91of", "o f", "collobration", "collabrotion", "chaerge", "advalorem", "(c)of" and "yeras"; "author-ised" and "special-ised", broken across two lines; and "PUR- POSES" and "ASCERTAIN- MENT" in two Part titles. The closing words of section 41(1), printed on a line of their own, are split from paragraph (b) there too.

Nigeria Tax Administration Act 2025:

- The file released is not the gazette's own print file. Its metadata names Canva as the program that made it: the gazette pages (A 257 to A 349) were re-exported with the text reset in another typeface and a diagonal watermark across each page. The page image and the text layer are the same text, so a slip in the re-export cannot be told from a slip in the gazette without the printed gazette, and none was found on a site that allows this use. A reviewer should check this file against the printed gazette first.
- The commencement note prints 26th June, 2025, and `effective_date` takes it from there. Press reports of the release give 1 January 2026 as the date the Act took effect. The file follows the copy.
- The Schedules are not extracted.
- Marginal notes kept as printed: "Issuance of Taxpayer Identification" (s.7) and "Use of Taxpayer Identification" (s.8), which end there; "tax Identification" (s.10); "Value Added Tax fiscalisation System" (s.23); "Making of assessments of TAX in upstream petroleum operations" (s.37); "Power to assess lands, buildings, books and documents" (s.58), where the arrangement of sections prints "access"; "Rejection of application for advance rulings" (s.74), where the arrangement prints "of advanced rulings"; "transaction or assets" (s.79); "Defaults in payments of mineral royalties" (s.123); "Official secrecy and confidentiality" (s.143), where the arrangement prints "Official secret". Section 145 is headed "Supremacy of this Act"; the arrangement calls it "Conflict with other laws".
- Printed wording kept: "shall under to the First Schedule" (s.3(2)), "a tax ID precondition" and "an exiting account" (s.8(2)), "made under to the Act" (s.13(2)(b)). Section 25(2) letters its paragraphs (a) to (e) and then (g), and its paragraph (d) has no closing stop. Sections 10(5), 13(2)(e), 21(4), 22(11) and 136(1) end without a stop.
- The closing words of the lists in sections 108, 114, 125, 130, 131, 132 and 133 run on in the last paragraph's line and stay with it. Those of sections 113 and 126 open a line of their own at the left edge and are split from the last paragraph in the `fixes` list.
- The naira sign is printed as a struck N in some amounts and a plain N in others. Both are written ₦ before a figure.
- Statute references printed beside the marginal notes ("First Schedule", "Cap. C23 LFN, 2004") are not reproduced.
- Corrected, not kept, each in the `fixes` list: in marginal notes, "Artifical" (s.46), "unathorised" (s.114), "Supemacy" (s.145), "companie s" (s.12), "Genera l" (s.127), and "Establish- ment" (s.87) and "Accountant- General" (s.80) broken across two lines; in the text, "₦1,000,000 .00or", "ofcrude", "designatedaccording", "beadded", "orany" and "asmay".

Consumer Lending Regulations 2025:

- The source is the Commission's own file, set as a supplement to the Official Gazette (pages B 1 to B 22) with the Gazette number, date and volume left blank. The commencement note prints 21st Day of July, 2025 and the Regulations were made at Abuja on the same day; `effective_date` takes it from there. Regulation 32 says they come into effect on the date of publication in the Federal Gazette, and the copy does not show that date. The file follows the copy.
- Schedules 1 to 5 (the forms and the lists of documents) and the making clause are not extracted.
- Regulations 2, 5, 6, 8, 9, 11 and 24 are printed without a marginal note and have no heading. The arrangement of regulations names regulation 5 "Objectives of the Regulation" and regulation 24 "Competition"; a heading is not taken from there.
- Regulation 7's marginal note is printed "Witnesses and evidence", where the arrangement prints "Eligibility and Registration". Kept as printed.
- Cross-references are kept as printed, and several point at the wrong number: "Regulation 11 above" (reg. 13(1)), "Regulation 12.5. above" (reg. 14(1)), "13.5" and "13.6" (reg. 14(6) and (7)), "regulation 23. above" (reg. 24(2)), "paragraph 24 and 24.2" (reg. 25(3)), "Regulations 26.2(b)" and "26.2(a)" (reg. 27(2)(c)) and "Regulation 26 above" (reg. 29).
- Printed wording kept: "thirtysix (36)" (reg. 16(3)), "nonrefundable" (reg. 15(2)), "fees )" (reg. 17(a)), "In these Regulation" (reg. 30), "where a defaulting undertaking is a" before "(a) a natural person" (reg. 27(2)). Regulation 24's paragraphs (a) to (d) are printed after its sub-regulation (2). Regulation 27(2)(a) prints its amount in figures only.
- The naira sign is printed as a struck N, which the text layer gives as a plain N. It is written ₦ before a figure.
- Corrected, not kept, each in the `fixes` list: words run together, "orparticipate" (reg. 4), "shallsubmit" (reg. 12(1)), "consumerand" (reg. 19), "guaranteesfairness" (reg. 22), "andsuch" (reg. 25(2)) and "meansthe" (reg. 30); and "Contract/ Agreement" (reg. 18) and "Lender/ Service Provider" (regs. 21, 22 and 25), where a slash at the end of a line was joined with a space. "(f )", printed with a space inside the label, is read as "(f)".

## The Laws of Nigeria collection (`ng/plac/`)

The Policy and Legal Advocacy Centre publishes a collection headed "2004 Laws of Nigeria" at [placng.org/lawsofnigeria](https://placng.org/lawsofnigeria/). It lists 546 Acts: 413 as HTML pages and 133 as PDF files, all retrieved on 29 November 2026. Of the 546, 452 are held (363 from pages, 89 from PDF files), 67 could not be read whole and are not held (39 pages, 28 files), and 27 are left out (11 pages, 16 files). Held with them are 78 instruments that a page or file prints after its Act: 76 regulations, rules, orders, warrants and directions, the Criminal Code, and the University of Benin Law.

Two manifests are the record of the collection: `tools/extract/sources/plac-laws-of-nigeria.json` for the pages and `tools/extract/sources/plac-laws-of-nigeria-pdf.json` for the PDF files. Each gives, for every Act held, its place in the collection (a page's number, `sn`, or a file's path, `pdf`), file, title, last section, the sha256 of the source, its notes, and the instruments printed with it, read or not; and every source not held, with the reason. A test checks each file in `ng/plac/` against them.

### Text state: unverified

Each file is the Act or instrument as its page or PDF file prints it. **Nobody has checked any of them for later amendment or repeal**, and an Act here may have been amended, replaced or repealed since. The collection is headed 2004, and it also holds some later Acts, such as the National Lottery Act, 2005. Each file says `status: unverified` and names its `collection`; the database keeps both.

The site treats these Acts differently from the laws in the table above:

- A provision of an unverified Act counts for six tenths of its rank in search, so a checked law that matches as well comes first.
- The model is told how many such Acts and regulations are held and is not given their names. Their provisions reach it marked "as published, not checked for later amendment or repeal", with the rule to say so once in a reply that relies on one, and to follow a listed law where both cover the point.
- The page shows the same warning under the text of such an Act.

Deletions that a held Act makes and that are **not** applied to these files, read from section 196 of the Nigeria Tax Act 2025:

- Oil and Gas Export Free Zone Act (the page's title; section 196(3) names the Oil and Gas Export Free Trade Zone Act, Cap. O5): sections 8 and 18(1)(a).
- National Agency for Science and Engineering Infrastructure Act: section 20(2)(b)(i) and (ii).
- Export (Incentives and Miscellaneous Provisions) Act: section 11(1).
- Federal Roads Maintenance Agency (Establishment, etc.) Act: section 14(1)(h).
- National Lottery Act, 2005: sections 35A, 35B and 35C. The page prints no such sections, so the file does not hold the amendment that inserted them either.

No other amending Act has been compared with these files.

### How a source is read

`tools/extract/html-act.ts` reads one Act from its printed lines. `tools/extract/html-acts.ts` reads the pages from their manifest and `tools/extract/pdf-acts.ts` the PDF files from theirs.

- The Arrangement of Sections at the head of the source gives every section's number and heading. The text must then give each of those sections in order, 1 to the last, each under its numbered heading. A source that does not is not held.
- A section added between two others keeps its letter, as section 2A. Where the Arrangement's own numbers run upwards with gaps, because sections were repealed and left out, the Act is read with the numbers the Arrangement prints. A section printed as repealed or deleted, with no text, is kept under its heading and noted.
- Printed lines are regrouped into paragraphs: a line joins the one before it until that one reaches a stop. A subsection printed on the end of the paragraph before it gets its own line, where its number is the next due.
- A section heading is kept as the text prints it. Where it differs from the Arrangement's, the difference is noted. A heading the source breaks over two lines is joined when the joined heading is the Arrangement's.
- A label misread in transcription is read by its place in the sequence: "(l)" or "(I)" where subsection (1) is due and (2) follows, "(S)" where (5) is due, "(1)" between paragraphs (k) and (m), "(0)" after (n). The text's notes give the count.
- A bracketed margin note that falls inside a sentence is moved to the end of its paragraph.
- Part headings are kept. Cross-headings printed between sections and running heads are left out, and the text's notes give the count. Rule lines are left out.
- The title is the Act's name with its year where its own citation section gives one. A file that opens on its Arrangement is titled by the line above its long title, or by its citation section where no title is printed. For 13 Acts the source's title is misprinted or differs from the citation section, and the manifest keeps it as `printed`; 4 instruments carry one too.
- `effective_date` is the date printed with "[Commencement.]" where the source prints one whole date. 57 files have none.

Three files carry a correction, each a config `fixes` entry made after reading the source. In the General Loan and Stock Act and the Public Officers Protection Act, a side heading printed on its own line after a margin note had been joined to the sentence before it. In the Criminal Code, an editorial list of sections printed after the Code had been joined to section 521, and is taken off.

Omitted from every file: the long title. Schedules are omitted, and so is subsidiary legislation printed with no Arrangement of its own. Each file's `coverage` says which of these its source prints: 322 files omit schedules and 83 omit subsidiary legislation, and 36 Acts say what is held on its own instead.

### How a PDF file is read

`tools/extract/pdf-blocks.ts` takes the file's text layer from poppler's `pdftohtml -xml -i -stdout`, which gives every run of text its place on the page and its font. Runs on one line are joined in reading order into a printed line, marked bold, italic or centred as the page sets it. Page numbers and lines repeated at the head or foot of the pages are left out, a title that runs over several lines above the Arrangement becomes one line, and the two hyphen characters a PDF can carry (U+2010 and U+2011) are written as the plain hyphen. The lines then go through the same reader as a page's.

The manifest names the poppler version it was read with, 26.03.0, and `pdf-acts.ts` writes nothing with another: a different version can place a run of text differently. A file whose pages are pictures of the print has no text layer and is not held. None of them is put through OCR.

### Instruments printed with an Act

After its sections a source may print the Act's schedules and its subsidiary legislation. An instrument there that carries an Arrangement of its own is read as the Act is, against that Arrangement, and held as a file of its own: 78 are, 14 from pages and 64 from PDF files. One with no Arrangement has nothing to be checked against and is not held.

- A regulation, rule, order, notice, bye-law, warrant or direction is `kind: regulation` at `norm_tier: 3`, a tier below its Act, and is cited as its title, "subsidiary legislation under" its Act. 76 are held, among them the Firearms Regulations, the Hire-Purchase Regulations, the National Industrial Court Rules, the Legal Practitioners (Disciplinary Committee) Rules and 13 sets of regulations printed with the National Agency for Food and Drug Administration and Control Act.
- A code or law that an Act sets out in its Schedule stays `kind: statute`: the Criminal Code (sections 1 to 521, the Schedule to the Criminal Code Act, whose sections the Act's own Arrangement lists under the Schedule's heading) and the University of Benin Law.
- The manifest lists every instrument a source prints with an Arrangement, read or not. 19 could not be read. 16 print no title above their Arrangement: one each with the Federal Universities of Agriculture Act, the Federal Universities of Technology Act, the National Open University Act, the Nigerian Defence Academy Act, the Nnamdi Azikiwe University Act, the Penal Code (Northern States) Federal Provisions Act, the University of Abuja Act, the University of Calabar Act, the University of Ibadan Act, the University of Ilorin Act, the University of Lagos Act, the University of Maiduguri Act, the University of Nigeria Act, the University of Port Harcourt Act, the Usmanu Dan Fodio University Sokoto Act and the Wages Boards and Industrial Councils Act. The other three are the statute printed with the Bayero University Act (no first paragraph is found after its Arrangement), the Oil in Navigable Waters Regulations (the Arrangement lists a schedule and the text shows none, so the last regulation may run into it) and the Weights and Measures Regulations (the numbered headings do not follow the Arrangement).
- One is left out: the Honours (Prison Services) Warrant printed with the Prisons Act is the same Warrant as the one held with the National Honours Act.

### Kept as printed

The sources carry misprints of their own, such as "ofthe" for "of the" in the heading of section 11 of the Federal Roads Maintenance Agency (Establishment, etc.) Act. They are kept. The manifests list 601 irregularities across 298 texts, each in the text's `notes`:

- 184 texts with labels read by their place in the sequence.
- 143 texts with cross-headings left out, and 5 with running heads left out.
- 96 places where a subsection number repeats or is out of order.
- 94 lines that the Arrangement misnumbers.
- 37 headings that differ from the Arrangement's.
- 22 sections with the wrong number over their heading, 10 with none, and 4 that open on the last line of the section before.
- 6 others: an Arrangement that skips a number, one that lists a section under another number, a section number with an asterisk, sections printed as repealed with no text, a text with no title printed, and one whose title is printed differently above its text.

### Sources not held

67 sources could not be read as sections running 1 to the last, 39 pages and 28 PDF files, and are not in the corpus. The manifests give the reason for each. A page is named by its number in the collection, a file by its name where that is not the Act's title.

- 34 where the numbered headings in the text do not follow the Arrangement, so where a section starts cannot be told. 28 pages: Education Tax Act (sn 127); Federal Polytechnics Act (sn 175); Foreign Judgments (Reciprocal Enforcement) Act (sn 193); Institute of Chartered Accountants of Nigeria Act (sn 207); Live Fish (Control of Importation) Act (sn 237); National Health Insurance Scheme Act (sn 304); National Human Rights Commission Act (sn 308); National Information Technology Development Agency Act (sn 412); National Institute for Cultural Orientation Act (sn 310); National Insurance Corporation of Nigeria Act (sn 316); National Mathematical Centre Act (sn 320); National Metallurgical Development Centre Act (sn 322); National Orientation Agency Act (sn 326); National Teachers' Institute Act (sn 340); Nigeria Christian Pilgrim Commission Act (sn 414); Nigeria Extractive Industries Transparency Initiative (sn 415); Nigerian Bank for Commerce and Industry Act (sn 351); Nigerian Communications Act (sn 355); Nigerian Education Bank Act (sn 361); Nigerian Export-Import Bank Act (sn 363); Nigerian Institute of Science Laboratory Technology Act (sn 406); Nigerian Legion Act (sn 376); Nigerian Maritime Administration and Safety Agency Act (sn 417); Nigerian Meteorological Agency (sn 408); Nigerian Minerals and Mining Act (sn 418); Nigerian Urban and Regional Planning Act (sn 394); Obafemi Awolowo University (Transitional Provisions) Act (sn 420); University of Jos Act (sn 536). 6 files: Copyright Act (`copyright.pdf`); Failed Banks (Recovery of Debts) and Financial Malpractices in Banks Act (`F2.pdf`); Insurance Act (`I17.pdf`); National Deposit Insurance Corporation Act (`N102.pdf`); National Population Commission Act (`N67.pdf`); Petroleum Act (`P10.pdf`).
- 11 files with no text layer, whose pages are scans: Abubakar Tafawa Balewa University, Bauchi Act (`A1.pdf`); Institute of Public Analysts of Nigeria Act; International Convention on Civil Liability for Oil Pollution Damage (Ratification and Enforcement) Act; International Convention on the Establishment of an International Fund for Compensation for Oil Pollution Damage 1971 as Amended (Ratification and Enforcement) Act (`INTERNATIONAL CONVENTION.pdf`); Lagos International Trade Fair Complex Management Board Act; National Drug Law Enforcement Agency Act; National Youth Service Corps Act; Nigerian Agricultural Insurance Corporation Act; Trade Marks Act; Trade Unions Act; World Meteorological Organisation (Protection) Act.
- 8 where the text gives fewer sections than the Arrangement lists. 6 pages: Consular Conventions Act (sn 80); National Industrial Court Act (sn 411); National Primary Health Care Development Agency Act (sn 331); National Steel Raw Materials Exploration Agency Act (sn 338); Nigerian Coal Corporation Act (sn 353); Nigerian College of Aviation Technology Act (sn 354). 2 files: Private Guard Companies Act (`P30.pdf`); River Basins Development Authorities Act (`R9.pdf`).
- 6 files where no section 1 is found after the Arrangement, each named as the collection lists it: Certain Political, Public and Judicial Office Holders (Salaries and Allowances, etc.); Electric Power Sector Reform Act, 2004; Extradition Treaty between Nigeria and South Africa (Ratification and Enforcement) Act; Federal Capital Territory Customary Court; Infrastructure Concession Regulatory Commission (Establishment, etc.); National Boundary Commission (Establishment) Act.
- 5 that print no Arrangement of Sections. 2 pages: Bills of Exchange Act (sn 50); National Theatre and the National Troupe of Nigeria Board Act (sn 341). 3 files: Corporate Bodies (Members' Emoluments) Act (`C30.pdf`); Merchant Shipping Act (`M11.pdf`); Recovery of Public Property (Special Provisions) Act (`R4.pdf`).
- 1 where sections have a heading and no text: Ahmadu Bello University (Transitional Provisions) Act (sn 28).
- 1 where more than a tenth of the headings differ from the Arrangement: Casino Taxation Act (sn 59).
- 1 where the Arrangement lists no sections: University of Nigeria Teaching Hospital Management Board Act (sn 540).

27 sources are left out, 11 pages and 16 files:

- Five held from their own source files: Land Use Act (sn 228, `ng/land-use-act.md`), Constitution of the Federal Republic of Nigeria (Promulgation) Act (`C23.pdf`, `ng/constitution-1999.md`), Child's Rights Act (`C50.pdf`, `ng/childs-rights-act-2003.md`), Labour Act (`L1.pdf`, `ng/labour-act.md`) and Matrimonial Causes Act (`M7.pdf`, `ng/matrimonial-causes-act.md`).
- Three pages that print the same page as another: Family Economic Advancement Programme (Establishment, etc.) Act (sn 178, the page of sn 162), National Council of Nigerian Vision (Establishment, etc.) Act (sn 362, the page of sn 290) and Trade Disputes (Essential Services) Act (sn 512, the page of sn 511).
- National Emergency Management Agency (Establishment, etc.) Act (sn 294): the same Act as sn 297, whose Arrangement of Sections is complete.
- National Primary Education Commission, etc., Act (`N68.pdf`): the file prints the National Population Commission Act, not the Act it is listed as.
- Electoral Act (`E6.pdf`): the file is headed "A Bill for an Act to repeal the Electoral Act 2006". It is a Bill with no sign of assent, and a Bill is never used.
- Three Acts repealed by section 493 of the Administration of Criminal Justice Act 2015, which is held: Administration of Justice Commission Act (sn 15), Criminal Procedure Act (`C41.pdf`) and Criminal Procedure (Northern States) Act.
- Nine Acts repealed by section 195 of the Nigeria Tax Act 2025, which is held: Capital Gains Tax Act (sn 57), Deep Offshore and Inland Basin Production Sharing Contracts Act (sn 114), Income Tax (Authorised Communications) Act (sn 201), Industrial Development (Income Tax Relief) Act (sn 203), Venture Capital (Incentives) Act (sn 548), Companies Income Tax Act (`C21.pdf`), Petroleum Profits Tax Act (`P13.pdf`), Stamp Duties Act (`S8.pdf`) and Value Added Tax Act (`V1.pdf`).
- Four Acts each repealed by the held Act that replaced it: Companies and Allied Matters Act (`C20.pdf`), by section 869 of the Companies and Allied Matters Act 2020; Police Act (`P19.pdf`), by section 139 of the Police Act 2020; Pension Reform Act (`P4.pdf`), by section 117 of the Pension Reform Act 2014; and Workmen's Compensation Act (`W6.pdf`), by section 72 of the Employees' Compensation Act 2010.

An Act is left out as repealed only where a held Act says so in a section that was read. No other Act in the collection has been checked for repeal.

## Not in this release

- **Most Alteration Acts of the Constitution.** Eight are applied: the Fifth Alteration Acts 2023 Nos. 1 to 6, 8 and 37. Everything else in the Constitution, the Legislative Lists and the Sixth Schedule's election tribunals among it, reads as it did in 2004, and no Alteration Act that was not read has been checked for changes to it. Not applied: the First, Second and Third Alteration Acts 2010, found on placng.org, a permitted site, and not downloaded or checked for the assent; the Fourth Alteration Acts 2017 (Nos. 4, 9, 16, 21 and 27), of which no copy was found on a site that allows this use; and the Fifth Alteration Acts 2023 Nos. 9, 10, 12, 15, 16, 17, 23, 32 and 34, found on placng.org and not downloaded. The consolidated "Updated" Constitution on placng.org and faolex.fao.org is an editor's compilation, not an assented copy, so it is not a source for applying an alteration.
- **Administration of Criminal Justice Law 2017 (Kaduna).** The signed copy on kdsg.gov.ng (sha256 `fe4aac3640d9571bcd14e720c07175b2a193a0eeeba71ca0dd52d10c51088871`, 230 page images) reads cleanly but is not whole: printed pages 156 and 157 are absent, so section 484 breaks off after subsection (8)(c) and section 485(1) to (5) are gone, and printed page 128 is scanned twice. A text that cannot run in sequence to its last section (493) is not ingested. It needs a complete copy.
- **Violence Against Persons (Prohibition) Act 2015.** The copy on nhrc.gov.ng is an authenticated copy of the Bill as passed, with the Clerk's certificate and the President's assent of May 2015, but it is incomplete: the scan of its page 18 is cut off at the top, so sections 36 and 37 and the opening of section 38 are not in the file. The sections cannot be checked to run 1 to 48, and it is not held. It needs a complete copy. By its section 47 the Act "applies only to the Federal Capital Territory, Abuja"; it reaches a state only through that state's own law.
- **Discrimination Against Persons with Disabilities (Prohibition) Act 2018.** The copy on nhrc.gov.ng is the harmonised Bill as adopted by the Senate on 28 March and 21 November 2018, with no assent. A Bill is never used; it needs a copy that shows the assent.
- **Federal Competition and Consumer Protection Act 2018.** The copy on fccpc.gov.ng is a scan of the Official Gazette print (No. 18 of 1 February 2019, Vol. 106, pages A 1 to A 96), saved at low resolution and compressed hard. OCR left about one word in twelve unreadable, and the page image does not settle them: strokes are worn away, so a comma cannot be told from a full stop and some words can only be guessed from the sense. No second copy was found to check a reading against. It needs a cleaner copy.
- **National Minimum Wage Act 2019 and its 2024 amendment.** No copy was found on a site that allows this use, and no official copy of the 2024 amendment was found at all.
- **Recovery of Premises Act (FCT).** The only copy found is a watermarked photograph of a book.
- **Wills Law.** The copies found are behind a paywall.
- **The rest of the Laws of Nigeria collection.** The 67 pages and files listed above that could not be read whole, 11 of them scans; the 19 instruments that could not be read; the schedules of the Acts that are held; and subsidiary legislation printed with no Arrangement of its own.
- **A check of the collection against later law.** See "Text state: unverified" above.
- **Court judgments.** NigeriaLII, AfricanLII and gazettes.africa mark their pages `ai-input=no`, lawnigeria.com disallows AI crawlers, and no permitted source of Nigerian judgments was found on a second search. The file format and the citation format for judgments are in place.

## Regenerating

```bash
pdftotext -layout act.pdf act.txt
node tools/extract/text-layer.ts act.txt tools/extract/sources/acja-2015.json corpus/ng/acja-2015.md
```

The Laws of Nigeria collection is read from saved sources: one `<sn>.html` per page, and each PDF file at its `pdf` path. A manifest names each source and its sha256. Each run is given the other manifest, so that no file name or citation prefix is used twice:

```bash
node tools/extract/html-acts.ts pages/ tools/extract/sources/plac-laws-of-nigeria.json corpus/ng/plac tools/extract/sources/plac-laws-of-nigeria-pdf.json
node tools/extract/pdf-acts.ts pdfs/ tools/extract/sources/plac-laws-of-nigeria-pdf.json corpus/ng/plac tools/extract/sources/plac-laws-of-nigeria.json
```

`pdf-acts.ts` needs poppler's `pdftohtml` in the version its manifest names.

Other layouts have their own copy of the extractor: `text-layer-parts.ts` (a Part heading on two lines), `text-layer-scan.ts` (a scan's embedded OCR text layer) and `gazette-bbox.ts` (a gazette whose marginal notes alternate sides, read from `pdftotext -bbox-layout`).

`gazette-bbox.ts` reads the page geometry, not the text file:

```bash
pdftotext -bbox-layout act.pdf act.html
node tools/extract/gazette-bbox.ts act.html tools/extract/sources/nigeria-tax-act-2025.json corpus/ng/nigeria-tax-act-2025.md
```

Each of its options is off unless a config sets it, so a config written earlier gives the same file. `nairaSign` writes ₦ for the N printed straight before a figure. `keepSchedules` keeps a named schedule after the sections. `divisionWraps` joins a Chapter or Part title that runs over a line, `joinBrokenWords` joins a word broken with a hyphen where the dictionary knows the whole word, and `letteredWraps` and `wrapsRunOn` tell a cross-reference carried onto a new line ("(j) of this Act") from a new paragraph. `dedentAfterStop` is for a copy whose paragraphs wrap back to the left edge: a line there closes a lettered paragraph only where the text has reached a stop. `noteGap` sets the largest gap between two lines of one marginal note, `noteLinesAcross` reads the pieces of one note line from left to right where a body line has taken the first of them, and `splitRows` splits a row that runs the end of one section into the start of the next. `pageLetter` is the letter printed before the page number in the running head, "A" for an Act unless set and "B" for subsidiary legislation, and `noteAbove` is for a copy that sets a marginal note in the gap above its section, where it would otherwise go to the line before. `textFixes` corrects a piece of text on every row before layout, such as a paragraph label printed "(f )". `fixes` are applied after the naira sign is written, so an entry writes ₦.

Scanned sources go through `tools/extract/ocr.swift` (macOS Vision) and `tools/extract/ocr-layout.ts`, which applies the config's `alterations` list (amending Acts) after its `fixes`. The Constitution's Schedules, which are lists and tables with no marginal notes, go through `tools/extract/ocr-schedules.ts`: it reads the config's `schedules` block (its own `start`, `end`, `drop`, `tables`, `preFixes`, `fixes` and `alterations`), adds the Schedules after the last section of the corpus file already written, and rewrites the front matter. Their pages (133 to 164) were read with `ocr --revision 2 --bands 4`, which reads each page in four bands so that small print in a table is not lost. A gazette scan sets `columns` and `leftEdge` in its config; one that prints its marginal notes on alternating sides, a running header on every page and cross-headings between sections also sets `marginLeft`, `headerRow` and `drop`. The Constitution's config sets `divisionTitle` (the title of a Chapter or Part is printed on the line under its number), `headingWraps` (a section heading that runs over a line) and `preFixes` (corrections to an OCR row that must be right before layout, such as a misread section number). The Kaduna Penal Code Law prints its section numbers left of the body and its marginal notes close against it: its config gives `leftEdge` as a number (the body's left edge as a fraction of page width, the same on every page), and its pages were read with `ocr --notes X`, which cuts a body line at the word where the marginal note beside it starts and reads the note column again, and `ocr --labels X0,X1`, which reads a strip of the page again for paragraph labels the full-page pass dropped. The front matter's `extraction` line records the values used. Vision's default recognition model (revision 3) fails on some Macs with an `e5rtError`; `ocr --revision 2` uses the previous model, and the source config records which one was used. Run one OCR process at a time: parallel runs overload the Neural Engine compiler and hang.

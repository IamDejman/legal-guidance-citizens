# Guides

A guide is a written answer to one kind of situation, for example "Can I be arrested in place of
a suspect?". It gives the direct answer, the conditions and exceptions, what a person can do, and
the provisions it rests on. Guides inform. They do not advise on any one person's facts.

No model writes or rewrites a guide at question time. A question is matched to a guide by its
wording, and the guide is shown as written with the cited provisions beneath it.

## Rules

- Every guide rests on provisions in `corpus/`. `cites` lists them, and the tests fail if a
  citation does not resolve to corpus text.
- A guide says only what its cited provisions say. Section numbers stay out of the prose, since
  the provisions are shown with it.
- `drafted_by` names who drafted it. `ai-draft` means a language model drafted it from the cited
  provisions. `approved_by` is set by a lawyer who did not draft it. Until then the guide is
  shown as Unreviewed.
- `asks` lists other ways people put the question, in English and Pidgin, split by ` | `.
  It is used for matching only and is never shown.

## Format

    ---
    slug: arrest-in-place
    title: Can I be arrested in place of a suspect?
    topic: Arrest
    language: en
    cites: ACJA 2015 s.7 | CFRN 1999 s.46(1)
    asks: they took my father because of my brother | ...
    drafted_by: ai-draft
    ---

    ## Answer

    One or two sentences.

    ## Conditions

    - One condition or exception per line.

    ## What to do now

    - One step per line.

Guide text is licensed CC BY 4.0, the same as the evaluation set.

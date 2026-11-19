# Legal guidance for Nigerian citizens

Open infrastructure for answering everyday legal questions from Nigerian law, in English, Nigerian Pidgin, Hausa, Yoruba and Igbo, with a citation for every statement. This repository is the public slice: the corpus schema, a first corpus release on arrest and police custody, a first evaluation set, and a read-only demo. The full plan is in [PLAN.md](PLAN.md).

## Status

Early and unreviewed. Read this before using anything here.

- **Corpus text is unreviewed.** It is machine-extracted and waiting for its second human check. See [corpus/README.md](corpus/README.md).
- **Evaluation items are candidates.** All 44 carry `approved: false` until the founder has reviewed them. The Pidgin questions need a native-speaker pass.
- **Written answers are unreviewed drafts.** All 19 guides in `guides/` were drafted by an AI from the corpus text and no lawyer has approved one. The review status is kept in the data and not shown on the page. See [guides/README.md](guides/README.md).
- **The demo informs, it does not advise.** With an Anthropic API key set, an AI writes each reply from the whole corpus, and code removes any citation that is not in it. Without one it shows the matching guide and provisions. No accounts, no stored questions.
- **Page translations are unchecked.** The Hausa, Yoruba and Igbo words on the page were machine-translated and back-translated, and need a native speaker's review.
- **Not yet in the corpus:** Police Act 2020 and Anti-Torture Act 2017, for the reasons given in the corpus README.

## What is here

| Path | What | Licence |
| --- | --- | --- |
| `corpus/` | Constitution 1999 Chapter IV and the Administration of Criminal Justice Act 2015, as diffable text | CC0 1.0 |
| `guides/` | 19 written answers to common situations, each resting on cited corpus provisions | CC BY 4.0 |
| `evals/` | 44 questions (22 scenarios, English and Pidgin) with expected action, required citations and a reference answer, 73 questions for guide matching, and the baseline the gate holds | CC BY 4.0 |
| `migrations/` | Postgres schema: jurisdictions, norm tiers, versioned instruments, provisions, conflicts, amendments, texts, retrieval chunks | Apache-2.0 |
| `contacts/` | Legal Aid Council head office and state offices, police and human rights complaint lines, emergency number | CC0 1.0 |
| `config/` | Which model writes replies | Apache-2.0 |
| `src/`, `tools/`, `test/` | Ingest, search, evaluation runner, demo server, extraction tools, tests | Apache-2.0 |

Conversations, user data, escalation content and the held-out evaluation split are never published.

## Run it

Needs Node 24 or later. No build step and no database to install: without `DATABASE_URL` it runs on an in-process Postgres (PGlite).

```bash
npm install
```

```bash
npm start
```

```bash
npm test
```

```bash
npm run eval
```

`npm start` serves the demo on http://localhost:3000. Set `DATABASE_URL` to use a Postgres server with pgvector, and `npm run ingest` to load the corpus into it. Set `TRUST_PROXY=1` only behind a proxy that sets `X-Forwarded-For`.

Other environment variables:

- `ANTHROPIC_API_KEY` turns the AI chat on.
- `AI=off` forces it off.
- `CHAT_DAILY_LIMIT` sets the replies the service writes per UTC day, default 500.
- `MODEL_GENERATE` is `provider:model` and replaces the default from `config/models.json`.

`npm run eval -- --gate` exits with an error when any number below falls under [evals/baseline.json](evals/baseline.json). CI runs it on every pull request.

## How an answer is made

With AI on:

1. The system prompt holds every provision in the corpus, the guides as notes and the help directory. It is the same for every conversation, so it is cached for an hour and each reply pays only for the conversation. Personal numbers and emails are removed from the conversation first.
2. Claude Haiku 5.5 writes the reply in the language of the latest message, citing each legal statement as `[ACJA 2015 s.6(2)]`. Act names stay in English in every language.
3. A filter in code drops any citation that is not a provision in the corpus, and any contact marker that is not in the directory. Each cited provision and contact is sent to the page just before the text that cites it, so the citation opens the full provision and the contact shows as a card with its numbers.

With AI off:

1. The question is matched to a guide by the words they share, after everyday and Pidgin words are mapped to statute words ([src/lexicon.ts](src/lexicon.ts)). A guide is shown only when the match is clear.
2. When it is not clear, up to three guides are offered as choices.
3. The closest provisions are always shown, with their source.

Not built yet from the plan: question classification, self-grading and answer provenance records. Questions are sent to Anthropic, in the United States, to write replies. The page says so under the message box before the first message, and sending is taken as agreement. Without AI, no language model is involved, so an answer cannot contain law that is not in a guide a person can read and approve. The cost is that wording far from a guide's phrasings gets choices or provisions, not a written answer.

## Baseline

Retrieval: the share of each item's required citations found in the top 5 results of lexical search with the lexicon.

| Language | recall@5 | Items with every citation retrieved |
| --- | --- | --- |
| English | 0.59 | 13 of 20 |
| Pidgin | 0.56 | 12 of 20 |

Without the lexicon both were 0.22. The lexicon was written after reading these same questions, so the lift on unseen questions will be smaller.

Guide matching, from [evals/guide-matching.jsonl](evals/guide-matching.jsonl). "Right" means the correct guide for a question that has one, or no guide for a question that has none.

| Split | Questions | Right | Wrong guide | Unanswered |
| --- | --- | --- | --- | --- |
| Tuned (matcher was adjusted on these) | 39 | 29 | 1 | 9 |
| Held out | 34 | 17 | 0 | 17 |

On the held-out split, 7 of the 24 questions that have a guide matched it directly, and 12 more were offered the right guide among the choices. All 10 that have no guide got none. The held-out split was read once before a final change to the stop words, so it is close to held out, not untouched. Both sets are small, so differences of one or two items are noise.

## Design rules that are enforced in code

- A corpus version is immutable, and is published only when a reviewer other than its author is recorded.
- Every provision has canonical English text; translations are separate rows with their own review status.
- Search reads published text only in `live` scope. The demo reads drafts.
- Questions reach the demo in the request body, never in the URL, and are not logged.
- Every citation in a guide must resolve to corpus text, or the server does not start. A guide cannot be approved by the person who drafted it.
- The demo allows 30 questions a minute per address and a daily cap on AI replies, and its content security policy allows no inline script or style and no third-party origin.

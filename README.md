# Legal guidance for Nigerian citizens

Open infrastructure for answering everyday legal questions from Nigerian law, in English and Nigerian Pidgin, with a citation for every statement. This repository is the public slice: the corpus schema, a first corpus release on arrest and police custody, a first evaluation set, and a read-only demo. The full plan is in [PLAN.md](PLAN.md).

## Status

Early and unreviewed. Read this before using anything here.

- **Corpus text is unreviewed.** It is machine-extracted and waiting for its second human check. See [corpus/README.md](corpus/README.md).
- **Evaluation items are candidates.** All 44 carry `approved: false` until the founder has reviewed them. The Pidgin questions need a native-speaker pass.
- **The demo retrieves, it does not advise.** It returns matching provisions with their citations. No language model, no accounts, no stored questions.
- **Not yet in the corpus:** Police Act 2020 and Anti-Torture Act 2017, for the reasons given in the corpus README.

## What is here

| Path | What | Licence |
| --- | --- | --- |
| `corpus/` | Constitution 1999 Chapter IV and the Administration of Criminal Justice Act 2015, as diffable text | CC0 1.0 |
| `evals/` | 44 questions (22 scenarios, English and Pidgin) with expected action, required citations and a reference answer | CC BY 4.0 |
| `migrations/` | Postgres schema: jurisdictions, norm tiers, versioned instruments, provisions, conflicts, amendments, texts, retrieval chunks | Apache-2.0 |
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

`npm start` serves the demo on http://localhost:3000. Set `DATABASE_URL` to use a Postgres server with pgvector, and `npm run ingest` to load the corpus into it.

## Baseline

`npm run eval` measures retrieval only: the share of each item's required citations found in the top 5 results of plain lexical search.

| Language | recall@5 | Items with every citation retrieved |
| --- | --- | --- |
| English | 0.22 | 5 of 20 |
| Pidgin | 0.22 | 4 of 20 |

The misses are vocabulary gaps between how people ask and how statutes are written ("family" and "next of kin", "locked up" and "detained"). This is the number that query rewriting and embedding retrieval in the plan have to beat. The set is small, so differences of one or two items are noise.

## Design rules that are enforced in code

- A corpus version is immutable, and is published only when a reviewer other than its author is recorded.
- Every provision has canonical English text; translations are separate rows with their own review status.
- Search reads published text only in `live` scope. The demo reads drafts and labels them Unreviewed.
- Questions reach the demo in the request body, never in the URL, and are not logged.

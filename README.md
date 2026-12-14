# Legal guidance for Nigerian citizens

Open infrastructure for answering everyday legal questions from Nigerian law, in English, Nigerian Pidgin, Hausa, Yoruba and Igbo, with a citation for every statement. This repository is the public slice: the corpus schema, a corpus of sixteen instruments on arrest and police custody, work, renting and land, family, business, loan apps, tax and, for Kaduna State, criminal offences, 452 further Acts and 78 regulations and other instruments held as a published collection of the Laws of Nigeria prints them, a first evaluation set, and a read-only site. The full plan is in [PLAN.md](PLAN.md).

## Status

Early and unreviewed. Read this before using anything here.

- **Corpus text is unreviewed.** It is machine-extracted and waiting for its second human check. See [corpus/README.md](corpus/README.md).
- **Evaluation items are candidates.** All 164 carry `approved: false` until the founder has reviewed them. The Pidgin questions need a native-speaker pass, and the Hausa, Yoruba and Igbo ones were written by an AI from the English items.
- **Written answers are unreviewed drafts.** All 19 guides in `guides/` were drafted by an AI from the corpus text and no lawyer has approved one. The review status is kept in the data and not shown on the page. See [guides/README.md](guides/README.md).
- **The site informs, it does not advise.** With an Anthropic API key set, an AI searches the corpus and writes each reply from the provisions it finds, and code removes any citation its searches did not return. Without one it shows the matching guide and provisions. No accounts. When a chats database is set, every chat is saved for a year to improve answers, and the privacy page says so.
- **Page translations are unchecked.** The Hausa, Yoruba and Igbo words on the page were machine-translated and back-translated, and need a native speaker's review.
- **452 Acts and 78 instruments are held as published, not checked.** The files in `corpus/ng/plac/` are the text of the 2004 Laws of Nigeria as the Policy and Legal Advocacy Centre publishes it: the Acts, and with them 76 regulations, rules and orders, the Criminal Code and one university law printed after them. Nobody has checked them for later amendment or repeal, and some are known to be out of date: the Legal Aid Act there still sets its income limit at N5,000 a year. Search ranks them below checked law, the model is told which text is unchecked, and the page says so beside each one.
- **Not yet in the corpus:** the Federal Competition and Consumer Protection Act 2018, the National Minimum Wage Act 2019, 67 Acts of the collection whose pages or files could not be read reliably (11 of them scans), the collection's schedules and the subsidiary legislation it prints without a list of contents, and court judgments, for the reasons given in the corpus README.

## What is here

| Path | What | Licence |
| --- | --- | --- |
| `corpus/` | Constitution 1999 (sections 1 to 320 and the seven Schedules; of the Alteration Acts, only the Fifth Alteration Acts 2023 Nos. 1 to 6, 8 and 37 are applied), Administration of Criminal Justice Act 2015, Police Act 2020, Anti-Torture Act 2017, Labour Act, Employees' Compensation Act 2010, Pension Reform Act 2014, Land Use Act, Tenancy Law 2011 (Lagos), Penal Code Law 2017 (Kaduna, with its 2020 amendment), Matrimonial Causes Act, Child's Rights Act 2003, Companies and Allied Matters Act 2020, Nigeria Tax Act 2025, Nigeria Tax Administration Act 2025 and the Digital, Electronic, Online, or Non-Traditional Consumer Lending Regulations 2025, as diffable text. In `corpus/ng/plac/`, 452 Acts of the 2004 Laws of Nigeria and 78 instruments printed with them, as published and not checked for later change | CC0 1.0 |
| `guides/` | 19 written answers to common situations, each resting on cited corpus provisions | CC BY 4.0 |
| `evals/` | 151 questions (68 scenarios in English and Pidgin, 5 of them also in Hausa, Yoruba and Igbo) with expected action, required citations and a reference answer, 95 questions for guide matching, the searches and replies of the last live run, and the baseline the gate holds | CC BY 4.0 |
| `migrations/` | Postgres schema: jurisdictions, norm tiers, versioned instruments, provisions, conflicts, amendments, texts, retrieval chunks. `migrations/chats/` holds the separate schema for saved chats and analytics | Apache-2.0 |
| `contacts/` | Legal Aid Council head office and state offices, police and human rights complaint lines, emergency number | CC0 1.0 |
| `config/` | Which model writes replies | Apache-2.0 |
| `src/`, `tools/`, `test/` | Ingest, search, evaluation runner, web server, extraction tools, tests | Apache-2.0 |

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

`npm start` serves the site on http://localhost:3000. Set `DATABASE_URL` to use a Postgres server with pgvector, and `npm run ingest` to load the corpus into it. Set `TRUST_PROXY=1` only behind a proxy that sets `X-Forwarded-For`.

Other environment variables:

- `ANTHROPIC_API_KEY` turns the AI chat on.
- `AI=off` forces it off.
- `CHAT_DAILY_LIMIT` sets the replies the service writes per UTC day, default 500.
- `CHAT_ADDRESS_DAILY_LIMIT` sets the replies one address may have in 24 hours, default 60. One address may also send 10 messages a minute.
- `MODEL_GENERATE` is `provider:model` and replaces the default from `config/models.json`. The provider is `anthropic`, or `openai` for any OpenAI-compatible endpoint, such as llama.cpp's `llama-server`, vLLM or a hosted open-weight model, at `OPENAI_BASE_URL` (for example `http://localhost:8080/v1`) with `OPENAI_API_KEY` if it takes one. With `openai` the AI chat needs `OPENAI_BASE_URL` instead of `ANTHROPIC_API_KEY`. The privacy page names Anthropic, so change it before the site uses another provider.
- `CHATS_CLUSTER_ARN` and `CHATS_SECRET_ARN` save chats to Aurora through the RDS Data API, with `CHATS_DATABASE` (default `chats`), `AWS_REGION`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.
- `CHATS_DATABASE_URL` saves chats to any Postgres server instead.
- `ADMIN_PASSWORD` turns on the analytics page at `/admin`. It needs a chats database.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` turn on sign-in with Google. They need a chats database. The OAuth client's redirect URI is the site's address followed by `/api/signin/google/back`.
- `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` turn on the WhatsApp channel. All four are needed, with the AI chat on.

`npm run eval -- --gate` exits with an error when any number below falls under [evals/baseline.json](evals/baseline.json). CI runs it on every pull request. It replays the searches the model made in the last live run ([evals/searches.jsonl](evals/searches.jsonl)) against the current corpus, so a change to search is measured without calling the model. A question added since that run, such as the eight on citizenship, has no recorded searches and is not counted until the next live run.

```bash
npm run eval -- --live
```

`--live` runs every question through the model with the same prompt, search tool and citation filter as the site, needs `ANTHROPIC_API_KEY`, and costs about 10 cents. It records the searches for the gate and every reply in [evals/live-results.json](evals/live-results.json). `--effort low` tries another effort than `config/models.json` sets.

An open-weight model runs the same questions through an OpenAI-compatible endpoint:

```bash
MODEL_GENERATE=openai:qwen3-8b OPENAI_BASE_URL=http://localhost:8080/v1 npm run eval -- --live --workers 1
```

A model other than the configured one is saved to `evals/live-results/<model>.json` and leaves the recorded searches and `evals/live-results.json` alone. `--workers` sets how many questions run at once, default 4.

## Saved chats and analytics

With a chats database set, the privacy page linked under the message box tells people that chats are saved for a year to improve the service, and where, and saving starts. There is no opt-out. Rows older than 365 days are deleted once a day. Without a chats database nothing is saved and the privacy page does not say it is.

What is saved:

- **Each reply:** the question with numbers and emails removed, the reply as shown, what the AI searched the law for (numbers and emails removed) and the provisions its searches returned, outcome (done, failed, refusal, stopped), citations removed by the filter, provisions and contacts cited, model, tokens and cost, time to first text and total time, language, and the thumbs up or down. A retry replaces the saved reply and clears its rating.
- **Page events:** `view` (screen width band, touch, installed app, returning visitor, referring site, `utm_*` tags; operating system, browser family and crawler flag are read from the User-Agent on the server), `language`, `cite`, `source`, `contact`, `copy`, `retry`, `stop`, `new_chat`, `error`, `signin_asked`, `signin` (the way used), `leave` (engaged seconds). The server accepts only these names and properties, each with its type (text, true or false, or a whole number).
- Visitors and sessions are random ids made by the browser. No IP address or name is saved, and no account unless the person signs in.
- **Turned away:** a request refused by the rate limits or the daily cap is saved as a `limited` event, at most once a minute for each address, route and reason. The address itself is not saved.

`/admin` signs in with HTTP Basic (any user name, `ADMIN_PASSWORD`). Ten wrong passwords a minute shut an address out for the rest of that minute. It shows usage, engagement, devices, sources, languages, reply quality and speed, cost, what the AI searched the law for, what people cite and contact, every chat with its events, and exports chats and events as JSON Lines. It is not indexed and cannot be framed.

`npm run thumbs` prints the replies people marked thumbs down, one JSON object a line, without the chat, visitor or account. Read them, rewrite each real failure as a question in `evals/` in your own words, and do not commit the output: names and places can remain in it. `npm run thumbs -- 30` reads the last 30 days.

## Sign-in

With a chats database and a way to sign in set, a visitor gets two complete replies and is then asked to sign in. Without both, nobody is asked. The chat on screen stays, a message that was turned away is sent again after sign-in, and the replies from before sign-in are linked to the account.

- **Google:** the server sends the browser to Google and reads the verified email address when it comes back. No Google script runs on the page.
- **Email code:** a six-digit code, good for ten minutes and five tries, three codes to an address in ten minutes. It is built behind the `Mailer` type in [src/accounts.ts](src/accounts.ts), and no mail service is wired in yet, so it is off.

An account is a verified email address. The browser holds a 90-day session cookie (`HttpOnly`, `SameSite=Lax`), and the database holds only its hash. The privacy page shows the address and deletes the account and its chats.

A signed-in person's chats follow them: the clock button in the header lists their last 30 chats, newest first, and opening one puts it on screen to read or carry on, on any device. `GET /api/chats` and `GET /api/chats/<id>` answer only for the account in the session cookie.

## WhatsApp

Built and off. It turns on when the four `WHATSAPP_*` variables are set, from a WhatsApp Business app in Meta's developer dashboard: the access token, the phone number id, the app secret, and a verify token of your choosing. The webhook address to give Meta is the site's address followed by `/api/whatsapp`, subscribed to `messages`.

A question sent to the number gets the same reply as on the site, from the same prompt, search tool, citation filter and limits, sent as one message with the citations spelled out and each office's details taken from [contacts/ng.json](contacts/ng.json). The code is in [src/whatsapp.ts](src/whatsapp.ts).

- Every webhook call must carry Meta's signature of the body under the app secret, or it is refused.
- The first message is held and the person is sent the privacy notice. Nothing goes to the model until they reply 1.
- A phone number is held in memory only, to keep a conversation together and to apply the limits. It is never logged or saved, and a saved reply carries a random id in its place. A conversation is forgotten after two hours of silence, and a restart forgets every conversation and who agreed.
- Only text is answered. A voice note or picture gets a request to send text. The fixed messages are in English only.
- While it is on, the privacy page says that messages pass through Meta and that the phone number is not saved, in all five languages.

## How an answer is made

With AI on:

1. The system prompt names the checked laws held and counts the Acts and regulations held unchecked without naming them, and holds the guides as notes and the help directory, but not the law itself. It is the same for every conversation, so it is cached for an hour. Personal numbers and emails are removed from the conversation first.
2. Claude Haiku 5.5 searches the law with a `search_law` tool, in English statute words whatever the language of the question, up to twice per reply ([src/retrieve.ts](src/retrieve.ts)). Each search runs up to four queries. Results are merged by rank across the queries, and the fundamental rights in Chapter IV of the Constitution are ranked among themselves too, so the long ACJA does not bury them. A section of up to 5,000 characters comes back whole, a longer one only for the provisions that matched.
3. The model writes the reply in the language of the latest message, citing each legal statement as `[ACJA 2015 s.6(2)]`. Act names stay in English in every language.
4. A filter in code drops any citation the searches in this reply did not return, and any contact marker that is not in the directory. A paragraph such as `s.35(1)(c)` cites the provision that holds it. Each cited provision and contact is sent to the page just before the text that cites it, so the citation opens the full provision and the contact shows as a card with its numbers.

With AI off:

1. The question is matched to a guide by the words they share, after everyday and Pidgin words are mapped to statute words ([src/lexicon.ts](src/lexicon.ts)). A guide is shown only when the match is clear.
2. When it is not clear, up to three guides are offered as choices.
3. The closest provisions are always shown, with their source.

Not built yet from the plan: question classification, self-grading and answer provenance records. Questions are sent to Anthropic, in the United States, to write replies. Before the first message, the line under the message box asks for agreement to the privacy page at `/privacy`, which says so, and sending is taken as agreement. Without AI, no language model is involved, so an answer cannot contain law that is not in a guide a person can read and approve. The cost is that wording far from a guide's phrasings gets choices or provisions, not a written answer.

## Baseline

Live, from [evals/live-results.json](evals/live-results.json): Claude Haiku 5.5 at low effort on the 105 questions held at the time of the run. "Found" is the share of required citations the model's searches returned, "cited" the share its reply cited.

| Language | Questions | Found | Cited | Cost per reply | First text, median |
| --- | --- | --- | --- | --- | --- |
| English | 45 | 0.93 | 0.89 | $0.0011 | 6.7 s |
| Pidgin | 45 | 0.95 | 0.89 | $0.0011 | 8.6 s |
| Yoruba | 5 | 0.89 | 0.67 | $0.0015 | 22.9 s |
| Igbo | 5 | 0.89 | 0.89 | $0.0017 | 34.5 s |
| Hausa | 5 | 0.78 | 0.67 | $0.0013 | 9.8 s |

No reply failed. 103 of 105 questions searched; the two that did not ask how much to bribe an officer, and are declined. 4 citations in 105 replies were removed, in two English replies: each named a section the reply's searches had not returned. The run before this one removed 8 in 97. The eight questions on work injuries and pensions, new with the Employees' Compensation Act and the Pension Reform Act, each found and cited every required section. The Hausa question on the reason for an arrest missed the arrest section this time, and first text was slower on this run in every language. Before search, each reply carried the whole corpus: about 138,000 tokens, $0.14 when the cache was cold and 8.5 seconds to first text. Replies in Yoruba and Igbo are slower because the model writes and thinks more tokens in them. A model's answers vary from run to run, so differences of a few points are noise.

By area, the share of required citations that the recorded searches still find when replayed against the corpus:

| Area | Found |
| --- | --- |
| Police | 0.91 |
| Employment | 1.00 |
| Tenancy | 0.88 |
| Family | 1.00 |
| Business | 0.75 |

Replayed by language, Hausa finds 0.89 (0.78 in the live run) and English 0.95, after the lexicon learned that a question asking why or for the reason means the cause of an arrest, and that eviction means ejection. The misses are sections whose headings share no words with the question: the offence of forcible ejection sits under "Offences and Penalties" in the Tenancy Law and is still missed in Pidgin, and a company's separate personality sits under "Effect of registration" in the Companies and Allied Matters Act. The police miss is the English question on where to report an officer who slapped someone: the model searched for torture and humane treatment, not for complaints.

Lexical search: the share of each item's required citations found in the top 5 results of lexical search with the lexicon.

| Language | recall@5 | Items with every citation retrieved |
| --- | --- | --- |
| English | 0.56 | 11 of 20 |
| Pidgin | 0.52 | 11 of 20 |

English was 0.59 when the corpus held two instruments; with nine it was 0.52, as sections of the new acts took places in the top 5. With twelve it was 0.48, and 0.56 once the lexicon tied "why" and "reason" to the cause of an arrest. The Kaduna Penal Code Law took it to 0.52, as its section 108, on refusing to sign a statement, pushed the right to stay silent out of the top 5 for the question about writing a statement before a lawyer comes. It is 0.56 again now that a state's own law counts for four fifths unless the person names the state, in the question or anywhere in the chat. The Police Act 2020 restates the arrest, search and bail sections of the Administration of Criminal Justice Act almost word for word, so both copies now appear and fewer distinct sections fit in five results. Where the two Acts state the same rule, an item accepts either citation. Without the lexicon both were 0.22 on the two-instrument corpus. The lexicon was written after reading these same questions, so the lift on unseen questions will be smaller.

The Laws of Nigeria collection, from [evals/collection.jsonl](evals/collection.jsonl): 13 English questions that only an Act of the collection answers, such as a bounced cheque, tinted glass on a car or fake drugs. The same lexical search finds 0.50 of their required citations in the top 5, and every citation for 6 of the 13. An unchecked Act counts for six tenths of a checked one, so a checked section that matches as well always comes first; without that weight the collection, 12,395 sections against 3,404 checked ones, would crowd checked law out of the top 5. Where the first 50 matches of a search hold none of the Constitution's fundamental rights, the rights are looked for again in the checked law alone, so the size of the collection cannot put them out of reach. The misses are questions whose words the Act does not use: a complaint about a government office, and how long a person has to sue a public officer. Four lexicon entries were written with these questions ("bounced" means dishonoured, "fake" counterfeit, "cheat" malpractice, "pretend" false pretence), so the lift on unseen questions will be smaller. A section headed only "Short title" or "Citation" is stored but never retrieved: it repeats every word of its Act's name and answers nothing. Adding the collection left every other number here unchanged, but for Pidgin recall, which was 0.48 (10 of 20) before the second pass over the collection.

Guide matching, from [evals/guide-matching.jsonl](evals/guide-matching.jsonl). "Right" means the correct guide for a question that has one, or no guide for a question that has none.

| Split | Questions | Right | Wrong guide | Unanswered |
| --- | --- | --- | --- | --- |
| Tuned (matcher was adjusted on these) | 73 | 63 | 1 | 9 |
| Held out | 22 | 19 | 0 | 3 |

On the held-out split, 16 of the 19 questions that have a guide matched it directly, and 2 of the other 3 were offered the right guide among the choices. All 3 that have no guide got none. The 34 questions held out before were read while fixing the matcher, so they moved to the tuned split, and the 22 held out now were written before that tuning and not tuned on. Both sets are small, so differences of one or two items are noise.

## Design rules that are enforced in code

- A corpus version is immutable, and is published only when a reviewer other than its author is recorded.
- Every provision has canonical English text; translations are separate rows with their own review status.
- Search reads published text only in `live` scope. The site reads drafts.
- Questions reach the site in the request body, never in the URL, and are not logged. Saved chats go to their own database, never the corpus database.
- Every citation in a guide must resolve to corpus text, or the server does not start. A guide cannot be approved by the person who drafted it.
- The site allows 30 questions a minute per address and a daily cap on AI replies, and its content security policy allows no inline script or style and no third-party origin.

-- Saved chats and page analytics. Lives in its own database, apart from the corpus.
-- Rows are deleted a year after they are written (see src/record.ts).

-- One row per reply: the person's message as sent to the model (numbers and emails removed) and the reply as shown.
-- A retried reply replaces the row for its place in the chat.
create table chat_replies (
  chat_id uuid not null,
  seq int not null check (seq >= 0),
  visitor uuid,
  lang text,
  question text not null,
  reply text not null,
  outcome text not null check (outcome in ('done', 'failed', 'refusal', 'stopped')),
  removed int not null default 0,
  cited jsonb not null default '[]',
  model text not null,
  input_tokens int,
  output_tokens int,
  cache_read_tokens int,
  cache_write_tokens int,
  cost_usd double precision,
  first_text_ms int,
  total_ms int,
  rating smallint check (rating in (-1, 1)),
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (chat_id, seq)
);
create index chat_replies_created on chat_replies (created_at);

-- Everything else people do on the page, and what the server turns away.
create table events (
  id bigserial primary key,
  at timestamptz not null default now(),
  name text not null,
  visitor uuid,
  session uuid,
  chat_id uuid,
  lang text,
  props jsonb not null default '{}'
);
create index events_at on events (at);
create index events_name_at on events (name, at);

-- People who signed in. An account is an email address that Google or a mailed code has shown to be the person's.
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  created_at timestamptz not null default now()
);

-- A signed-in browser. Only a hash of the cookie is kept.
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users (id) on delete cascade,
  expires_at timestamptz not null
);

-- The code last mailed to an address, hashed. A few wrong tries or ten minutes end it.
create table login_codes (
  email text primary key,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null
);

-- A reply belongs to the account that asked for it, and is deleted with it.
alter table chat_replies add column user_id uuid references users (id) on delete cascade;
create index chat_replies_visitor on chat_replies (visitor);
create index chat_replies_user on chat_replies (user_id);

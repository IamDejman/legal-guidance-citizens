-- What the model searched the law for in each reply, and the provisions those searches gave it.
alter table chat_replies
  add column searches jsonb not null default '[]',
  add column found jsonb not null default '[]';

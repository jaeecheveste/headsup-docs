-- Step 12: deadlines the app suggests after reading a document.
-- The `suggest` Edge Function finds dates in the text, classifies each one by comparing the
-- sentence's embedding with reference phrases ("rent adjustment", "notice period", ...), and
-- also flags clauses that imply a deadline without a date ("sixty days written notice").
-- The user accepts (creates a real deadline) or dismisses each suggestion.

-- ── Reference phrases, one or more per deadline kind ────────────────────────
-- Their embeddings are filled in by the `suggest` function the first time it runs (a few per
-- call, to stay under the Edge Function CPU limit) and then reused by every user.
-- Everyone signed in can read them; only the server (service role) can write them.

create table public.deadline_references (
  id        serial primary key,
  kind      text not null check (kind in ('renewal', 'payment', 'notice', 'expiry', 'adjustment', 'other')),
  label     text not null,                 -- becomes the suggested deadline's title
  phrase    text not null unique,
  embedding extensions.vector(384)         -- null until the suggest function embeds it
);

alter table public.deadline_references enable row level security;
create policy "references are readable" on public.deadline_references for select to authenticated using (true);
grant select on public.deadline_references to authenticated;

insert into public.deadline_references (kind, label, phrase) values
  ('adjustment', 'Price adjustment', 'the rent will be adjusted or increased according to an inflation index'),
  ('adjustment', 'Price adjustment', 'the price is updated periodically by the consumer price index'),
  ('notice',     'Notice deadline',  'the tenant must give written notice before terminating the contract'),
  ('notice',     'Notice deadline',  'deadline to notify the cancellation or termination of the agreement'),
  ('renewal',    'Contract renewal', 'the contract is renewed or extended for another period'),
  ('renewal',    'Contract renewal', 'automatic renewal of the agreement unless cancelled'),
  ('payment',    'Payment due',      'the payment must be made by the due date'),
  ('payment',    'Payment due',      'the invoice or installment is due and must be paid'),
  ('expiry',     'Expiry',           'the contract, warranty or insurance policy expires on this date'),
  ('expiry',     'Expiry',           'end of the coverage or validity period'),
  -- Opposites sit close in embedding space ("starts" vs "ends"), so "ends" needs its own phrase.
  ('expiry',     'Contract end',     'the contract or lease ends or terminates on this date'),
  ('other',      'Start date',       'the contract starts or takes effect on this date');

-- ── Suggestions ─────────────────────────────────────────────────────────────

create table public.deadline_suggestions (
  id          bigserial primary key,
  user_id     uuid   not null default auth.uid() references auth.users on delete cascade,
  document_id bigint not null references public.documents on delete cascade,
  section_id  bigint not null references public.sections on delete cascade,
  kind        text   not null
              check (kind in ('renewal', 'payment', 'notice', 'expiry', 'adjustment', 'other')),
  title       text   not null,
  due_date    date,                       -- null: the clause implies a deadline but has no date
  date_text   text,                       -- the date exactly as written, e.g. "1 de marzo de 2027"
  snippet     text   not null,            -- the sentence (or passage) it came from
  score       real   not null,            -- cosine similarity to the best reference phrase
  status      text   not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  deadline_id bigint references public.deadlines on delete set null,
  created_at  timestamptz not null default now(),
  -- Re-running "Find dates" never duplicates a suggestion, and a dismissed one stays dismissed.
  constraint deadline_suggestions_unique unique nulls not distinct (document_id, section_id, kind, due_date)
);

create index deadline_suggestions_user_status_idx on public.deadline_suggestions (user_id, status);

-- Same rule as deadlines: only the owner, and only on their own documents.
alter table public.deadline_suggestions enable row level security;

create policy "own suggestions" on public.deadline_suggestions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and document_id in (select id from public.documents where user_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.deadline_suggestions to authenticated;
grant usage, select on sequence public.deadline_suggestions_id_seq to authenticated;

-- Step 10: deadlines found in (or added to) a document. One row per date that matters:
-- a renewal, a payment, a notice period, an expiry, a price adjustment.
-- Each deadline belongs to the logged-in user AND to one of that user's documents.

create table public.deadlines (
  id          bigserial primary key,
  user_id     uuid   not null default auth.uid() references auth.users on delete cascade,
  document_id bigint not null references public.documents on delete cascade,
  section_id  bigint references public.sections on delete set null,  -- passage the date came from
  kind        text   not null default 'other'
              check (kind in ('renewal', 'payment', 'notice', 'expiry', 'adjustment', 'other')),
  title       text   not null check (length(title) between 1 and 200),
  due_date    date   not null,
  amount      numeric,
  currency    text   check (currency is null or currency ~ '^[A-Z]{3}$'),
  details     text,
  source      text   not null default 'manual' check (source in ('manual', 'extracted')),
  created_at  timestamptz not null default now()
);

create index deadlines_user_due_idx on public.deadlines (user_id, due_date);
create index deadlines_document_idx on public.deadlines (document_id);

-- ── Permissions: only the owner, and only on their own documents ────────────
-- user_id must be the caller, and document_id must be one of the caller's documents,
-- so nobody can attach a deadline to someone else's document or hand one to another user.

alter table public.deadlines enable row level security;

create policy "own deadlines" on public.deadlines
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and document_id in (select id from public.documents where user_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.deadlines to authenticated;
grant usage, select on sequence public.deadlines_id_seq to authenticated;

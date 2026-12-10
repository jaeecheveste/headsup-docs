-- Step 2: tables for documents and their chunks, with Row Level Security.
-- Embeddings are 384 numbers (gte-small / text-embedding-3-small shortened to 384).

create extension if not exists vector with schema extensions;

create table public.documents (
  id           bigserial primary key,
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  name         text not null,
  storage_path text,
  chunk_count  int  not null default 0,
  created_at   timestamptz not null default now()
);

create table public.sections (
  id          bigserial primary key,
  document_id bigint not null references public.documents on delete cascade,
  idx         int    not null,              -- position of the chunk inside the document
  content     text   not null,
  embedding   extensions.vector(384)
);

create index sections_embedding_idx on public.sections
  using hnsw (embedding extensions.vector_cosine_ops);
create index sections_document_idx on public.sections (document_id);
create index documents_user_idx on public.documents (user_id);

-- Every user only sees their own documents and chunks.
alter table public.documents enable row level security;
alter table public.sections  enable row level security;

create policy "own documents" on public.documents
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "own sections" on public.sections
  for all to authenticated
  using (document_id in (select id from public.documents where user_id = (select auth.uid())))
  with check (document_id in (select id from public.documents where user_id = (select auth.uid())));

-- Explicit API access, so the app works even if the project was created with
-- "Grant API access to new tables automatically" turned off. RLS still decides which rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.documents, public.sections to authenticated;
grant usage, select on sequence public.documents_id_seq, public.sections_id_seq to authenticated;

-- Step 7: hybrid search = vector + keyword, merged with Reciprocal Rank Fusion.
-- Helps with exact terms (names, IDs, numbers) that pure vector search misses.

alter table public.sections
  add column fts tsvector generated always as (to_tsvector('simple', content)) stored;
create index sections_fts_idx on public.sections using gin (fts);

create or replace function public.hybrid_search(
  query_text      text,
  query_embedding extensions.vector(384),
  match_count     int default 8,
  rrf_k           int default 60
)
returns table (
  id            bigint,
  document_id   bigint,
  document_name text,
  idx           int,
  content       text,
  similarity    float,
  score         float
)
language sql stable
set search_path = public, extensions
as $$
  with semantic as (
    select s.id, row_number() over (order by s.embedding <=> query_embedding) as r
    from sections s
    order by s.embedding <=> query_embedding
    limit match_count * 4
  ),
  keyword as (
    select s.id, row_number() over (order by ts_rank_cd(s.fts, q) desc) as r
    from sections s, websearch_to_tsquery('simple', query_text) q
    where s.fts @@ q
    order by ts_rank_cd(s.fts, q) desc
    limit match_count * 4
  )
  select s.id, s.document_id, d.name, s.idx, s.content,
         1 - (s.embedding <=> query_embedding) as similarity,
         coalesce(1.0 / (rrf_k + sem.r), 0) + coalesce(1.0 / (rrf_k + kw.r), 0) as score
  from semantic sem
  full outer join keyword kw on kw.id = sem.id
  join sections s  on s.id = coalesce(sem.id, kw.id)
  join documents d on d.id = s.document_id
  order by score desc
  limit match_count;
$$;

grant execute on function public.hybrid_search(text, extensions.vector, int, int) to authenticated;
revoke execute on function public.hybrid_search(text, extensions.vector, int, int) from anon, public;

-- Step 4: search by meaning. security invoker (the default): RLS limits results to the caller's docs.

create or replace function public.match_sections(
  query_embedding extensions.vector(384),
  match_count     int   default 8,
  min_similarity  float default 0.0
)
returns table (
  id            bigint,
  document_id   bigint,
  document_name text,
  idx           int,
  content       text,
  similarity    float
)
language sql stable
set search_path = public, extensions
as $$
  select s.id, s.document_id, d.name, s.idx, s.content,
         1 - (s.embedding <=> query_embedding) as similarity
  from sections s
  join documents d on d.id = s.document_id
  where 1 - (s.embedding <=> query_embedding) >= min_similarity
  order by s.embedding <=> query_embedding
  limit match_count;
$$;

grant execute on function public.match_sections(extensions.vector, int, float) to authenticated;
revoke execute on function public.match_sections(extensions.vector, int, float) from anon, public;

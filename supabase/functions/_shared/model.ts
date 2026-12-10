import 'jsr:@supabase/functions-js/edge-runtime.d.ts'

// Embedding provider. Both produce 384-dim vectors, matching `vector(384)` in the migration.
//
//   gte-small (default): built into Supabase Edge Functions, no API key, English-focused.
//     Costs ~0.5 s of CPU per 900-char chunk, and Edge Functions stop at ~2 s of CPU,
//     so keep batches to 2–3 chunks. Supabase has flagged built-in inference for
//     possible deprecation, hence the switch below.
//   openai: set EMBEDDING_PROVIDER=openai and OPENAI_API_KEY (supabase secrets set ...).
//     text-embedding-3-small shortened to 384 dims; multilingual; no CPU limit issue.
//
// Never mix providers in one database: vectors from different models are not comparable.
// After switching, delete and re-upload your documents.

const PROVIDER = (Deno.env.get('EMBEDDING_PROVIDER') ?? 'gte-small').toLowerCase()
export const MAX_BATCH = PROVIDER === 'openai' ? 64 : 3

let session: Supabase.ai.Session | null = null

export async function embedMany(texts: string[]): Promise<number[][]> {
  if (PROVIDER === 'openai') return openai(texts)
  session ??= new Supabase.ai.Session('gte-small')
  const out: number[][] = []
  for (const t of texts) out.push(await session.run(t, { mean_pool: true, normalize: true }) as number[])
  return out
}

export async function embed(text: string): Promise<number[]> {
  return (await embedMany([text]))[0]
}

async function openai(texts: string[]): Promise<number[][]> {
  const key = Deno.env.get('OPENAI_API_KEY')
  if (!key) throw new Error('EMBEDDING_PROVIDER=openai but OPENAI_API_KEY is not set')
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: texts, dimensions: 384 }),
  })
  if (!res.ok) throw new Error(`OpenAI embeddings ${res.status}: ${await res.text()}`)
  const json = await res.json() as { data: { index: number; embedding: number[] }[] }
  return json.data.sort((a, b) => a.index - b.index).map(d => d.embedding)
}

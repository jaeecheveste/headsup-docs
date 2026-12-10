// POST { document_id: number, chunks: { idx: number, content: string }[] }
// Embeds one small batch of chunks and stores them. The browser sends small batches
// (2 chunks each, several calls in parallel) so no call runs into the Edge Function CPU limit.
import { corsHeaders, json } from '../_shared/cors.ts'
import { userClient } from '../_shared/supabase.ts'
import { embedMany, MAX_BATCH } from '../_shared/model.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const { document_id, chunks } = await req.json()
    if (!document_id || !Array.isArray(chunks) || chunks.length === 0) {
      return json({ error: 'document_id and a non-empty chunks array are required' }, 400)
    }
    if (chunks.length > MAX_BATCH) {
      return json({ error: `send at most ${MAX_BATCH} chunks per call` }, 400)
    }

    const vectors = await embedMany(chunks.map((c: { content: string }) => c.content))
    const rows = chunks.map((c: { idx: number; content: string }, i: number) => ({
      document_id,
      idx: c.idx,
      content: c.content,
      embedding: JSON.stringify(vectors[i]),
    }))

    // RLS rejects the insert if the document does not belong to the caller.
    const { error } = await userClient(req).from('sections').insert(rows)
    if (error) return json({ error: error.message }, 400)

    return json({ inserted: rows.length })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})

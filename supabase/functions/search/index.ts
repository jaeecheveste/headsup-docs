// POST { query: string, match_count?: number }
import { corsHeaders, json } from '../_shared/cors.ts'
import { userClient } from '../_shared/supabase.ts'
import { embed } from '../_shared/model.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const { query, match_count = 8 } = await req.json()
    if (!query || typeof query !== 'string') return json({ error: 'query is required' }, 400)

    const query_embedding = JSON.stringify(await embed(query))
    const { data, error } = await userClient(req).rpc('match_sections', { query_embedding, match_count })

    if (error) return json({ error: error.message }, 400)
    return json({ results: data })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})

import { createClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!url || !key) {
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local')
}

export const supabase = createClient(url, key)

export type DocumentRow = {
  id: number
  name: string
  storage_path: string | null
  chunk_count: number
  created_at: string
}

export type SearchResult = {
  id: number
  document_id: number
  document_name: string
  idx: number
  content: string
  similarity: number
  score?: number
}

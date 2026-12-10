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
  deadlines?: { count: number }[]   // from select('*, deadlines(count)')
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

export const DEADLINE_KINDS = ['renewal', 'payment', 'notice', 'expiry', 'adjustment', 'other'] as const
export type DeadlineKind = (typeof DEADLINE_KINDS)[number]

export type Deadline = {
  id: number
  document_id: number
  section_id: number | null
  kind: DeadlineKind
  title: string
  due_date: string            // YYYY-MM-DD
  amount: number | null
  currency: string | null
  details: string | null
  source: 'manual' | 'extracted'
  created_at: string
}

export type DeadlineWithDoc = Deadline & {
  documents: { name: string; storage_path: string | null } | null
}

// What the deadline form is opened for: a new deadline on a document (optionally from a
// search-result passage), or an existing deadline to edit.
export type DeadlineTarget = {
  documentId: number
  documentName: string
  sectionId?: number | null
  details?: string
  deadline?: Deadline
  // Opening the form from a suggestion: its values are prefilled, and saving accepts it.
  suggestion?: Suggestion
}

export type Suggestion = {
  id: number
  document_id: number
  section_id: number
  kind: DeadlineKind
  title: string
  due_date: string | null     // null: the clause implies a deadline but states no date
  date_text: string | null
  snippet: string
  score: number
  status: 'pending' | 'accepted' | 'dismissed'
  documents?: { name: string } | null
}

export type Alert = {
  id: number
  deadline_id: number
  threshold: number            // 30, 7, 1, 0 (today) or -1 (overdue)
  due_date: string
  title: string
  document_name: string | null
  created_at: string
  read_at: string | null
}

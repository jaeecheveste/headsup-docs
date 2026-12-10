import { supabase } from '@/lib/supabase'

// FunctionsHttpError carries the Response; surface the function's own message.
export async function errorText(err: unknown): Promise<string> {
  const ctx = (err as { context?: Response }).context
  if (ctx && typeof ctx.json === 'function') {
    try { const body = await ctx.json(); if (body?.error) return body.error } catch { /* ignore */ }
  }
  return err instanceof Error ? err.message : String(err)
}

// Call an Edge Function, retrying a call the CPU limit cut off (it returns 5xx).
export async function invokeWithRetry<T>(name: string, body: Record<string, unknown>, retries = 2): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await supabase.functions.invoke(name, { body })
    if (!res.error) return res.data as T
    if (attempt >= retries) throw new Error(await errorText(res.error))
    await new Promise(r => setTimeout(r, 600 * (attempt + 1)))
  }
}

type SuggestPage = { total: number; processed: number; created: number; next_cursor: number | null }

// Run the `suggest` function over a whole document, a few sentences per call.
// Returns how many new suggestions were created.
export async function findDeadlines(documentId: number, onProgress?: (done: number, total: number) => void) {
  let cursor: number | null = 0
  let created = 0
  for (let calls = 0; cursor !== null && calls < 500; calls++) {
    const page: SuggestPage = await invokeWithRetry<SuggestPage>('suggest', { document_id: documentId, cursor })
    created += page.created
    onProgress?.(page.processed, page.total)
    cursor = page.next_cursor
  }
  return created
}

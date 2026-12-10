'use client'

import { useState } from 'react'
import { supabase, type SearchResult } from '@/lib/supabase'

type Mode = 'hybrid' | 'semantic'

export default function SearchPanel() {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<Mode>('hybrid')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ms, setMs] = useState<number | null>(null)

  async function search(e?: React.FormEvent) {
    e?.preventDefault()
    if (!query.trim()) return
    setBusy(true); setError(null)
    const t0 = performance.now()
    const { data, error } = await supabase.functions.invoke('search', { body: { query, mode, match_count: 8 } })
    setMs(Math.round(performance.now() - t0))
    if (error) setError(error.message)
    else setResults(data.results ?? [])
    setBusy(false)
  }

  return (
    <section className="card search">
      <h2>Search</h2>
      <form onSubmit={search} className="searchbar">
        <input
          autoFocus
          placeholder="Ask in your own words, e.g. “what happens if the contract ends early?”"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <button type="submit" disabled={busy || !query.trim()}>{busy ? 'Searching…' : 'Search'}</button>
      </form>

      <div className="row modes" role="radiogroup" aria-label="Search mode">
        {(['hybrid', 'semantic'] as Mode[]).map(m => (
          <label key={m} className={`chip ${mode === m ? 'on' : ''}`}>
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
            {m === 'hybrid' ? 'Hybrid (meaning + keywords)' : 'Meaning only'}
          </label>
        ))}
        {ms !== null && results && <span className="muted">{results.length} results · {ms} ms</span>}
      </div>

      {error && <p className="error">{error}</p>}

      <ol className="results">
        {results?.length === 0 && <li className="muted">No matches. Try different wording.</li>}
        {results?.map(r => (
          <li key={r.id}>
            <div className="meta">
              <strong>{r.document_name}</strong>
              <span className="muted">chunk {r.idx + 1}</span>
              <span className="score" title="Cosine similarity">
                <span className="bar"><span style={{ width: `${Math.max(0, r.similarity) * 100}%` }} /></span>
                {(r.similarity * 100).toFixed(0)}%
              </span>
            </div>
            <p>{highlight(r.content, query)}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

const STOPWORDS = new Set(('the and for are but not you your with this that from have has was were will ' +
  'what when where which who how can could should would they them their there then than into about ' +
  'does did its our out all any may might must also just only some such very').split(' '))

// Mark the query's words that literally appear in the chunk.
function highlight(text: string, query: string) {
  const words = (query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]{2,}/gu) ?? []).filter(w => !STOPWORDS.has(w))
  if (words.length === 0) return text
  const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu')
  return text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part))
}

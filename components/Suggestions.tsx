'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase, type DeadlineTarget, type Suggestion } from '@/lib/supabase'
import { daysUntil, formatDate, relative, urgency } from '@/lib/dates'

// Deadlines the app found by reading the user's documents. Each one can be added (opens the
// deadline form prefilled) or dismissed. Hidden when there is nothing pending.
export default function Suggestions({
  version,
  onChange,
  onAdd,
}: {
  version: number
  onChange: () => void
  onAdd: (target: DeadlineTarget) => void
}) {
  const [items, setItems] = useState<Suggestion[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('deadline_suggestions')
      .select('*, documents(name)')
      .eq('status', 'pending')
      .order('due_date', { ascending: true, nullsFirst: false })
    if (error) setError(error.message)
    else { setError(null); setItems((data ?? []) as Suggestion[]) }
  }, [])

  useEffect(() => { load() }, [load, version])

  async function dismiss(s: Suggestion) {
    const { error } = await supabase.from('deadline_suggestions').update({ status: 'dismissed' }).eq('id', s.id)
    if (error) setError(error.message)
    else onChange()
  }

  if (items.length === 0 && !error) return null

  return (
    <section className="card suggestions">
      <h2>Suggested from your documents <span className="count">{items.length}</span></h2>
      <p className="muted small-note">
        Found by reading your documents: dates, plus clauses that imply a deadline. Add the ones that matter.
      </p>
      {error && <p className="error">{error}</p>}
      <ul className="deadlines">
        {items.map(s => {
          const days = s.due_date ? daysUntil(s.due_date) : null
          const u = days === null ? 'nodate' : urgency(days)
          return (
            <li key={s.id} className={`deadline suggestion ${u}`}>
              <div className="when">
                {s.due_date
                  ? <><strong>{formatDate(s.due_date)}</strong><span className={`pill ${u}`}>{relative(days!)}</span></>
                  : <><strong>No date</strong><span className="pill nodate">set one</span></>}
              </div>
              <div className="what">
                <span className="title">{s.title}</span>
                <span className="muted meta-line">
                  <span className="kind">{s.kind}</span> · {s.documents?.name ?? 'document'}
                  <span className="match" title="How close this passage is to the deadline type (cosine similarity)">
                    {' '}· match {(s.score * 100).toFixed(0)}%
                  </span>
                </span>
                <span className="snippet">“{mark(s.snippet, s.date_text)}”</span>
              </div>
              <div className="actions">
                <button className="small" onClick={() => onAdd({
                  documentId: s.document_id, documentName: s.documents?.name ?? 'document', suggestion: s,
                })}>Add</button>
                <button className="ghost small" onClick={() => dismiss(s)}>Dismiss</button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function mark(snippet: string, dateText: string | null) {
  if (!dateText) return snippet
  const i = snippet.indexOf(dateText)
  if (i < 0) return snippet
  return <>{snippet.slice(0, i)}<mark>{dateText}</mark>{snippet.slice(i + dateText.length)}</>
}

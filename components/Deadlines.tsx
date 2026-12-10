'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase, type DeadlineTarget, type DeadlineWithDoc } from '@/lib/supabase'
import {
  daysUntil, formatAmount, formatDate, relative, urgency,
  URGENCY_LABEL, URGENCY_ORDER, type Urgency,
} from '@/lib/dates'

// The "Upcoming" panel: every deadline of the logged-in user, soonest first, grouped by urgency.
export default function Deadlines({
  version,
  onChange,
  onEdit,
}: {
  version: number
  onChange: () => void
  onEdit: (target: DeadlineTarget) => void
}) {
  const [items, setItems] = useState<DeadlineWithDoc[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('deadlines')
      .select('*, documents(name, storage_path)')
      .order('due_date', { ascending: true })
    if (error) setError(error.message)
    else { setError(null); setItems((data ?? []) as DeadlineWithDoc[]) }
  }, [])

  useEffect(() => { load() }, [load, version])

  async function remove(d: DeadlineWithDoc) {
    if (!confirm(`Delete "${d.title}"?`)) return
    const { error } = await supabase.from('deadlines').delete().eq('id', d.id)
    if (error) setError(error.message)
    else onChange()
  }

  async function openDocument(d: DeadlineWithDoc) {
    const path = d.documents?.storage_path
    if (!path) return
    const { data } = await supabase.storage.from('files').createSignedUrl(path, 60)
    if (data) window.open(data.signedUrl, '_blank')
  }

  const groups = new Map<Urgency, { d: DeadlineWithDoc; days: number }[]>()
  for (const d of items ?? []) {
    const days = daysUntil(d.due_date)
    const u = urgency(days)
    groups.set(u, [...(groups.get(u) ?? []), { d, days }])
  }

  return (
    <section className="card upcoming">
      <h2>Upcoming {items && items.length > 0 && <span className="count">{items.length}</span>}</h2>
      {error && <p className="error">{error}</p>}
      {items?.length === 0 && (
        <p className="muted">No deadlines yet. Add one from a document with <strong>+ Deadline</strong>,
          or from a search result.</p>
      )}

      {URGENCY_ORDER.filter(u => groups.has(u)).map(u => (
        <div key={u} className="urgency-group">
          <h3 className={`urg ${u}`}>{URGENCY_LABEL[u]} <span className="muted">{groups.get(u)!.length}</span></h3>
          <ul className="deadlines">
            {groups.get(u)!.map(({ d, days }) => {
              const amount = formatAmount(d.amount, d.currency)
              return (
                <li key={d.id} className={`deadline ${u}`}>
                  <div className="when">
                    <strong>{formatDate(d.due_date)}</strong>
                    <span className={`pill ${u}`}>{relative(days)}</span>
                  </div>
                  <div className="what">
                    <span className="title">{d.title}</span>
                    <span className="muted meta-line">
                      <span className="kind">{d.kind}</span>
                      {amount && <> · {amount}</>}
                      {' · '}
                      <button className="link" onClick={() => openDocument(d)} title="Open original">
                        {d.documents?.name ?? 'document'}
                      </button>
                    </span>
                    {d.details && <span className="muted details">{d.details}</span>}
                  </div>
                  <div className="actions">
                    <button className="ghost small" onClick={() => onEdit({
                      documentId: d.document_id, documentName: d.documents?.name ?? 'document', deadline: d,
                    })}>Edit</button>
                    <button className="ghost small" onClick={() => remove(d)} aria-label={`Delete ${d.title}`}>✕</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </section>
  )
}

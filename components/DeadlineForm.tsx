'use client'

import { useEffect, useState } from 'react'
import { supabase, DEADLINE_KINDS, type DeadlineKind, type DeadlineTarget } from '@/lib/supabase'
import { addDaysISO } from '@/lib/dates'

const CURRENCIES = ['ARS', 'USD', 'EUR']

// Add or edit one deadline. RLS on the server guarantees the document is the user's own.
export default function DeadlineForm({
  target,
  onClose,
  onSaved,
}: {
  target: DeadlineTarget
  onClose: () => void
  onSaved: () => void
}) {
  const existing = target.deadline
  const suggestion = target.suggestion
  const [kind, setKind] = useState<DeadlineKind>(existing?.kind ?? suggestion?.kind ?? 'other')
  const [title, setTitle] = useState(existing?.title ?? suggestion?.title ?? '')
  // A suggestion without a date leaves the field empty so the user has to pick one.
  const [dueDate, setDueDate] = useState(existing?.due_date ?? (suggestion ? suggestion.due_date ?? '' : addDaysISO(30)))
  const [amount, setAmount] = useState(existing?.amount != null ? String(existing.amount) : '')
  const [currency, setCurrency] = useState(existing?.currency ?? 'ARS')
  const [details, setDetails] = useState(existing?.details ?? target.details ?? suggestion?.snippet ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    // Accept "450000", "1500.75" and Argentine style "450.000,50".
    const raw = amount.trim().replace(/\s/g, '')
    const amountNumber = raw ? Number(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw) : null
    if (amountNumber !== null && Number.isNaN(amountNumber)) {
      setError('Amount must be a number'); setBusy(false); return
    }
    const row = {
      document_id: target.documentId,
      section_id: existing ? existing.section_id : target.sectionId ?? suggestion?.section_id ?? null,
      kind,
      title: title.trim(),
      due_date: dueDate,
      amount: amountNumber,
      currency: amountNumber === null ? null : currency,
      details: details.trim() || null,
    }
    const { data: saved, error } = existing
      ? await supabase.from('deadlines').update(row).eq('id', existing.id).select('id').single()
      : await supabase.from('deadlines').insert({ ...row, source: suggestion ? 'extracted' : 'manual' }).select('id').single()
    if (!error && suggestion) {
      await supabase.from('deadline_suggestions')
        .update({ status: 'accepted', deadline_id: saved.id }).eq('id', suggestion.id)
    }
    setBusy(false)
    if (error) setError(error.message)
    else onSaved()
  }

  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <form className="card modal" onSubmit={save} aria-label="Deadline">
        <h2>{existing ? 'Edit deadline' : suggestion ? 'Add suggested deadline' : 'New deadline'}</h2>
        <p className="muted">For <strong>{target.documentName}</strong></p>

        <div className="two">
          <label>Type
            <select value={kind} onChange={e => setKind(e.target.value as DeadlineKind)}>
              {DEADLINE_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label>Due date
            <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} required />
          </label>
        </div>

        <label>Title
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} required
            placeholder="e.g. Last day to give notice" autoFocus />
        </label>

        <div className="two">
          <label>Amount (optional)
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="450000" />
          </label>
          <label>Currency
            <select value={currency} onChange={e => setCurrency(e.target.value)} disabled={!amount.trim()}>
              {CURRENCIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
        </div>

        <label>Details (optional)
          <textarea rows={3} value={details} onChange={e => setDetails(e.target.value)} />
        </label>

        {error && <p className="error">{error}</p>}
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy || !title.trim() || !dueDate}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}

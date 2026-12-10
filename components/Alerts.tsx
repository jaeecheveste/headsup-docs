'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type Alert } from '@/lib/supabase'
import { daysUntil, formatDate, relative, urgency } from '@/lib/dates'
import EmailSettings from '@/components/EmailSettings'

const WINDOW_LABEL: Record<number, string> = {
  30: 'Within 30 days',
  7: 'This week',
  1: 'Tomorrow',
  0: 'Today',
  [-1]: 'Overdue',
}

// The heads-up bell: unread count, a list of alerts, and a pop-up when one arrives live.
// Alerts are created in the database (trigger + daily pg_cron job) and pushed here by Realtime.
export default function Alerts({ userId, email, version }: { userId: string; email: string; version: number }) {
  const [items, setItems] = useState<Alert[]>([])
  const [open, setOpen] = useState(false)
  const [toasts, setToasts] = useState<Alert[]>([])
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('alerts').select('*').order('created_at', { ascending: false }).limit(50)
    setItems((data ?? []) as Alert[])
  }, [])

  useEffect(() => { load() }, [load, version])

  // Live: a new row in `alerts` for this user arrives over a websocket (RLS still applies).
  useEffect(() => {
    const channel = supabase
      .channel(`alerts-${userId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'alerts', filter: `user_id=eq.${userId}` },
        payload => {
          const alert = payload.new as Alert
          setItems(prev => (prev.some(a => a.id === alert.id) ? prev : [alert, ...prev]))
          setToasts(prev => [...prev, alert])
          setTimeout(() => setToasts(prev => prev.filter(a => a.id !== alert.id)), 8000)
        })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [userId])

  // Close the list on Escape or a click outside it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onClick = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick) }
  }, [open])

  async function markRead(ids: number[]) {
    if (ids.length === 0) return
    const now = new Date().toISOString()
    setItems(prev => prev.map(a => (ids.includes(a.id) ? { ...a, read_at: a.read_at ?? now } : a)))
    await supabase.from('alerts').update({ read_at: now }).in('id', ids)
  }

  const unread = items.filter(a => !a.read_at)

  return (
    <div className="alerts" ref={box}>
      <button
        className={`ghost bell ${unread.length ? 'has-unread' : ''}`}
        onClick={() => setOpen(o => !o)}
        aria-label={`Alerts, ${unread.length} unread`}
        aria-expanded={open}
      >
        <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread.length > 0 && <span className="bell-count">{unread.length}</span>}
      </button>

      {open && (
        <div className="card alert-list" role="dialog" aria-label="Alerts">
          <div className="row between">
            <h2>Heads-up</h2>
            {unread.length > 0 && (
              <button className="ghost small" onClick={() => markRead(unread.map(a => a.id))}>Mark all read</button>
            )}
          </div>
          {items.length === 0 && <p className="muted">No alerts yet. You'll get one 30, 7 and 1 day before each deadline.</p>}
          <ul>
            {items.map(a => <AlertRow key={a.id} alert={a} onClick={() => markRead([a.id])} />)}
          </ul>
          <EmailSettings email={email} />
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map(a => (
          <div key={a.id} className="toast card">
            <strong>Heads-up · {WINDOW_LABEL[a.threshold] ?? 'Coming up'}</strong>
            <span>{a.title} — {relative(daysUntil(a.due_date))}</span>
            {a.document_name && <span className="muted">{a.document_name}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

function AlertRow({ alert: a, onClick }: { alert: Alert; onClick: () => void }) {
  const days = daysUntil(a.due_date)
  const u = urgency(days)
  return (
    <li className={`alert-row ${a.read_at ? 'read' : 'unread'}`}>
      <button className="alert-btn" onClick={onClick} title={a.read_at ? undefined : 'Mark as read'}>
        <span className={`pill ${u}`}>{WINDOW_LABEL[a.threshold] ?? 'Coming up'}</span>
        <span className="alert-title">{a.title}</span>
        <span className="muted">
          {formatDate(a.due_date)} · {relative(days)}{a.document_name ? ` · ${a.document_name}` : ''}
        </span>
      </button>
    </li>
  )
}

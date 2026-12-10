'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { errorText } from '@/lib/functions'

// "Email me alerts" switch + "Send test email", shown at the bottom of the alert list.
export default function EmailSettings({ email }: { email: string }) {
  const [on, setOn] = useState<boolean | null>(null)
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!email) return
    supabase.from('email_settings').select('alerts_email').maybeSingle()
      .then(({ data }) => setOn(data?.alerts_email ?? true))   // no row yet = on
  }, [])

  async function toggle(next: boolean) {
    setOn(next)
    setStatus(null)
    const { error } = await supabase.from('email_settings')
      .upsert({ alerts_email: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) { setOn(!next); setStatus({ text: error.message, error: true }) }
  }

  async function sendTest() {
    setSending(true)
    setStatus(null)
    const { data, error } = await supabase.functions.invoke('send-alerts', { body: { test: true } })
    setSending(false)
    setStatus(error ? { text: await errorText(error), error: true } : { text: `Test email sent to ${data.to}.` })
  }

  if (!email) {
    return <div className="email-settings"><p className="small-note">Guests get alerts here in the app. Create an account to also get them by email.</p></div>
  }

  return (
    <div className="email-settings">
      <label className="switch">
        <input type="checkbox" checked={on ?? true} disabled={on === null} onChange={e => toggle(e.target.checked)} />
        <span>Email me alerts <span className="muted">at {email}</span></span>
      </label>
      <button className="ghost small" onClick={sendTest} disabled={sending}>
        {sending ? 'Sending…' : 'Send test email'}
      </button>
      {status && <p className={status.error ? 'error small-note' : 'small-note'} role="status">{status.text}</p>}
    </div>
  )
}

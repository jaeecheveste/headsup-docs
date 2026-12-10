'use client'

import { useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

// Email + password: no emails needed, so it is reliable in a live demo.
// On a hosted project, turn off Authentication → Providers → Email → "Confirm email".
export default function AuthForm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Both buttons submit the form, so the browser checks the fields first, and the values are read
  // from the form itself (password-manager autofill doesn't always reach React state).
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const mode = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'up' ? 'up' : 'in'
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    if (!email || password.length < 6) { setError('Enter your email and a password of at least 6 characters.'); return }

    setBusy(true); setError(null); setNotice(null)
    if (mode === 'in') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
    } else {
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) setError(error.message)
      else if (!data.session) setNotice('Account created. Check your email to confirm it, then sign in.')
    }
    setBusy(false)
  }

  // One click, no email: Supabase creates a temporary private account (anonymous sign-in).
  async function guest() {
    setBusy(true); setError(null); setNotice(null)
    const { error } = await supabase.auth.signInAnonymously()
    if (error) setError(error.message.includes('nonymous') ? 'Guest access is turned off right now. Create an account instead.' : error.message)
    setBusy(false)
  }

  return (
    <section className="card auth">
      <h2>Sign in or create an account</h2>
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" minLength={6} required /></label>
        {error && <p className="error">{error}</p>}
        {notice && <p className="small-note">{notice}</p>}
        <div className="row">
          <button type="submit" name="mode" value="in" disabled={busy}>Sign in</button>
          <button type="submit" name="mode" value="up" className="ghost" disabled={busy}>Create account</button>
        </div>
      </form>
      <div className="or"><span>or</span></div>
      <button type="button" className="guest" onClick={guest} disabled={busy}>Try it as a guest</button>
      <p className="small-note">No email needed. Your guest documents stay private, but are gone once you sign out.</p>
    </section>
  )
}

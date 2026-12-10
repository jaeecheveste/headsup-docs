'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'

// Email + password: no emails needed, so it is reliable in a live demo.
// On a hosted project, turn off Authentication → Providers → Email → "Confirm email".
export default function AuthForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(mode: 'in' | 'up') {
    setBusy(true); setError(null)
    const { error } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password })
    if (error) setError(error.message)
    setBusy(false)
  }

  return (
    <section className="card auth">
      <h2>Sign in</h2>
      <form onSubmit={e => { e.preventDefault(); submit('in') }}>
        <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" value={password} minLength={6}
          onChange={e => setPassword(e.target.value)} required /></label>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <button type="submit" disabled={busy}>Sign in</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => submit('up')}>Create account</button>
        </div>
      </form>
    </section>
  )
}

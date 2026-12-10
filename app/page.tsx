'use client'

import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type DeadlineTarget } from '@/lib/supabase'
import AuthForm from '@/components/AuthForm'
import Library from '@/components/Library'
import Deadlines from '@/components/Deadlines'
import Suggestions from '@/components/Suggestions'
import Alerts from '@/components/Alerts'
import DeadlineForm from '@/components/DeadlineForm'
import SearchPanel from '@/components/SearchPanel'

export default function Home() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  // Bumped whenever documents or deadlines change, so every panel reloads its data.
  const [version, setVersion] = useState(0)
  const [formTarget, setFormTarget] = useState<DeadlineTarget | null>(null)
  const changed = () => setVersion(v => v + 1)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!ready) return null

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
              strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
          </span>
          <div>
            <h1>HeadsUp Docs</h1>
            {session && <p className="muted">Upload documents once. Get a heads-up before the dates that matter.</p>}
          </div>
        </div>
        {session && (
          <div className="user">
            <Alerts userId={session.user.id} email={session.user.email ?? ''} version={version} />
            <span className="muted">{session.user.is_anonymous ? 'Guest' : session.user.email}</span>
            <button className="ghost" onClick={() => {
              if (session.user.is_anonymous && !confirm('Sign out of the guest account? Its documents will be gone.')) return
              supabase.auth.signOut()
            }}>Sign out</button>
          </div>
        )}
      </header>

      {!session ? (
        <section className="landing">
          <div className="hero">
            <span className="eyebrow">Contracts · bills · leases · policies</span>
            <h2 className="hero-title">Never miss a date<br />buried in a document.</h2>
            <p className="hero-sub">
              Upload a contract, bill or filing. HeadsUp Docs reads it, finds the dates and deadlines that
              matter, and alerts you before they arrive.
            </p>
            <ol className="steps">
              <li><strong>Upload</strong><span>PDF, text or Markdown. Stays private to your account.</span></li>
              <li><strong>We find the dates</strong><span>Renewals, payments, notice periods, expiries, price adjustments.</span></li>
              <li><strong>You get a heads-up</strong><span>30, 7 and 1 day before: live in the app and by email.</span></li>
            </ol>
            <p className="built">
              Built on Supabase: Auth · Storage · pgvector · Edge Functions (built-in AI) · pg_cron · Realtime
            </p>
          </div>
          <AuthForm />
        </section>
      ) : (
        <div className="grid">
          <Library userId={session.user.id} version={version} onChange={changed} onAddDeadline={setFormTarget} />
          <div className="stack">
            <Suggestions version={version} onChange={changed} onAdd={setFormTarget} />
            <Deadlines version={version} onChange={changed} onEdit={setFormTarget} />
            <SearchPanel version={version} onAddDeadline={setFormTarget} />
          </div>
        </div>
      )}

      {formTarget && (
        <DeadlineForm
          target={formTarget}
          onClose={() => setFormTarget(null)}
          onSaved={() => { setFormTarget(null); changed() }}
        />
      )}
    </main>
  )
}

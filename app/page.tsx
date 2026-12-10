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
        <div>
          <h1>HeadsUp Docs</h1>
          <p className="muted">Upload documents once. Get a heads-up before the dates that matter.</p>
        </div>
        {session && (
          <div className="user">
            <Alerts userId={session.user.id} email={session.user.email ?? ''} version={version} />
            <span className="muted">{session.user.email}</span>
            <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        )}
      </header>

      {!session ? (
        <AuthForm />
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

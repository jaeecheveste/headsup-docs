'use client'

import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import AuthForm from '@/components/AuthForm'
import Library from '@/components/Library'
import SearchPanel from '@/components/SearchPanel'

export default function Home() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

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
          <p className="muted">Upload documents, then search them by meaning, not just keywords.</p>
        </div>
        {session && (
          <div className="user">
            <span className="muted">{session.user.email}</span>
            <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
          </div>
        )}
      </header>

      {!session ? (
        <AuthForm />
      ) : (
        <div className="grid">
          <Library userId={session.user.id} />
          <SearchPanel />
        </div>
      )}
    </main>
  )
}

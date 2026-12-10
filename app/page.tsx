'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

// Step 1: prove the app can reach Supabase. Replaced by the real UI in step 5.
export default function Home() {
  const [status, setStatus] = useState('Checking connection…')

  useEffect(() => {
    supabase.auth.getSession().then(({ error }) =>
      setStatus(error ? `Supabase error: ${error.message}` : `Connected to ${process.env.NEXT_PUBLIC_SUPABASE_URL}`))
  }, [])

  return (
    <main className="shell">
      <h1>Doc Search</h1>
      <p className="muted">{status}</p>
    </main>
  )
}

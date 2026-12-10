// Smoke test for the Supabase project in .env.local (local or hosted).
// Usage: npm run smoke
// Creates two throwaway users (A and B) and checks each feature built so far.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter(l => l.includes('=') && !l.trim().startsWith('#'))
    .map(l => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^"|"$/g, '')]),
)
const client = () => createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
})

let failed = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
// Edge Function errors carry the function's own message in the response body.
async function fn(res) {
  if (!res.error) return res.data
  try { return { error: (await res.error.context.json()).error } } catch { return { error: res.error.message } }
}

console.log(`Testing ${env.NEXT_PUBLIC_SUPABASE_URL}\n`)
const t = Date.now()
const a = client()
const b = client()
for (const [c, who] of [[a, 'a'], [b, 'b']]) {
  const { error } = await c.auth.signUp({ email: `smoke-${who}-${t}@example.com`, password: `smoke-${t}-pw` })
  if (error) {
    console.error(`Sign-up failed: ${error.message}\nOn a hosted project, turn off Authentication → Providers → Email → "Confirm email".`)
    process.exit(1)
  }
}
check('two test users signed up', true)

// schema + Row Level Security
const { data: doc, error: insertError } = await a.from('documents').insert({ name: 'smoke-lease.txt' }).select().single()
check('user A can create a document', !insertError, insertError?.message)
if (insertError) process.exit(1)
const { data: seenByB } = await b.from('documents').select('id').eq('id', doc.id)
check('user B cannot see user A\'s document (RLS)', seenByB?.length === 0)
const { data: seenByAnon } = await client().from('documents').select('id')
check('signed-out visitors see no documents', (seenByAnon?.length ?? 0) === 0)

// clean up (the two test users stay in Auth; delete them from the dashboard if you like)
await a.from('documents').delete().eq('id', doc.id)

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)

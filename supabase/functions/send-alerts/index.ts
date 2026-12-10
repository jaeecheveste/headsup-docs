// POST {}            with the service role key (the pg_cron job, via dispatch_email_alerts()):
//   claims every alert waiting for an email and sends one email per user → { users, alerts, failed }
// POST { test: true } with a user's session (the "Send test email" button):
//   sends that user a sample alert email → { sent: true, to }   (at most once a minute)
import { corsHeaders, json } from '../_shared/cors.ts'
import { adminClient, userClient } from '../_shared/supabase.ts'
import { alertEmail, emailProvider, sendMail, type AlertItem } from '../_shared/email.ts'

const APP_URL = Deno.env.get('APP_URL') ?? 'http://localhost:3000'

type Claimed = AlertItem & { id: number; user_id: string; email: string }

async function dispatch() {
  const admin = adminClient()
  const { data, error } = await admin.rpc('claim_email_alerts')
  if (error) return json({ error: error.message }, 500)
  const claimed = (data ?? []) as Claimed[]

  const byUser = new Map<string, Claimed[]>()
  for (const a of claimed) byUser.set(a.user_id, [...(byUser.get(a.user_id) ?? []), a])

  let failed = 0
  for (const items of byUser.values()) {
    try {
      await sendMail(alertEmail(items[0].email, items, APP_URL))
    } catch (err) {
      failed += items.length
      console.error('send-alerts:', (err as Error).message)
      await admin.rpc('release_email_alerts', { ids: items.map(a => a.id) })   // retried next run
    }
  }
  return json({ users: byUser.size, alerts: claimed.length, failed })
}

async function testEmail(req: Request) {
  const { data: { user } } = await userClient(req).auth.getUser()
  if (!user?.email) return json({ error: 'sign in first' }, 401)
  if (!emailProvider()) return json({ error: 'Email is not set up on the server yet (RESEND_API_KEY).' }, 503)

  const admin = adminClient()
  const { data: settings } = await admin.from('email_settings').select('last_test_at').eq('user_id', user.id).maybeSingle()
  if (settings?.last_test_at && Date.now() - Date.parse(settings.last_test_at) < 60_000) {
    return json({ error: 'A test email was just sent. Try again in a minute.' }, 429)
  }
  await admin.from('email_settings').upsert({ user_id: user.id, last_test_at: new Date().toISOString() }, { onConflict: 'user_id' })

  const inDays = (n: number) => {
    const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
  }
  const sample: AlertItem[] = [
    { threshold: 7, due_date: inDays(5), title: 'Sample: last day to give notice', document_name: 'example-lease.pdf' },
  ]
  try {
    const mail = alertEmail(user.email, sample, APP_URL)
    await sendMail({ ...mail, subject: `[Test] ${mail.subject}` })
  } catch (err) {
    return json({ error: (err as Error).message }, 502)
  }
  return json({ sent: true, to: user.email })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (serviceKey && req.headers.get('Authorization') === `Bearer ${serviceKey}`) return dispatch()

  const body = await req.json().catch(() => ({}))
  if (body?.test === true) return testEmail(req)
  return json({ error: 'not allowed' }, 403)
})

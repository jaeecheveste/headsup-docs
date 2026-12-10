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

// embed Edge Function
const chunks = [
  'The tenant may terminate this lease early by giving sixty days written notice and paying a fee equal to one month of rent.',
  'Pets are not allowed in the apartment without prior written consent from the landlord. Reference code ZX-4471.',
  'Preheat the oven to 220 degrees and knead the dough for ten minutes until it becomes smooth and elastic.',
]
for (const batch of [[0, 1], [2]]) {
  const r = await fn(await a.functions.invoke('embed', {
    body: { document_id: doc.id, chunks: batch.map(i => ({ idx: i, content: chunks[i] })) },
  }))
  if (r.error) check(`embed call for chunks ${batch}`, false, r.error)
}
const { count } = await a.from('sections').select('id', { count: 'exact', head: true }).eq('document_id', doc.id)
check('embed function stored 3 chunks with vectors', count === 3, `${count} rows`)
const forged = await fn(await b.functions.invoke('embed', {
  body: { document_id: doc.id, chunks: [{ idx: 9, content: 'injected text' }] },
}))
check('user B cannot add chunks to user A\'s document', Boolean(forged.error))

// semantic search
const sem = await fn(await a.functions.invoke('search', {
  body: { query: 'how can I get out of my rental contract before it ends?', mode: 'semantic', match_count: 3 },
}))
const top = sem.results?.[0]
check('search by meaning finds the lease clause (no shared words)', top?.idx === 0,
  sem.error ?? `top: chunk ${top?.idx}, similarity ${top?.similarity?.toFixed(3)}`)
const semB = await fn(await b.functions.invoke('search', { body: { query: 'terminate lease early', mode: 'semantic' } }))
check('user B\'s search returns nothing of user A', semB.results?.length === 0, semB.error)

// storage bucket
const userId = (await a.auth.getUser()).data.user.id

// Listen for alerts over Realtime from the start: right after a db reset Realtime starts cold and
// takes a few seconds before changes flow, so subscribing early keeps the alert check below honest.
const pushed = []
const channel = a.channel('smoke-alerts')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, p => pushed.push(p.new))
await new Promise(resolve => {
  channel.subscribe(status => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') resolve() })
  setTimeout(resolve, 8000)
})
const path = `${userId}/smoke.txt`
const up = await a.storage.from('files').upload(path, new Blob(['hello']), { upsert: true })
check('user A can upload into their own folder', !up.error, up.error?.message)
const peek = await b.storage.from('files').download(path)
check('user B cannot download user A\'s file', Boolean(peek.error))
const wrongFolder = await b.storage.from('files').upload(`${userId}/evil.txt`, new Blob(['x']))
check('user B cannot upload into user A\'s folder', Boolean(wrongFolder.error))
await a.storage.from('files').remove([path])

// hybrid search
const hyb = await fn(await a.functions.invoke('search', { body: { query: 'ZX-4471', mode: 'hybrid', match_count: 3 } }))
check('hybrid search finds an exact code', hyb.results?.[0]?.idx === 1, hyb.error ?? `top: chunk ${hyb.results?.[0]?.idx}`)

// deadlines (step 10)
const { data: dl, error: dlError } = await a.from('deadlines')
  .insert({ document_id: doc.id, kind: 'notice', title: 'Last day to give notice', due_date: '2027-03-01' })
  .select().single()
check('user A can add a deadline to their own document', !dlError, dlError?.message)
const { data: dlSeenByB } = await b.from('deadlines').select('id')
check('user B cannot see user A\'s deadlines', dlSeenByB?.length === 0)
const { error: attachError } = await b.from('deadlines')
  .insert({ document_id: doc.id, title: 'sneaky', due_date: '2027-01-01' })
check('user B cannot attach a deadline to user A\'s document', Boolean(attachError))
const bId = (await b.auth.getUser()).data.user.id
const { error: giveError } = await a.from('deadlines')
  .insert({ user_id: bId, document_id: doc.id, title: 'gift', due_date: '2027-01-01' })
check('user A cannot create a deadline owned by user B', Boolean(giveError))
const { data: moved } = await b.from('deadlines').update({ title: 'hijacked' }).eq('id', dl?.id).select()
check('user B cannot edit user A\'s deadline', (moved?.length ?? 0) === 0)

// suggested deadlines (step 12): date finder + embedding classification
const datedChunk = 'The first rent adjustment will apply on 15/12/2027 according to the IPC index. The contract ends on 28 February 2029.'
const add = await fn(await a.functions.invoke('embed', { body: { document_id: doc.id, chunks: [{ idx: 3, content: datedChunk }] } }))
if (add.error) check('embed the dated chunk', false, add.error)
async function suggestAll(client, documentId) {
  let cursor = 0, created = 0
  for (let calls = 0; cursor !== null && calls < 50; calls++) {
    let r
    for (let attempt = 0; attempt < 3; attempt++) {  // the CPU limit can cut a call off: retry it
      r = await fn(await client.functions.invoke('suggest', { body: { document_id: documentId, cursor } }))
      if (!r.error || /not found/.test(r.error)) break
    }
    if (r.error) return { error: r.error }
    created += r.created
    cursor = r.next_cursor
  }
  return { created }
}
const first = await suggestAll(a, doc.id)
check('suggest runs over the document', !first.error, first.error)
const { data: sugs } = await a.from('deadline_suggestions').select('kind, title, due_date').eq('document_id', doc.id)
const has = (kind, date) => sugs?.some(x => x.kind === kind && x.due_date === date)
check('finds "15/12/2027" as a price adjustment', has('adjustment', '2027-12-15'), JSON.stringify(sugs))
check('finds "28 February 2029" as the contract end', has('expiry', '2029-02-28'))
check('flags "sixty days written notice" as a notice clause without a date', has('notice', null))
const again = await suggestAll(a, doc.id)
check('running it again creates no duplicates', again.created === 0, `${again.created} new`)
const { data: sugSeenByB } = await b.from('deadline_suggestions').select('id')
check('user B cannot see user A\'s suggestions', sugSeenByB?.length === 0)
const bSuggest = await fn(await b.functions.invoke('suggest', { body: { document_id: doc.id } }))
check('user B cannot run suggest on user A\'s document', Boolean(bSuggest.error))

// alerts (step 13): created by a trigger when a deadline enters a window, pushed with Realtime
const tz = 'America/Argentina/Buenos_Aires'  // same as public.app_today()
const todayAR = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())
const inDays = n => { const d = new Date(`${todayAR}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
async function addDeadline(title, days) {
  const { data, error } = await a.from('deadlines').insert({ document_id: doc.id, title, due_date: inDays(days) }).select().single()
  if (error) throw new Error(error.message)
  return data
}
const alertsFor = async id => (await a.from('alerts').select('threshold, read_at').eq('deadline_id', id)).data ?? []
const in5 = await addDeadline('smoke: in 5 days', 5)
check('a deadline 5 days away gets a 7-day alert right away', JSON.stringify((await alertsFor(in5.id)).map(x => x.threshold)) === '[7]')
for (const [days, want] of [[1, 1], [0, 0], [-2, -1]]) {
  const d = await addDeadline(`smoke: ${days} days`, days)
  const got = (await alertsFor(d.id)).map(x => x.threshold)
  check(`a deadline ${days} day(s) away gets the ${want === -1 ? 'overdue' : want + '-day'} alert`, JSON.stringify(got) === `[${want}]`, JSON.stringify(got))
}
for (const days of [60, -10]) {
  const d = await addDeadline(`smoke: ${days} days`, days)
  check(`no alert for a deadline ${days} days away`, (await alertsFor(d.id)).length === 0)
}
await a.from('deadlines').update({ due_date: inDays(20) }).eq('id', in5.id)
check('moving a deadline replaces its unread alert (7-day → 30-day)', JSON.stringify((await alertsFor(in5.id)).map(x => x.threshold)) === '[30]')
const t0 = Date.now()
while (!pushed.some(x => x.deadline_id === in5.id) && Date.now() - t0 < 8000) await new Promise(r => setTimeout(r, 200))
check('Realtime pushed the new alert to user A\'s browser', pushed.some(x => x.deadline_id === in5.id), `${pushed.length} pushed`)
await a.removeChannel(channel)
const { data: alertsSeenByB } = await b.from('alerts').select('id')
check('user B cannot see user A\'s alerts', alertsSeenByB?.length === 0)
const { error: forgeAlert } = await a.from('alerts').insert({ user_id: userId, deadline_id: in5.id, threshold: 7, due_date: inDays(1), title: 'fake' })
check('nobody can create alerts by hand', Boolean(forgeAlert))
const { data: [oneAlert] } = await a.from('alerts').select('id').eq('deadline_id', in5.id)
const { error: retitle } = await a.from('alerts').update({ title: 'changed' }).eq('id', oneAlert.id)
check('an alert\'s text cannot be changed', Boolean(retitle))
const { error: markRead } = await a.from('alerts').update({ read_at: new Date().toISOString() }).eq('id', oneAlert.id)
check('user A can mark their alert as read', !markRead, markRead?.message)
const { error: runAll } = await a.rpc('generate_alerts')
check('users cannot run the alert generator (it reads everyone\'s deadlines)', Boolean(runAll))

// email alerts (step 14): only against the local stack, where mail goes to Mailpit
const local = /127\.0\.0\.1|localhost/.test(env.NEXT_PUBLIC_SUPABASE_URL)
if (!local) {
  console.log('SKIP  email checks (they read the local mail catcher)')
} else {
  const { execSync } = await import('node:child_process')
  const st = Object.fromEntries(execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .trim().split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, st.SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const mailpit = st.MAILPIT_URL ?? 'http://127.0.0.1:54324'
  const emailA = (await a.auth.getUser()).data.user.email
  const inbox = async to => (await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()).messages ?? []
  const waitMail = async (to, n, ms = 15000) => {
    const t0 = Date.now(); let m = []
    while (Date.now() - t0 < ms) { m = await inbox(to); if (m.length >= n) break; await new Promise(r => setTimeout(r, 500)) }
    return m
  }
  const { data: reqId, error: dispatchErr } = await admin.rpc('dispatch_email_alerts')
  check('the cron dispatcher calls send-alerts when alerts are waiting', !dispatchErr && reqId !== null, dispatchErr?.message)
  const mails = await waitMail(emailA, 1)
  check('user A gets one email for all their new alerts', mails.length === 1, `${mails.length} emails`)
  const mail = mails[0] ? await (await fetch(`${mailpit}/api/v1/message/${mails[0].ID}`)).json() : null
  check('…listing their deadlines', /smoke: 1 days/.test(mail?.Text ?? '') && /smoke: in 5 days/.test(mail?.Text ?? '') === false,
    mail?.Subject)  // the in-5-days deadline's alert was marked read above, so it is not emailed
  const { data: emailed } = await a.from('alerts').select('emailed_at').is('read_at', null)
  check('…and those alerts are marked emailed', emailed?.length > 0 && emailed.every(x => x.emailed_at))
  const { data: again } = await admin.rpc('dispatch_email_alerts')
  check('nothing waiting → the dispatcher does not call the function', again === null)
  await new Promise(r => setTimeout(r, 1500))
  check('…and no second email', (await inbox(emailA)).length === 1)

  const { error: optOut } = await a.from('email_settings').upsert({ alerts_email: false }, { onConflict: 'user_id' })
  check('user A can turn email alerts off', !optOut, optOut?.message)
  await addDeadline('smoke: opted out', 2)
  const { data: whenOff } = await admin.rpc('dispatch_email_alerts')
  check('…then new alerts are not emailed', whenOff === null)
  const { error: forgeTest } = await a.from('email_settings').update({ last_test_at: null }).eq('user_id', userId)
  check('users cannot reset the test-email rate limit', Boolean(forgeTest))
  const { data: settingsSeenByB } = await b.from('email_settings').select('user_id')
  check('user B cannot see user A\'s email settings', settingsSeenByB?.length === 0)

  const { data: t1, error: t1Err } = await a.functions.invoke('send-alerts', { body: { test: true } })
  const testMails = await waitMail(emailA, 2, 8000)
  check('"Send test email" sends a sample to the signed-in user', t1?.sent === true && testMails.some(m => m.Subject.startsWith('[Test]')), t1Err?.message)
  const { error: t2Err } = await a.functions.invoke('send-alerts', { body: { test: true } })
  check('…at most once a minute', t2Err?.context?.status === 429, String(t2Err?.context?.status))
  const { error: notCron } = await a.functions.invoke('send-alerts', { body: {} })
  check('a signed-in user cannot trigger sending everyone\'s alerts', notCron?.context?.status === 403, String(notCron?.context?.status))
}

// guests (anonymous sign-in): same rules as everyone, just no email
const g = client()
const { data: guestAuth, error: guestErr } = await g.auth.signInAnonymously()
if (guestErr) {
  console.log(`SKIP  guest checks (${guestErr.message}; turn on Authentication → Allow anonymous sign-ins)`)
} else {
  check('a visitor can try the app as a guest (no email)', guestAuth.user?.is_anonymous === true && !guestAuth.user.email)
  const { data: guestSees } = await g.from('documents').select('id')
  check('a guest sees none of user A\'s documents', guestSees?.length === 0)
  const { data: gDoc, error: gDocErr } = await g.from('documents').insert({ name: 'guest.txt' }).select().single()
  check('a guest can add their own document', !gDocErr, gDocErr?.message)
  const { data: gDl } = await g.from('deadlines').insert({ document_id: gDoc?.id, title: 'guest: tomorrow', due_date: inDays(1) }).select().single()
  const { data: gAlerts } = await g.from('alerts').select('threshold').eq('deadline_id', gDl?.id ?? -1)
  check('…and gets in-app alerts', gAlerts?.length === 1)
  const { data: aSeesGuest } = await a.from('documents').select('id').eq('id', gDoc?.id ?? -1)
  check('user A cannot see the guest\'s documents', aSeesGuest?.length === 0)
  if (gDoc) await g.from('documents').delete().eq('id', gDoc.id)
}

// clean up (the two test users stay in Auth; delete them from the dashboard if you like)
await a.from('documents').delete().eq('id', doc.id)
const { data: orphans } = await a.from('deadlines').select('id').eq('document_id', doc.id)
check('deleting a document deletes its deadlines', orphans?.length === 0)
const { data: orphanSugs } = await a.from('deadline_suggestions').select('id').eq('document_id', doc.id)
check('…and its suggestions', orphanSugs?.length === 0)
const { data: orphanAlerts } = await a.from('alerts').select('id')
check('…and its alerts', orphanAlerts?.length === 0)

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)

// Sending email, and the alert email itself.
//
// Provider, picked from the function's environment:
//   RESEND_API_KEY set   → Resend (https://resend.com), for the hosted app.
//   otherwise            → the local Supabase mail catcher (Mailpit), only when running locally:
//                          nothing leaves your machine; read mail at http://127.0.0.1:54324.
// EMAIL_FROM sets the sender (with Resend it must be a domain you verified there, or
// "onboarding@resend.dev" for tests, which only delivers to your own Resend account email).

export type Mail = { to: string; subject: string; html: string; text: string }

const FROM = Deno.env.get('EMAIL_FROM') ?? 'HeadsUp Docs <alerts@headsup.local>'

export function emailProvider(): 'resend' | 'local' | null {
  if (Deno.env.get('RESEND_API_KEY')) return 'resend'
  // Local stack: functions talk to the API through the docker network as http://kong:8000.
  if ((Deno.env.get('SUPABASE_URL') ?? '').startsWith('http://kong:')) return 'local'
  return null
}

export async function sendMail(mail: Mail): Promise<void> {
  const provider = emailProvider()
  if (provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    })
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`)
    return
  }
  if (provider === 'local') {
    const m = FROM.match(/^(.*)<(.+)>$/)
    const res = await fetch(`${Deno.env.get('MAILPIT_URL') ?? 'http://inbucket:8025'}/api/v1/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        From: m ? { Name: m[1].trim(), Email: m[2] } : { Email: FROM },
        To: [{ Email: mail.to }],
        Subject: mail.subject, HTML: mail.html, Text: mail.text,
      }),
    })
    if (!res.ok) throw new Error(`Mailpit ${res.status}: ${(await res.text()).slice(0, 200)}`)
    return
  }
  throw new Error('No email provider: set the RESEND_API_KEY secret')
}

// ── The alert email ─────────────────────────────────────────────────────────

export type AlertItem = { threshold: number; due_date: string; title: string; document_name: string | null }

const WINDOW: Record<number, string> = { 30: 'Within 30 days', 7: 'This week', 1: 'Tomorrow', 0: 'Today', [-1]: 'Overdue' }
const COLOR: Record<number, string> = { 30: '#2f6f4f', 7: '#a86a00', 1: '#b4471f', 0: '#b4471f', [-1]: '#b42318' }

const TZ = 'America/Argentina/Buenos_Aires'   // same as public.app_today()
function todayISO() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()) }
function daysUntil(iso: string) { return Math.round((Date.parse(iso) - Date.parse(todayISO())) / 86_400_000) }
function relative(days: number) {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}
function dueText(days: number) {
  if (days < 0) return `was due ${relative(days)}`
  return days <= 1 ? `is due ${relative(days)}` : `is due in ${days} days`
}
function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

export function alertEmail(to: string, items: AlertItem[], appUrl: string): Mail {
  const sorted = [...items].sort((a, b) => a.due_date.localeCompare(b.due_date))
  const first = sorted[0]
  // Lead with the most urgent one: "Pay rent is due tomorrow", "3 deadlines — Pay rent was due 2 days ago".
  const subject = sorted.length === 1
    ? `Heads-up: ${first.title} ${dueText(daysUntil(first.due_date))}`
    : `Heads-up: ${sorted.length} deadlines — ${first.title} ${dueText(daysUntil(first.due_date))}`

  const rows = sorted.map(a => {
    const when = `${formatDate(a.due_date)} · ${relative(daysUntil(a.due_date))}`
    return `<tr><td style="padding:12px 0;border-top:1px solid #e5e7eb">
      <span style="display:inline-block;font-size:12px;font-weight:600;color:${COLOR[a.threshold] ?? '#444'};border:1px solid currentColor;border-radius:999px;padding:1px 8px">${WINDOW[a.threshold] ?? 'Coming up'}</span>
      <div style="font-size:16px;font-weight:600;margin-top:6px">${esc(a.title)}</div>
      <div style="color:#555;font-size:14px">${esc(when)}${a.document_name ? ` · ${esc(a.document_name)}` : ''}</div>
    </td></tr>`
  }).join('')

  const html = `<!doctype html><html><body style="margin:0;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
    <table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:12px;padding:24px" cellpadding="0" cellspacing="0">
      <tr><td><div style="font-size:20px;font-weight:700">HeadsUp Docs</div>
        <p style="color:#555;margin:6px 0 12px">${sorted.length === 1 ? 'A deadline from your documents is coming up.' : `${sorted.length} deadlines from your documents are coming up.`}</p></td></tr>
      ${rows}
      <tr><td style="padding-top:16px;border-top:1px solid #e5e7eb">
        <a href="${esc(appUrl)}" style="display:inline-block;background:#2f6f4f;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Open HeadsUp Docs</a>
        <p style="color:#888;font-size:12px;margin-top:16px">You get this because email alerts are on. Turn them off from the bell in the app.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`

  const text = [
    'HeadsUp Docs',
    '',
    ...sorted.map(a => `- [${WINDOW[a.threshold] ?? 'Coming up'}] ${a.title} — ${formatDate(a.due_date)} (${relative(daysUntil(a.due_date))})${a.document_name ? ` · ${a.document_name}` : ''}`),
    '',
    `Open the app: ${appUrl}`,
    'Turn email alerts off from the bell in the app.',
  ].join('\n')

  return { to, subject, html, text }
}

// Local only: store the function URL and service role key in Vault so the pg_cron job can call
// send-alerts (see supabase/migrations/…08_email_alerts.sql). `npm run db:reset` runs this.
// Hosted: run the same `select public.configure_alert_emails(...)` once in the SQL editor.
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .trim().split('\n').filter(l => l.includes('='))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
)
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } })
// The database reaches the API gateway inside the docker network as http://kong:8000.
const { error } = await admin.rpc('configure_alert_emails', { project_url: 'http://kong:8000', service_role_key: env.SERVICE_ROLE_KEY })
if (error) { console.error('Could not store email secrets:', error.message); process.exit(1) }
console.log('Email alerts: Vault secrets set for the local stack.')

# HeadsUp Docs

Upload contracts, bills and filings. HeadsUp Docs reads them, finds the dates and deadlines that
matter, and alerts you before they arrive.

**Status**

| Feature | State |
|---|---|
| Accounts, per-user documents, upload, search by meaning + keywords | done |
| Deadlines per document (renewals, payments, notice periods, expiries) | done: add by hand, Upcoming panel |
| Suggested deadlines: dates found in the text + clauses that imply one, classified with embeddings | done (no API key) |
| Alerts 30 / 7 / 1 days before, on the day and when overdue: bell + live pop-up | done |
| Alerts by email (one email per run, most urgent first; on/off per user; test button) | done: Resend when hosted, local mail catcher in dev |
| Alerts by Telegram | planned |

Built entirely on Supabase:

| Supabase feature | Used for |
|---|---|
| Auth (email + password) | Accounts |
| Storage (private `files` bucket) | Original uploads, under `<user_id>/…` |
| Postgres + **pgvector** | `sections.embedding vector(384)` + HNSW index |
| Full-text search (`tsvector`) | Keyword half of hybrid search |
| Row Level Security | Each user only sees and searches their own documents |
| Edge Functions | `embed` (index chunks), `search` (query), `suggest` (find deadlines) |
| Triggers + **pg_cron** | Create alerts when a deadline is added, and every morning |
| **Realtime** | Push new alerts to the browser: bell count + pop-up |
| **pg_net** + **Vault** | The cron job calls `send-alerts`; its URL and key are stored encrypted in Vault |
| Built-in AI (`Supabase.ai.Session('gte-small')`) | Embeddings: no API key, runs inside the function |

## Accounts and permissions

Everyone signs in (email + password, Supabase Auth), or clicks **Try it as a guest** (Supabase anonymous sign-in: a private temporary account, no email; in-app alerts only). Every piece of data belongs to the logged-in
user, and Postgres Row Level Security enforces it on the server, so it holds even if someone calls
the API directly instead of using the app.

| Data | Who can read / change it |
|---|---|
| `documents` | only the user who uploaded it |
| `sections` (chunks + vectors) | only the owner of the parent document |
| `deadlines` | only the owner, and only on their own documents |
| `deadline_suggestions` | only the owner, and only on their own documents |
| `deadline_references` (shared reference phrases) | everyone signed in can read; only the server writes |
| `alerts` | only the owner can read, mark read or delete; only the database creates them |
| `email_settings` | only the owner, and only the on/off switch (the test-email rate limit is server-side) |
| Files in Storage | only the owner, under `files/<user_id>/…` |
| Search (`match_sections`, `hybrid_search`) | signed-in users, over their own chunks only |

Deleting a document deletes its chunks, deadlines and suggestions. `npm run smoke` checks these rules with two
test users every run.

## How it works

```
Browser: file ─► extract text (pdf.js for PDFs) ─► split into ~900-char chunks
         ├─► Storage: files/<user_id>/<file>
         ├─► insert documents row
         └─► Edge Function `embed`, 2 chunks per call, one call at a time ─► gte-small ─► insert sections rows

Browser: query ─► Edge Function `search` ─► gte-small(query)
         ─► rpc hybrid_search / match_sections ─► ranked chunks with similarity
```

Text is extracted and chunked **in the browser** so each Edge Function call stays small and fast
(Edge Functions have tight time limits; one big "embed the whole PDF" call would time out).

## Built in steps

Each commit adds one piece and can be tested on its own. `npm run smoke` runs the checks for every
step built so far against whatever Supabase `.env.local` points at (local or hosted).

| Step | Adds | How to test |
|---|---|---|
| 1 | Next.js app + Supabase client | `npm run dev` shows "Connected to …" |
| 2 | `documents` / `sections` tables, pgvector, RLS (`…01_schema.sql`) | `npm run db:reset && npm run smoke` |
| 3 | `embed` Edge Function + model switch | `npm run functions:serve`, then `npm run smoke` |
| 4 | `match_sections()` + `search` function (`…02_semantic_search.sql`) | `npm run smoke` |
| 5 | Storage bucket (`…03_storage.sql`), sign-in, upload UI | `npm run smoke`, then upload files in `npm run dev` |
| 6 | Search UI | search in the app with a question that shares no words with the answer |
| 7 | Hybrid search (`…04_hybrid_search.sql`) + mode toggle | `npm run smoke`, search an exact code in both modes |
| 9 | Project description + feature status | read the README |
| 10 | `deadlines` table with per-user permissions (`…05_deadlines.sql`) | `npm run db:reset && npm run smoke` |
| 11 | Upcoming panel: add / edit / delete deadlines, grouped Overdue / This week / Within 30 days / Later; "+ Deadline from this passage" on search results | in the app: add deadlines yesterday, in 5 days, in 2 months; edit one; a second user sees none |
| 12 | Suggested deadlines (`…06_deadline_suggestions.sql`, `suggest` function, Suggestions panel) | `npm run test:dates`, `npm run smoke`, upload a lease and Add / Dismiss suggestions |
| 13 | Alerts (`…07_alerts.sql`: table, trigger, daily `pg_cron` job, Realtime; bell + pop-up in the app) | `npm run smoke`; add a deadline 3 days out and watch the pop-up |
| 14 | Email alerts (`…08_email_alerts.sql`, `send-alerts` function, switch + test button under the bell) | `npm run db:reset && npm run smoke`; open http://127.0.0.1:54324 to read the mail |

To try an earlier step: `git checkout <commit>`, `npm run db:reset`, `npm run smoke`
(`git checkout main` to come back). On a hosted project, deploy the same way step by step:
`npx supabase db push` applies only the migrations it hasn't applied yet, and
`npx supabase functions deploy <name>` deploys one function.

## Files

```
supabase/migrations/…01_schema.sql            tables, indexes, RLS, grants
supabase/migrations/…02_semantic_search.sql   match_sections()
supabase/migrations/…03_storage.sql           private "files" bucket + policies
supabase/migrations/…04_hybrid_search.sql     keyword column + hybrid_search()
supabase/migrations/…05_deadlines.sql         deadlines table + RLS
supabase/migrations/…06_deadline_suggestions.sql  reference phrases + suggestions table + RLS
supabase/migrations/…07_alerts.sql            alerts table, trigger, daily pg_cron job, Realtime
supabase/migrations/…08_email_alerts.sql      email settings, claim/release, cron → pg_net → send-alerts
supabase/functions/embed/index.ts             embed + store a batch of chunks
supabase/functions/search/index.ts            embed the query + run the search
supabase/functions/suggest/index.ts           find dates + classify sentences → suggestions
supabase/functions/send-alerts/index.ts       email new alerts (cron) or a test email (user)
supabase/functions/_shared/email.ts           Resend / local Mailpit sender + the alert email
supabase/functions/_shared/date-finder.ts     English/Spanish date finder (unit-tested)
supabase/functions/_shared/                   CORS, user-scoped client, embedding model
app/page.tsx                                  auth gate + layout
components/AuthForm.tsx, Library.tsx, SearchPanel.tsx
components/Deadlines.tsx, DeadlineForm.tsx   Upcoming panel + add/edit form
components/Suggestions.tsx                    suggested deadlines: Add / Dismiss
components/Alerts.tsx                         bell, alert list, live pop-ups (Realtime)
components/EmailSettings.tsx                  "Email me alerts" switch + "Send test email"
lib/chunk.ts, lib/extract.ts, lib/supabase.ts, lib/dates.ts, lib/functions.ts
scripts/smoke-test.mjs                        npm run smoke
scripts/test-date-finder.mts                  npm run test:dates
scripts/local-email-secrets.mjs               stores local Vault secrets (run by npm run db:reset)
```

## Run locally (needs Docker and Node 22.6+)

```bash
nvm use                            # .nvmrc pins Node 24 (Next.js 15 and the TS tests need it)
npm install
npm run db:start                   # first run downloads images (includes Realtime)
cp .env.local.example .env.local   # paste API_URL and ANON_KEY from `npx supabase status`
npm run functions:serve            # in a second terminal
npm run smoke                      # all checks should pass
npm run dev                        # http://localhost:3000
```

`db:start` applies the migrations. After changing them, run `npm run db:reset` (wipes local data).

## Deploy to a hosted project (what you demo)

1. Create a project at supabase.com.
2. Link and push:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   npx supabase functions deploy embed
   npx supabase functions deploy search
   ```
   (`db push` asks for the database password you set when creating the project.)
3. Dashboard → Authentication → Sign In / Providers: turn **on** "Allow anonymous sign-ins" (guest button).
   Then Providers → Email: turn **off** "Confirm email"
   (otherwise sign-up waits for an email, and the default mailer is rate-limited).
4. Put the project URL and anon/publishable key (Project Settings → API) in `.env.local`,
   run `npm run smoke`, then `npm run dev`, or deploy the frontend to Vercel with the same two env vars.

No SQL editor clicks needed: everything is in the migrations.

## How suggested deadlines work

After an upload (or **Find dates** on a document) the `suggest` Edge Function:

1. **Finds candidate sentences**: ones with a future date (`date-finder.ts`: `15/12/2026`,
   `1 de marzo de 2027`, `March 1, 2027`, ISO…) and ones that describe a period without a date
   ("sixty days written notice", "adjusted every 6 months").
2. **Classifies each sentence with embeddings**: it embeds the sentence and compares it (cosine
   similarity) with reference phrases stored in `deadline_references`, one or more per kind:
   adjustment, notice, renewal, payment, expiry, start. The closest kind wins if it is close enough
   (≥ 0.82 for dated sentences, otherwise "Date in document"; ≥ 0.80 for undated clauses, otherwise
   nothing). Embeddings are weak at opposites ("starts" vs "ends"), so for start/end a keyword check
   picks the direction.
3. **Saves suggestions**, never duplicated on re-runs; dismissed ones stay dismissed. **Add** opens
   the deadline form prefilled (a clause without a date asks you to pick one); **Dismiss** hides it.

The reference phrases' own embeddings are computed by the function the first time it runs, a few
per call (the first upload on a fresh project takes a few extra seconds).

Measured on sample documents (lease, invoice, warranty/insurance, decoys): 11/11 dates and clauses
labelled correctly; unrelated dates ("founded on…", "conference on…") come out as a generic
"Date in document". Tune by editing the phrases in the migration or the thresholds in
`supabase/functions/suggest/index.ts`.

## How alerts work

All in Postgres, no server to run:

- A deadline gets an alert when it enters a window: **30 days**, **7 days**, **1 day**, **the day
  itself**, or **overdue** (up to 3 days late). Only the most urgent window counts, so a deadline
  added 5 days ahead gets the 7-day alert, not the 30-day one too.
- A **trigger** creates the alert as soon as a deadline is added or its date changes (a moved
  deadline drops its unread alerts). A **`pg_cron` job** runs `generate_alerts()` every day at
  12:00 UTC (09:00 in Buenos Aires) as deadlines move into the next window. Re-running never
  duplicates.
- "Today" is Argentina time (`public.app_today()`; change the zone there).
- The `alerts` table is in the **Realtime** publication: the bell's count and a pop-up update the
  moment an alert is created, only for its owner (RLS applies to Realtime too).

Hosted: the migration enables `pg_cron` and adds the table to Realtime, so `supabase db push` is
enough (Dashboard → Integrations → Cron shows the job).

## How email alerts work

- Every 10 minutes a `pg_cron` job runs `dispatch_email_alerts()`. If no alert is waiting it stops
  there (no function call). Otherwise it calls the `send-alerts` Edge Function with `pg_net`.
- `send-alerts` claims the waiting alerts (so two runs can't send the same one), sends **one email
  per user** listing them, most urgent first, and puts them back for the next run if sending fails.
- Skipped: alerts already read in the app, older than 2 days, and users who switched email off
  (bell → "Email me alerts"). "Send test email" sends a sample, at most once a minute.
- The function URL and service role key live in **Supabase Vault**, never in the repo.

**Locally** mail never leaves your machine: it lands in the Supabase mail catcher at
http://127.0.0.1:54324. `npm run db:reset` stores the local Vault secrets for you.

**Hosted** (needs a free [Resend](https://resend.com) account):

```bash
npx supabase secrets set RESEND_API_KEY=<your key> EMAIL_FROM="HeadsUp Docs <alerts@your-domain>" APP_URL=https://your-app-url
npx supabase functions deploy send-alerts
```

Then once, in the Dashboard SQL editor (find both values under Project Settings → API):

```sql
select public.configure_alert_emails('https://<project-ref>.supabase.co', '<service_role key>');
```

`EMAIL_FROM` must use a domain you verified in Resend. Without one, use
`onboarding@resend.dev`, which only delivers to the email of your Resend account.

## Embedding provider

`supabase/functions/_shared/model.ts` supports two providers, both 384-dim (no schema change):

| | `gte-small` (default) | `openai` |
|---|---|---|
| Setup | nothing | `npx supabase secrets set EMBEDDING_PROVIDER=openai OPENAI_API_KEY=sk-...` |
| Languages | English | multilingual (Spanish works) |
| Speed | ~0.7 s per 2 chunks, sequential (CPU-limited) | one call for up to 64 chunks |
| Future | Supabase logs a warning that built-in inference may be deprecated | stable API |

Locally, put the same variables in `supabase/functions/.env`. With `openai`, raise `BATCH` (e.g. 32)
and `PARALLEL` (e.g. 3) in `components/Library.tsx`. **Don't mix providers**: after switching,
delete and re-upload documents.

## Limits to know

- **Edge Function CPU limit (~2 s).** gte-small uses ~0.5 s of CPU per 900-char chunk, so the browser
  sends 2 chunks per call, one call at a time, and retries a call that gets cut off. Parallel calls
  share one worker's CPU budget and all fail together, so don't raise `PARALLEL` with gte-small.
  Measured locally: a 40-chunk document indexes in ~30 s.
- **gte-small similarity scores are compressed**: unrelated text still scores ~0.70–0.75 and good
  matches ~0.80–0.92. Judge by the ranking, not the absolute percentage.
- **gte-small is English-focused** and reads up to ~512 tokens per chunk. For Spanish or mixed
  documents use `EMBEDDING_PROVIDER=openai` (see above). The date finder itself reads Spanish
  dates either way; it's the classification and search that get weaker. If you switch provider,
  also clear `deadline_references.embedding` so the reference phrases are re-embedded.
- **Scanned PDFs** have no text layer: they upload but produce no chunks (the app says so).
- Keep demo files to a few dozen pages; big files just take longer (progress bar shows it).

## Demo script (2 minutes)

1. Sign up, drop 2–3 documents (a contract, a manual, some notes).
2. Search a question that shares **no words** with the answer, in "Meaning only" mode, and show it
   still finds the right passage.
3. Search an exact code / name and show "Hybrid" catches what pure meaning misses.
4. Sign in as a second user: their search returns nothing from the first user's files (RLS).

## Stretch goals

1. **Ask**: a third Edge Function that sends the top 5 chunks to a chat model (Claude, OpenAI)
   and returns an answer with citations to `document_name` + chunk.
2. **Background ingestion**: Storage upload → database trigger → `pgmq` queue → cron-run worker,
   so large files index without the browser staying open.
3. **Filters**: search within one document or a date range (add `where` clauses to the SQL functions).
4. **Show in context**: click a result to see the chunks before and after it (`idx ± 1`).

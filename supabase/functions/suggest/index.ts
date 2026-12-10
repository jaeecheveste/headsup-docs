// POST { document_id: number, cursor?: number, debug?: boolean }
//   → { total, processed, created, next_cursor: number | null }
//
// Suggests deadlines for one of the caller's documents:
//   1. Find candidate sentences: those with a future date (date-finder.ts), and those that
//      describe a period without a date ("sixty days written notice", "every 6 months").
//   2. Embed each candidate sentence and compare it with reference phrases per deadline kind
//      (cosine similarity). The closest kind wins if it is close enough.
//   3. Save suggestions; the user accepts or dismisses them in the app.
// Embedding costs CPU, and Edge Functions stop at ~2 s, so each call handles PAGE sentences
// and returns next_cursor; the browser keeps calling until it is null. The very first calls on
// a fresh database also embed the reference phrases (deadline_references), REF_BATCH per call.
import { corsHeaders, json } from '../_shared/cors.ts'
import { adminClient, userClient } from '../_shared/supabase.ts'
import { embed } from '../_shared/model.ts'
import { findDates, sentences, type FoundDate } from '../_shared/date-finder.ts'

const PAGE = 2          // candidate sentences embedded per call
const REF_BATCH = 3     // reference phrases embedded per call while warming up
const MAX_SENTENCE = 400

type Kind = 'renewal' | 'payment' | 'notice' | 'expiry' | 'adjustment' | 'other'
type Ref = { kind: Kind; label: string; vec: number[] }

// Thresholds for gte-small, whose similarities are compressed (unrelated ≈ 0.70–0.75).
// A dated sentence below MIN_DATED still becomes a generic "Date in document" suggestion;
// an undated clause must reach MIN_CLAUSE to be suggested at all.
const MIN_DATED = 0.82
const MIN_CLAUSE = 0.80
const CLAUSE_KINDS: Kind[] = ['notice', 'adjustment', 'renewal', 'expiry', 'payment']

// A period without a date: "60 days", "sixty days", "6 meses", "every month", "cada mes".
const PERIOD = /\b(\d{1,3}|one|two|three|six|ten|fifteen|thirty|sixty|ninety|un|uno|dos|tres|seis|diez|quince|treinta|sesenta|noventa)\s+(business\s+|h[aá]biles\s+)?(days?|months?|years?|d[ií]as|meses|años)\b|\b(every|cada)\s+(\w+\s+)?(days?|weeks?|months?|years?|d[ií]as|semanas?|mes(es)?|años?)\b/i

// Embeddings tell the topic ("contract period") but are weak at opposites ("starts" vs "ends"),
// so for those two labels a keyword check picks the direction.
const ENDS = /\b(ends?|ending|expires?|expiry|expiration|terminat\w*|until|finaliza\w*|vence\w*|vencimiento|hasta|culmina\w*|termina\w*)\b/i
const STARTS = /\b(starts?|starting|begins?|beginning|commenc\w*|effective|inicia\w*|comienza\w*|desde|a\s+partir)\b/i
function direction(best: Ref, sentence: string): Pick<Ref, 'kind' | 'label'> {
  if (best.label !== 'Start date' && best.label !== 'Contract end') return best
  const ends = ENDS.test(sentence), starts = STARTS.test(sentence)
  if (ends && !starts) return { kind: 'expiry', label: 'Contract end' }
  if (starts && !ends) return { kind: 'other', label: 'Start date' }
  return best
}

// Reference vectors live in Postgres. Returns null while some are still being embedded.
async function references(): Promise<Ref[] | null> {
  const admin = adminClient()
  const { data: missing } = await admin.from('deadline_references')
    .select('id, phrase').is('embedding', null).order('id').limit(REF_BATCH)
  if (missing && missing.length > 0) {
    for (const r of missing) {
      const vec = await embed(r.phrase)
      await admin.from('deadline_references').update({ embedding: JSON.stringify(vec) }).eq('id', r.id)
    }
    return null
  }
  const { data } = await admin.from('deadline_references').select('kind, label, embedding')
  return (data ?? []).map(r => ({ kind: r.kind, label: r.label, vec: JSON.parse(r.embedding) }))
}

// Vectors are normalized, so the dot product is the cosine similarity.
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0)

type Candidate = { sectionId: number; sentence: string; dates: FoundDate[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const { document_id, cursor = 0, debug = false } = await req.json()
    if (!document_id) return json({ error: 'document_id is required' }, 400)

    // As the caller: RLS returns nothing for someone else's document.
    const sb = userClient(req)
    const { data: sections, error } = await sb
      .from('sections').select('id, idx, content').eq('document_id', document_id).order('idx')
    if (error) return json({ error: error.message }, 400)
    if (!sections?.length) return json({ error: 'document not found' }, 404)

    const today = new Date().toISOString().slice(0, 10)
    const candidates: Candidate[] = []
    const seen = new Set<string>() // chunks overlap, so the same sentence can appear twice
    for (const s of sections) {
      for (const { text } of sentences(s.content)) {
        if (seen.has(text)) continue
        const dates = findDates(text).filter(d => d.iso >= today)
        if (dates.length > 0 || PERIOD.test(text)) {
          seen.add(text)
          candidates.push({ sectionId: s.id, sentence: text, dates })
        }
      }
    }

    const refs = await references()
    if (!refs) {
      // Still warming up the reference vectors: ask the browser to call again, same cursor.
      return json({ total: candidates.length, processed: cursor, created: 0, next_cursor: cursor, warming: true })
    }

    const page = candidates.slice(cursor, cursor + PAGE)
    const rows = []
    const scored = []
    for (const c of page) {
      const v = await embed(c.sentence.slice(0, MAX_SENTENCE))
      const sims = refs.map(r => ({ ...r, sim: dot(v, r.vec) })).sort((a, b) => b.sim - a.sim)
      const best = sims[0]
      if (debug) scored.push({ sentence: c.sentence, dates: c.dates.map(d => d.iso), top: sims.slice(0, 3).map(s => `${s.kind} ${s.sim.toFixed(3)}`) })

      if (c.dates.length > 0) {
        const confident = best.sim >= MIN_DATED
        const { kind, label } = direction(best, c.sentence)
        for (const d of c.dates) {
          rows.push({
            document_id, section_id: c.sectionId,
            kind: confident ? kind : 'other',
            title: confident ? label : 'Date in document',
            due_date: d.iso, date_text: d.text, snippet: c.sentence.slice(0, 500), score: best.sim,
          })
        }
      } else {
        const clause = sims.find(s => CLAUSE_KINDS.includes(s.kind))!
        if (clause === best && clause.sim >= MIN_CLAUSE) {
          rows.push({
            document_id, section_id: c.sectionId, kind: clause.kind, title: clause.label,
            due_date: null, date_text: null, snippet: c.sentence.slice(0, 500), score: clause.sim,
          })
        }
      }
    }

    let created = 0
    if (rows.length > 0) {
      const { data, error } = await sb.from('deadline_suggestions')
        .upsert(rows, { onConflict: 'document_id,section_id,kind,due_date', ignoreDuplicates: true })
        .select('id')
      if (error) return json({ error: error.message }, 400)
      created = data?.length ?? 0
    }

    const next = cursor + PAGE
    return json({
      total: candidates.length,
      processed: Math.min(next, candidates.length),
      created,
      next_cursor: next < candidates.length ? next : null,
      ...(debug ? { scored } : {}),
    })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})

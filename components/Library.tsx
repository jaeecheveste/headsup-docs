'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, type DeadlineTarget, type DocumentRow } from '@/lib/supabase'
import { chunkText } from '@/lib/chunk'
import { ACCEPTED, extractText } from '@/lib/extract'
import { errorText, findDeadlines } from '@/lib/functions'

// gte-small costs ~0.5 s CPU per chunk and Edge Functions stop at ~2 s, so send
// 2 chunks per call, one call at a time, and retry a call that gets cut off.
// Calls sent in parallel land in the same worker and share its CPU budget, so
// PARALLEL > 1 only helps with a hosted provider (EMBEDDING_PROVIDER=openai).
const BATCH = 2
const PARALLEL = 1
const RETRIES = 2

type Progress = { file: string; step: string; done: number; total: number }

export default function Library({
  userId,
  version,
  onChange,
  onAddDeadline,
}: {
  userId: string
  version: number
  onChange: () => void
  onAddDeadline: (target: DeadlineTarget) => void
}) {
  const [docs, setDocs] = useState<DocumentRow[]>([])
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('documents').select('*, deadlines(count)').order('created_at', { ascending: false })
    if (error) setError(error.message)
    else setDocs(data ?? [])
  }, [])

  useEffect(() => { load() }, [load, version])

  async function ingest(file: File) {
    setProgress({ file: file.name, step: 'Reading text', done: 0, total: 1 })
    const text = await extractText(file)
    const chunks = chunkText(text)
    if (chunks.length === 0) throw new Error(`${file.name}: no text found (scanned PDFs need OCR first)`)

    setProgress({ file: file.name, step: 'Uploading', done: 0, total: chunks.length })
    const path = `${userId}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`
    const up = await supabase.storage.from('files').upload(path, file)
    if (up.error) throw up.error

    const { data: doc, error } = await supabase.from('documents')
      .insert({ name: file.name, storage_path: path, chunk_count: chunks.length })
      .select().single()
    if (error) { await supabase.storage.from('files').remove([path]); throw error }

    try {
      const batches: { idx: number; content: string }[][] = []
      for (let i = 0; i < chunks.length; i += BATCH) {
        batches.push(chunks.slice(i, i + BATCH).map((content, j) => ({ idx: i + j, content })))
      }
      let done = 0
      setProgress({ file: file.name, step: 'Embedding', done, total: chunks.length })
      const send = async (batch: { idx: number; content: string }[]) => {
        for (let attempt = 0; ; attempt++) {
          const res = await supabase.functions.invoke('embed', { body: { document_id: doc.id, chunks: batch } })
          if (!res.error) break
          if (attempt >= RETRIES) throw new Error(await errorText(res.error))
          await new Promise(r => setTimeout(r, 500 * (attempt + 1)))
        }
        done += batch.length
        setProgress({ file: file.name, step: 'Embedding', done, total: chunks.length })
      }
      let next = 0
      const worker = async () => { while (next < batches.length) await send(batches[next++]) }
      await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker))
    } catch (e) {
      // Leave nothing half-indexed behind.
      await supabase.from('documents').delete().eq('id', doc.id)
      await supabase.storage.from('files').remove([path])
      throw e
    }

    // Read the new document for dates. A failure here keeps the document; "Find dates" retries.
    await findDates(doc.id, file.name)
  }

  async function findDates(documentId: number, name: string) {
    setProgress({ file: name, step: 'Finding dates', done: 0, total: 1 })
    try {
      await findDeadlines(documentId, (done, total) =>
        setProgress({ file: name, step: 'Finding dates', done, total: Math.max(total, 1) }))
    } catch (e) {
      setError(`${name}: finding dates failed (${e instanceof Error ? e.message : e}). Try "Find dates".`)
    }
  }

  async function findDatesAgain(doc: DocumentRow) {
    setError(null)
    await findDates(doc.id, doc.name)
    setProgress(null)
    onChange()
  }

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return
    setError(null)
    for (const file of Array.from(files)) {
      try { await ingest(file) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    }
    setProgress(null)
    if (input.current) input.current.value = ''
    onChange()
  }

  async function remove(doc: DocumentRow) {
    if (!confirm(`Delete "${doc.name}" and its deadlines?`)) return
    await supabase.from('documents').delete().eq('id', doc.id)
    if (doc.storage_path) await supabase.storage.from('files').remove([doc.storage_path])
    onChange()
  }

  async function open(doc: DocumentRow) {
    if (!doc.storage_path) return
    const { data } = await supabase.storage.from('files').createSignedUrl(doc.storage_path, 60)
    if (data) window.open(data.signedUrl, '_blank')
  }

  return (
    <section className="card">
      <h2>Your documents</h2>

      <div
        className={`drop ${dragging ? 'over' : ''}`}
        onClick={() => input.current?.click()}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
      >
        <strong>Drop files or click to upload</strong>
        <span className="muted">PDF, TXT, Markdown, CSV, JSON</span>
        <input ref={input} type="file" accept={ACCEPTED} multiple hidden
          onChange={e => handleFiles(e.target.files)} />
      </div>

      {progress && (
        <div className="progress">
          <div className="muted">{progress.step} · {progress.file} · {progress.done}/{progress.total} {progress.step === 'Finding dates' ? 'sentences' : 'chunks'}</div>
          <div className="bar"><span style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} /></div>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <ul className="docs">
        {docs.length === 0 && <li className="muted">No documents yet.</li>}
        {docs.map(doc => (
          <li key={doc.id}>
            <button className="link" onClick={() => open(doc)} title="Open original">{doc.name}</button>
            <span className="muted">
              {doc.chunk_count} chunks
              {(doc.deadlines?.[0]?.count ?? 0) > 0 && <> · {doc.deadlines![0].count} deadline{doc.deadlines![0].count > 1 ? 's' : ''}</>}
            </span>
            <span className="doc-actions">
              <button className="ghost small" onClick={() => onAddDeadline({ documentId: doc.id, documentName: doc.name })}>
                + Deadline
              </button>
              <button className="ghost small" disabled={progress !== null} onClick={() => findDatesAgain(doc)}
                title="Read this document again for dates and deadlines">Find dates</button>
              <button className="ghost small" onClick={() => remove(doc)} aria-label={`Delete ${doc.name}`}>✕</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

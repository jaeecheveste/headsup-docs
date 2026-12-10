// Split text into ~900-character chunks on paragraph / sentence boundaries,
// with a little overlap so an idea cut at a boundary still appears whole in one chunk.
// gte-small reads at most 512 tokens (~2000 chars), so 900 leaves room.

const TARGET = 900
const OVERLAP = 150

export function chunkText(raw: string): string[] {
  const text = raw.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  if (!text) return []

  // Paragraphs, then split any oversized paragraph into sentences.
  const pieces: string[] = []
  for (const para of text.split(/\n\s*\n/)) {
    const p = para.trim()
    if (!p) continue
    if (p.length <= TARGET) pieces.push(p)
    else pieces.push(...(p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p]).map(s => s.trim()))
  }

  const chunks: string[] = []
  let current = ''
  for (const piece of pieces) {
    // A single sentence longer than TARGET: hard-split it.
    if (piece.length > TARGET) {
      if (current) { chunks.push(current); current = '' }
      for (let i = 0; i < piece.length; i += TARGET - OVERLAP) chunks.push(piece.slice(i, i + TARGET))
      continue
    }
    if (current && current.length + piece.length + 1 > TARGET) {
      chunks.push(current)
      current = current.slice(-OVERLAP).replace(/^\S*\s/, '') + ' ' + piece
    } else {
      current = current ? current + '\n' + piece : piece
    }
  }
  if (current) chunks.push(current)

  return chunks.filter(c => c.trim().length >= 40)
}

// Find calendar dates written in English or Spanish text. Pure TypeScript (no Deno or Node
// APIs) so it runs in the Edge Function and in the unit test (scripts/test-date-finder.mts).
//
// Recognised:
//   15/12/2026, 15-12-2026, 15.12.2026  day first (Argentina); month first only when the
//                                       first number cannot be a month (12/31/2026)
//   2026-12-15                          ISO
//   1 de marzo de 2027, 1° de marzo 2027, 1 marzo 2027, 1ro de marzo de 2027
//   1 March 2027, March 1, 2027, March 1st 2027, Mar 1 2027
// Not recognised (on purpose): dates without a year, relative periods ("within 60 days").

export type FoundDate = {
  iso: string    // YYYY-MM-DD
  text: string   // the exact text matched
  index: number  // position in the input
}

const MONTHS: Record<string, number> = {
  // English
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
  // Spanish
  enero: 1, ene: 1, febrero: 2, marzo: 3, abril: 4, abr: 4, mayo: 5, junio: 6, julio: 7,
  agosto: 8, ago: 8, septiembre: 9, setiembre: 9, set: 9, octubre: 10, noviembre: 11,
  diciembre: 12, dic: 12,
}

const MONTH_NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')
const DAY = String.raw`(\d{1,2})(?:\s*(?:°|º|ro|st|nd|rd|th))?`
const YEAR = String.raw`(\d{4})`

const PATTERNS: { re: RegExp; parts: (m: RegExpExecArray) => [number, number, number] | null }[] = [
  { // ISO 2026-12-15
    re: new RegExp(String.raw`\b${YEAR}-(\d{1,2})-(\d{1,2})\b`, 'g'),
    parts: m => [+m[1], +m[2], +m[3]],
  },
  { // 15/12/2026, 15-12-2026, 15.12.2026 (day first unless impossible)
    re: new RegExp(String.raw`\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-]${YEAR}\b`, 'g'),
    parts: m => {
      const a = +m[1], b = +m[2], y = +m[3]
      if (b <= 12) return [y, b, a]
      if (a <= 12) return [y, a, b]
      return null
    },
  },
  { // 1 de marzo de 2027, 1 March 2027, 1° de marzo, 2027
    re: new RegExp(String.raw`\b${DAY}\s*(?:de\s+)?(${MONTH_NAMES})\.?\s*(?:de\s+|del\s+|,\s*)?${YEAR}\b`, 'gi'),
    parts: m => [+m[3], MONTHS[m[2].toLowerCase()], +m[1]],
  },
  { // March 1, 2027, Mar 1st 2027
    re: new RegExp(String.raw`\b(${MONTH_NAMES})\.?\s+${DAY},?\s+${YEAR}\b`, 'gi'),
    parts: m => [+m[3], MONTHS[m[1].toLowerCase()], +m[2]],
  },
]

function toISO(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const date = new Date(Date.UTC(y, m - 1, d))
  if (date.getUTCMonth() !== m - 1) return null // 31/02 and friends
  return date.toISOString().slice(0, 10)
}

export function findDates(text: string): FoundDate[] {
  const found: FoundDate[] = []
  for (const { re, parts } of PATTERNS) {
    re.lastIndex = 0
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const p = parts(m)
      const iso = p && toISO(...p)
      if (!iso) continue
      const end = m.index + m[0].length
      // Skip a match that overlaps one already found (patterns can see the same text twice).
      if (found.some(f => m!.index < f.index + f.text.length && end > f.index)) continue
      found.push({ iso, text: m[0], index: m.index })
    }
  }
  return found.sort((a, b) => a.index - b.index)
}

// Split text into sentences, keeping each sentence's start offset.
export function sentences(text: string): { text: string; index: number }[] {
  const out: { text: string; index: number }[] = []
  // A full stop only ends a sentence when followed by whitespace and an upper-case letter or a
  // line break, so "15.12.2026" and "Art. 5" stay whole.
  const re = /[^\n]+?(?:[.!?](?=\s+[A-ZÁÉÍÓÚÑ¿¡"(])|\n|$)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0].length === 0) { re.lastIndex++; continue }
    const s = m[0].trim()
    if (s) out.push({ text: s, index: m.index + m[0].indexOf(s) })
  }
  return out
}

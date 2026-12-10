// Date helpers for deadlines. Dates are plain calendar days (YYYY-MM-DD), compared in the
// viewer's local time zone, so "today" means the user's today.

export type Urgency = 'overdue' | 'week' | 'month' | 'later'

export const URGENCY_ORDER: Urgency[] = ['overdue', 'week', 'month', 'later']
export const URGENCY_LABEL: Record<Urgency, string> = {
  overdue: 'Overdue',
  week: 'This week',
  month: 'Within 30 days',
  later: 'Later',
}

export function todayISO(now = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export function addDaysISO(days: number, from = todayISO()): string {
  const d = new Date(`${from}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysUntil(dueISO: string, today = todayISO()): number {
  return Math.round((Date.parse(`${dueISO}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}

export function urgency(days: number): Urgency {
  if (days < 0) return 'overdue'
  if (days <= 7) return 'week'
  if (days <= 30) return 'month'
  return 'later'
}

export function relative(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatAmount(amount: number | null, currency: string | null): string | null {
  if (amount === null || amount === undefined) return null
  try {
    return currency
      ? new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(amount)
      : new Intl.NumberFormat().format(amount)
  } catch {
    return `${amount} ${currency ?? ''}`.trim()
  }
}

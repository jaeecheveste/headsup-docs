// Unit test for the date finder. Run: npm run test:dates   (Node 22.6+ runs TypeScript directly)
import { findDates, sentences } from '../supabase/functions/_shared/date-finder.ts'

let failed = 0
function eq(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`)
  if (!ok) failed++
}
const isos = (t: string) => findDates(t).map(d => d.iso)

eq('day-first slash', isos('Vence el 15/12/2026.'), ['2026-12-15'])
eq('day-first dash and dot', isos('Due 05-01-2027 or 05.02.2027'), ['2027-01-05', '2027-02-05'])
eq('month-first only when day-first is impossible', isos('Paid on 12/31/2026'), ['2026-12-31'])
eq('ISO', isos('Effective 2027-03-01'), ['2027-03-01'])
eq('Spanish long', isos('a partir del 1 de marzo de 2027'), ['2027-03-01'])
eq('Spanish ordinal + no "de" before year', isos('el 1° de marzo 2027 y el 1ro de abril del 2027'), ['2027-03-01', '2027-04-01'])
eq('Spanish setiembre / abbreviation', isos('30 de setiembre de 2027, 2 dic 2027'), ['2027-09-30', '2027-12-02'])
eq('English day month year', isos('The lease starts on 1 March 2026'), ['2026-03-01'])
eq('English month day, year', isos('Renews on March 1, 2027 and June 3rd 2027'), ['2027-03-01', '2027-06-03'])
eq('impossible dates ignored', isos('31/02/2027 and 2027-13-01 and 45/45/2027'), [])
eq('years out of range ignored', isos('Law 1/1/1890 and 1/1/2300'), [])
eq('no year: not a date', isos('every 15 of March'), [])
eq('plain numbers are not dates', isos('Rent 450.000 ARS, 60 days, 6 months'), [])
eq('exact text kept', findDates('Pay by 1 de marzo de 2027!').map(d => d.text), ['1 de marzo de 2027'])
eq('sentences keep dates whole', sentences('Rent due 15.12.2026. Notice: 60 days. Art. 5 applies').map(s => s.text),
  ['Rent due 15.12.2026.', 'Notice: 60 days.', 'Art. 5 applies'])
eq('sentences split on line breaks', sentences('Line one\nLine two').map(s => s.text), ['Line one', 'Line two'])

console.log(failed ? `\n${failed} failed` : '\nAll date-finder tests passed')
process.exit(failed ? 1 : 0)

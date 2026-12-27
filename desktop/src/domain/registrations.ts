import { blankToNull, type Checked, checked, sameName } from './checked'
import { isRealDate } from './taxonomies/validate'
import { formatDateLong, toLocal } from './time'

export type Term = {
  id: number
  member_no: string | null
  grade: string | null
  starts_on: string | null
  expires_on: string | null
  fee_cents: number | null
}
type Columns = {
  name: string
  member_no: string | null
  grade: string | null
  website: string | null
  notes: string | null
  starts_on: string | null
  expires_on: string | null
  renew_from: string | null
  term_months: number | null
  fee_cents: number | null
}
export type Registration = Columns & {
  id: number
  archived: 0 | 1
  leagueIds: number[]
  /** Earlier periods, newest first. */
  terms: Term[]
  /** Scheduled matches that need it, after it expires. */
  matchesAfter: number
}
export type RegistrationDraft = {
  name: string
  member_no: string
  grade: string
  website: string
  notes: string
  startsOn: string
  expiresOn: string
  renewFrom: string
  termMonths: string
  fee: string
  leagueIds: number[]
}
export type RegistrationValues = Columns & { leagueIds: number[] }

/** A course, check or test. It can count towards several registrations. */
export type Requirement = {
  id: number
  name: string
  expires_on: string | null
  website: string | null
  notes: string | null
  registrationIds: number[]
  matchesAfter: number
}
export type RequirementDraft = {
  name: string
  expiresOn: string
  website: string
  notes: string
  registrationIds: number[]
}
export type RequirementValues = Omit<Requirement, 'id' | 'matchesAfter'>

export const emptyRegistration = (): RegistrationDraft => ({
  name: '', member_no: '', grade: '', website: '', notes: '',
  startsOn: '', expiresOn: '', renewFrom: '', termMonths: '12', fee: '', leagueIds: [],
})
export const emptyRequirement = (): RequirementDraft => ({
  name: '', expiresOn: '', website: '', notes: '', registrationIds: [],
})

export const toDraft = (r: Registration): RegistrationDraft => ({
  name: r.name,
  member_no: r.member_no ?? '',
  grade: r.grade ?? '',
  website: r.website ?? '',
  notes: r.notes ?? '',
  startsOn: r.starts_on ?? '',
  expiresOn: r.expires_on ?? '',
  renewFrom: r.renew_from ?? '',
  termMonths: String(r.term_months ?? ''),
  fee: r.fee_cents === null ? '' : (r.fee_cents / 100).toFixed(2),
  leagueIds: r.leagueIds,
})

const DAY = 24 * 60 * 60 * 1000
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)
const iso = (at: number) => new Date(at).toISOString().slice(0, 10)

export const today = () => toLocal(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone).date
export const addDays = (date: string, n: number) => iso(utc(date) + n * DAY)

/** The last day of a month stays the last day, whatever its number. */
export function addMonths(date: string, n: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const lastOf = (m: number) => new Date(Date.UTC(year, m, 0)).getUTCDate()
  const last = lastOf(month + n)
  return iso(Date.UTC(year, month - 1 + n, day === lastOf(month) ? last : Math.min(day, last)))
}

/** The same registration, one period later. */
export function nextTerm(now: RegistrationDraft): RegistrationDraft {
  const months = Number(now.termMonths)
  const later = (date: string) => (date && months ? addMonths(date, months) : '')
  return {
    ...now,
    startsOn: now.expiresOn ? addDays(now.expiresOn, 1) : '',
    expiresOn: later(now.expiresOn),
    renewFrom: later(now.renewFrom),
  }
}

export type Due = { days: number; words: string; /** Within 30 days, or too late. */ soon: boolean }

/** Null until there is something to do about it. */
export function dueIn(item: { expires_on: string | null; renew_from?: string | null }, now: string): Due | null {
  if (!item.expires_on) return null
  const days = Math.round((utc(item.expires_on) - utc(now)) / DAY)
  const open = !!item.renew_from && item.renew_from <= now
  if (days > 60) return open ? { days, words: 'can be renewed now', soon: false } : null
  const words =
    days < -1 ? `expired ${(-days).toLocaleString('en-US')} days ago`
    : days === -1 ? 'expired yesterday'
    : days === 0 ? 'expires today'
    : days === 1 ? 'expires tomorrow'
    : `expires in ${days} days`
  return { days, words, soon: days <= 30 }
}

type Others = { id: number; name: string; archived?: 0 | 1 }[]

/** Reads the fields both forms have, and collects what is wrong with them. */
function reader(draft: { name: string; website: string }, others: Others, id?: number) {
  const errors: Record<string, string> = {}
  const name = draft.name.trim()
  const clash = others.find((o) => o.id !== id && sameName(o.name, name))
  if (!name) errors.name = 'Required'
  else if (clash) errors.name = clash.archived ? 'Already in this list (archived)' : 'Already in this list'

  const typed = draft.website.trim()
  let website: string | null = null
  if (typed) {
    const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`)
    if (url && /^https?:$/.test(url.protocol) && url.hostname.includes('.')) website = url.href
    else errors.website = 'Enter an address such as https://example.org'
  }
  const date = (key: string, value: string) => {
    if (value && !isRealDate(value)) errors[key] = 'Enter a valid date'
    return value || null
  }
  return { errors, name, website, date }
}

export function validateRegistration(draft: RegistrationDraft, others: Others, id?: number): Checked<RegistrationValues> {
  const { errors, name, website, date } = reader(draft, others, id)
  const starts_on = date('startsOn', draft.startsOn)
  const expires_on = date('expiresOn', draft.expiresOn)
  const renew_from = date('renewFrom', draft.renewFrom)
  if (starts_on && expires_on && expires_on < starts_on) errors.expiresOn ??= 'Before the start date'

  const months = draft.termMonths.trim()
  const term_months = months ? Number(months) : null
  if (months && !(/^\d+$/.test(months) && Number(months) >= 1 && Number(months) <= 120))
    errors.termMonths = 'Enter months from 1 to 120'
  const fee = draft.fee.trim().replace(/^\$/, '').replaceAll(',', '')
  if (fee && !/^\d{1,7}(\.\d{1,2})?$/.test(fee)) errors.fee = 'Enter an amount, such as 45.00'

  return checked(
    {
      name,
      member_no: blankToNull(draft.member_no),
      grade: blankToNull(draft.grade),
      website,
      notes: blankToNull(draft.notes),
      starts_on,
      expires_on,
      renew_from,
      term_months,
      fee_cents: fee ? Math.round(Number(fee) * 100) : null,
      leagueIds: draft.leagueIds,
    },
    errors,
  )
}

export function validateRequirement(draft: RequirementDraft, others: Others, id?: number): Checked<RequirementValues> {
  const { errors, name, website, date } = reader(draft, others, id)
  const expires_on = date('expiresOn', draft.expiresOn)
  return checked(
    { name, expires_on, website, notes: blankToNull(draft.notes), registrationIds: draft.registrationIds },
    errors,
  )
}

/** A renewal that does not move the expiry later would only fill the history. */
export function checkRenewal(values: RegistrationValues, before: string | null): Record<string, string> {
  if (!values.expires_on) return { expiresOn: 'Required' }
  if (before && values.expires_on <= before) return { expiresOn: `Has to be after ${formatDateLong(before)}` }
  return {}
}

import { splitAddresses } from '@/domain/addresses'
import type { Field, TaxonomyDef } from './definitions'

export type Value = string | number | null
export type Row = { id: number; archived?: 0 | 1 } & Record<string, Value>
export type Validation =
  | { ok: true; values: Record<string, Value> }
  | { ok: false; errors: Record<string, string> }

export const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
}

const same = (a: unknown, b: unknown) =>
  String(a ?? '').trim().toLocaleLowerCase() === String(b ?? '').trim().toLocaleLowerCase()

function convert(field: Field, raw: unknown): { value: Value } | { error: string } {
  if (field.type === 'flag') return { value: raw === true || raw === 1 ? 1 : 0 }

  const text = String(raw ?? '').trim()
  if (text === '') return field.required ? { error: 'Required' } : { value: field.emptyAs ?? null }

  switch (field.type) {
    case 'integer': {
      const n = /^\d+$/.test(text) ? Number(text) : Number.NaN
      return n >= field.min && n <= field.max
        ? { value: n }
        : { error: `Enter a whole number from ${field.min} to ${field.max}` }
    }
    case 'date':
      return isRealDate(text) ? { value: text } : { error: 'Enter a valid date' }
    case 'choice':
      return field.options.some((o) => o.value === text) ? { value: text } : { error: 'Required' }
    case 'ref':
      return { value: Number(text) }
    case 'emails': {
      const { good, bad } = splitAddresses(text)
      return bad.length ? { error: `Not an email address: ${bad.join(', ')}` } : { value: good.join(', ') }
    }
    case 'text':
      return { value: text }
  }
}

/** Turns what was typed into a row ready to store, or a message for each field that needs fixing. */
export function validate(
  def: TaxonomyDef,
  raw: Record<string, unknown>,
  existing: Row[],
  editingId?: number,
): Validation {
  const values: Record<string, Value> = {}
  const errors: Record<string, string> = {}

  for (const field of def.fields) {
    const result = convert(field, raw[field.name])
    if ('error' in result) errors[field.name] = result.error
    else values[field.name] = result.value
  }

  for (const { name, unique, uniqueWith = [] } of def.fields) {
    if (!unique || errors[name]) continue
    const clash = existing.find(
      (row) => row.id !== editingId && [name, ...uniqueWith].every((f) => same(row[f], values[f])),
    )
    if (clash) errors[name] = clash.archived ? 'Already in this list (archived)' : 'Already in this list'
  }

  const { starts_on: start, ends_on: end } = values
  if (typeof start === 'string' && typeof end === 'string' && end < start)
    errors.ends_on = 'End date is before the start date'

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values }
}

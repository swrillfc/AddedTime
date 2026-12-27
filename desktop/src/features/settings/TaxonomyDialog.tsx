import { type SubmitEvent, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { Field, TaxonomyDef, TaxonomyKey } from '@/domain/taxonomies/definitions'
import { TAXONOMIES } from '@/domain/taxonomies/definitions'
import type { Row } from '@/domain/taxonomies/validate'
import { useTaxonomy } from './useTaxonomy'

type Draft = Record<string, string | boolean>

const startingDraft = (def: TaxonomyDef, row?: Row): Draft =>
  Object.fromEntries(
    def.fields.map((f) => {
      if (f.type === 'flag') return [f.name, row?.[f.name] === 1]
      return [f.name, row ? String(row[f.name] ?? '') : (f.initial ?? '')]
    }),
  )

/** Adds or edits one row of any list, from that list's field definitions. */
export function TaxonomyDialog({ def, row, onClose }: { def: TaxonomyDef; row?: Row; onClose: () => void }) {
  const { save } = useTaxonomy(def.key)
  const [draft, setDraft] = useState(() => startingDraft(def, row))
  const [dirty, setDirty] = useState(false)
  const errors = save.data && !save.data.ok ? save.data.errors : {}

  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync({ raw: draft, id: row?.id }).catch(() => null) // shown below
    if (result?.ok) onClose()
  }

  return (
    <Dialog title={`${row ? 'Edit' : 'Add'} ${def.singular}`} onClose={onClose} dirty={dirty}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {def.fields.map((field) => (
          <FieldInput
            key={field.name}
            field={field}
            value={draft[field.name]}
            error={errors[field.name]}
            onChange={(value) => {
              setDirty(true)
              setDraft((d) => ({ ...d, [field.name]: value }))
            }}
          />
        ))}
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function FieldInput({
  field,
  value,
  error,
  onChange,
}: {
  field: Field
  value: string | boolean
  error?: string
  onChange: (value: string | boolean) => void
}) {
  const id = useId()
  const shared = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  }

  if (field.type === 'flag')
    return (
      <div className="flex items-center justify-between">
        <label htmlFor={id}>{field.label}</label>
        <Switch {...shared} checked={value === true} onCheckedChange={onChange} />
      </div>
    )

  const text = { ...shared, value: String(value), onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id}>{field.label}</label>
      {field.type === 'choice' ? (
        <Select {...text}>
          {!field.required && <option value="">None</option>}
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      ) : field.type === 'ref' ? (
        <Select {...text}>
          <option value="">None</option>
          <RefOptions to={field.to} current={String(value)} />
        </Select>
      ) : (
        <Input
          {...text}
          type={field.type === 'date' ? 'date' : 'text'}
          inputMode={field.type === 'integer' ? 'numeric' : undefined}
          autoComplete="off"
        />
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-caution">
          {error}
        </p>
      )}
    </div>
  )
}

/** Active rows, plus the current one if it has since been archived. */
function RefOptions({ to, current }: { to: TaxonomyKey; current: string }) {
  const { data = [] } = useTaxonomy(to, true).rows
  return data
    .filter((row) => !row.archived || String(row.id) === current)
    .map((row) => (
      <option key={row.id} value={row.id}>
        {row[TAXONOMIES[to].titleField]}
        {row.archived ? ' (archived)' : ''}
      </option>
    ))
}

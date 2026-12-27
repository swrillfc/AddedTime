import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field, useFocusOnError } from '@/components/form/Field'
import { options } from '@/components/form/options'
import { RefOptions } from '@/components/form/RefOptions'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { saveTemplate } from '@/db/templates'
import {
  FIELD_KINDS,
  REQUIREMENTS,
  type ReportField,
  type ReportSection,
  type Requirement,
  STANDARD,
} from '@/domain/reports/definition'
import type { Template, TemplateDraft } from '@/domain/reports/template'

/** Answers are stored under this, so it never changes once made. */
const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

const moved = <T,>(list: T[], from: number, by: 1 | -1) => {
  const next = [...list]
  next.splice(from + by, 0, ...next.splice(from, 1))
  return next
}
const replaced = <T,>(list: T[], at: number, item: T) => list.map((x, i) => (i === at ? item : x))

const startingDraft = (template?: Template): TemplateDraft => ({
  name: template?.name ?? '',
  leagueId: String(template?.league_id ?? ''),
  ageGroupId: String(template?.age_group_id ?? ''),
  definition: template?.definition ?? STANDARD,
})

export function TemplateEditor({ template, onClose }: { template?: Template; onClose: () => void }) {
  const db = useDb()
  const [draft, setDraft] = useState(() => startingDraft(template))
  const save = useWrite((d: TemplateDraft) => saveTemplate(db, d, template?.id))
  const form = useFocusOnError(save.data)
  const errors = save.data && !save.data.ok ? save.data.errors : {}
  const { sections, requires } = draft.definition

  const setSections = (next: ReportSection[]) =>
    setDraft({ ...draft, definition: { ...draft.definition, sections: next } })
  const setRequires = (requirement: Requirement, on: boolean) =>
    setDraft({
      ...draft,
      definition: {
        ...draft.definition,
        requires: (Object.keys(REQUIREMENTS) as Requirement[]).filter((r) =>
          r === requirement ? on : requires.includes(r),
        ),
      },
    })
  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (result?.ok) onClose()
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6">
      <h2 className="text-lg font-semibold">{template ? 'Edit template' : 'Add template'}</h2>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Name" error={errors.name} required>
          {(a11y) => (
            <Input
              {...a11y}
              autoFocus
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              autoComplete="off"
            />
          )}
        </Field>
        <Field label="League" error={errors.leagueId}>
          {(a11y) => (
            <Select {...a11y} value={draft.leagueId} onChange={(e) => setDraft({ ...draft, leagueId: e.target.value })}>
              <option value="">Any league</option>
              <RefOptions to="leagues" current={draft.leagueId} />
            </Select>
          )}
        </Field>
        <Field label="Age group">
          {(a11y) => (
            <Select
              {...a11y}
              value={draft.ageGroupId}
              onChange={(e) => setDraft({ ...draft, ageGroupId: e.target.value })}
            >
              <option value="">Any age group</option>
              <RefOptions to="age_groups" current={draft.ageGroupId} />
            </Select>
          )}
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 font-semibold">Needed before a report can be final</legend>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
          {Object.entries(REQUIREMENTS).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={requires.includes(key as Requirement)}
                onChange={(e) => setRequires(key as Requirement, e.target.checked)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {sections.map((section, i) => (
        <SectionEditor
          key={section.id}
          section={section}
          index={i}
          count={sections.length}
          errors={errors}
          onChange={(next) => setSections(replaced(sections, i, next))}
          onMove={(by) => setSections(moved(sections, i, by))}
          onRemove={() => setSections(sections.filter((_, j) => j !== i))}
        />
      ))}
      <Button
        variant="outline"
        className="self-start"
        onClick={() => setSections([...sections, { id: newId(), title: '', fields: [] }])}
      >
        Add section
      </Button>

      <p className="text-sm text-muted-foreground">
        The score, officials, goals, cards and incidents are always in the report. Reports you have already started keep
        the template they have.
      </p>
      {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function SectionEditor({
  section,
  index,
  count,
  errors,
  onChange,
  onMove,
  onRemove,
}: {
  section: ReportSection
  index: number
  count: number
  errors: Record<string, string>
  onChange: (section: ReportSection) => void
  onMove: (by: 1 | -1) => void
  onRemove: () => void
}) {
  const { fields, title } = section
  const setFields = (next: ReportField[]) => onChange({ ...section, fields: next })
  const name = title || `section ${index + 1}`
  return (
    <fieldset className="min-w-0 border-t pt-4">
      <div className="flex items-end gap-2">
        <Field label="Section title" error={errors[`sections.${index}`]} className="flex-1">
          {(a11y) => (
            <Input {...a11y} value={title} onChange={(e) => onChange({ ...section, title: e.target.value })} />
          )}
        </Field>
        <Moves name={name} index={index} count={count} onMove={onMove} onRemove={onRemove} />
      </div>
      <ol className="mt-3 flex flex-col gap-3 pl-6">
        {fields.map((field, j) => {
          const n = j + 1
          const error = errors[`sections.${index}.${j}`]
          const optionsError = errors[`sections.${index}.${j}.options`]
          const set = (part: Partial<ReportField>) =>
            setFields(replaced(fields, j, { ...field, ...part } as ReportField))
          return (
            <li key={field.id}>
              <div className="flex items-center gap-2">
                <Input
                  aria-label={`Question ${n}`}
                  aria-invalid={error ? true : undefined}
                  value={field.label}
                  onChange={(e) => set({ label: e.target.value })}
                />
                <Select
                  aria-label={`Answer to question ${n}`}
                  className="w-36 shrink-0"
                  value={field.kind}
                  onChange={(e) => {
                    const kind = e.target.value as ReportField['kind']
                    set(kind === 'choice' ? { kind, options: [] } : { kind })
                  }}
                >
                  {options(FIELD_KINDS)}
                </Select>
                <label className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    aria-label={`Question ${n} is required`}
                    className="size-4 accent-primary"
                    checked={field.required}
                    onChange={(e) => set({ required: e.target.checked })}
                  />
                  Required
                </label>
                <Moves
                  name={`question ${n}`}
                  index={j}
                  count={fields.length}
                  onMove={(by) => setFields(moved(fields, j, by))}
                  onRemove={() => setFields(fields.filter((_, k) => k !== j))}
                />
              </div>
              {error && <p className="mt-1 text-sm text-caution">{error}</p>}
              {field.kind === 'choice' && (
                <div className="mt-2">
                  <Textarea
                    aria-label={`Choices for question ${n}, one per line`}
                    aria-invalid={optionsError ? true : undefined}
                    placeholder="One choice per line"
                    rows={3}
                    value={field.options.join('\n')}
                    onChange={(e) => set({ options: e.target.value.split('\n') })}
                  />
                  {optionsError && <p className="mt-1 text-sm text-caution">{optionsError}</p>}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      <Button
        variant="ghost"
        className="mt-2 ml-6"
        aria-label={`Add question to ${name}`}
        onClick={() => setFields([...fields, { id: newId(), label: '', kind: 'text', required: false }])}
      >
        Add question
      </Button>
    </fieldset>
  )
}

function Moves({
  name,
  index,
  count,
  onMove,
  onRemove,
}: {
  name: string
  index: number
  count: number
  onMove: (by: 1 | -1) => void
  onRemove: () => void
}) {
  return (
    <div className="flex shrink-0">
      <Button size="sm" variant="ghost" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => onMove(-1)}>
        Up
      </Button>
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Move ${name} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        Down
      </Button>
      <Button size="sm" variant="ghost" aria-label={`Remove ${name}`} onClick={onRemove}>
        Remove
      </Button>
    </div>
  )
}

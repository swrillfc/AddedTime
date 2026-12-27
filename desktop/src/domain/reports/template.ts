import { type Checked, checked, sameName } from '@/domain/checked'
import type { ReportDefinition } from './definition'

export type Template = {
  id: number
  name: string
  league_id: number | null
  league: string | null
  age_group_id: number | null
  ageGroup: string | null
  definition: ReportDefinition
  archived: 0 | 1
}
export type TemplateDraft = { name: string; leagueId: string; ageGroupId: string; definition: ReportDefinition }
export type TemplateValues = {
  name: string
  leagueId: number | null
  ageGroupId: number | null
  definition: ReportDefinition
}

/** The template that would compete for the same matches. */
export function sameTarget(
  templates: Template[],
  { leagueId, ageGroupId }: Pick<TemplateValues, 'leagueId' | 'ageGroupId'>,
  id?: number,
): string | null {
  const other = templates.find(
    (t) => t.id !== id && !t.archived && t.league_id === leagueId && t.age_group_id === ageGroupId,
  )
  return other ? `“${other.name}” is already for this league and age group` : null
}

export function validateTemplate(draft: TemplateDraft, others: Template[], id?: number): Checked<TemplateValues> {
  const errors: Record<string, string> = {}
  const values: TemplateValues = {
    name: draft.name.trim(),
    leagueId: draft.leagueId ? Number(draft.leagueId) : null,
    ageGroupId: draft.ageGroupId ? Number(draft.ageGroupId) : null,
    definition: {
      ...draft.definition,
      sections: draft.definition.sections.map((s) => ({
        ...s,
        title: s.title.trim(),
        fields: s.fields.map((f) => ({
          ...f,
          label: f.label.trim(),
          ...(f.kind === 'choice' && { options: f.options.map((o) => o.trim()).filter(Boolean) }),
        })),
      })),
    },
  }
  const self = others.find((t) => t.id === id)
  if (!values.name) errors.name = 'Required'
  else if (others.some((t) => t.id !== id && sameName(t.name, values.name))) errors.name = 'Already in this list'
  const clash = !self?.archived && sameTarget(others, values, id)
  if (clash) errors.leagueId = clash

  values.definition.sections.forEach((section, i) => {
    if (!section.title) errors[`sections.${i}`] = 'Required'
    section.fields.forEach((field, j) => {
      if (!field.label) errors[`sections.${i}.${j}`] = 'Required'
      if (field.kind === 'choice' && new Set(field.options).size < 2)
        errors[`sections.${i}.${j}.options`] = 'Enter at least two choices, one per line'
    })
  })
  return checked(values, errors)
}

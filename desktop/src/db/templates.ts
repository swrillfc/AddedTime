import type { Checked } from '@/domain/checked'
import { readDefinition } from '@/domain/reports/definition'
import {
  sameTarget,
  type Template,
  type TemplateDraft,
  type TemplateValues,
  validateTemplate,
} from '@/domain/reports/template'
import type { Db } from './types'

export async function listTemplates(db: Db): Promise<Template[]> {
  const rows = await db.select<Omit<Template, 'definition'> & { definition: string }>(
    `SELECT t.id, t.name, t.league_id, l.name AS league, t.age_group_id, g.name AS ageGroup, t.definition, t.archived
     FROM report_templates t
     LEFT JOIN leagues l ON l.id = t.league_id LEFT JOIN age_groups g ON g.id = t.age_group_id
     ORDER BY t.name COLLATE NOCASE`,
  )
  return rows.map((r) => ({ ...r, definition: readDefinition(r.definition) }))
}

export async function saveTemplate(db: Db, draft: TemplateDraft, id?: number): Promise<Checked<TemplateValues>> {
  const result = validateTemplate(draft, await listTemplates(db), id)
  if (!result.ok) return result
  const { name, leagueId, ageGroupId, definition } = result.values
  const params = [name, leagueId, ageGroupId, JSON.stringify(definition)]
  await db.batch([
    id === undefined
      ? { sql: 'INSERT INTO report_templates (name, league_id, age_group_id, definition) VALUES (?, ?, ?, ?)', params }
      : {
          sql: 'UPDATE report_templates SET name = ?, league_id = ?, age_group_id = ?, definition = ? WHERE id = ?',
          params: [...params, id],
        },
  ])
  return result
}

export async function setTemplateArchived(db: Db, id: number, archived: boolean): Promise<void> {
  const all = await listTemplates(db)
  const template = all.find((t) => t.id === id)
  const clash =
    !archived &&
    template &&
    sameTarget(all, { leagueId: template.league_id, ageGroupId: template.age_group_id }, id)
  if (clash) throw new Error(`${clash}.`)
  await db.batch([{ sql: 'UPDATE report_templates SET archived = ? WHERE id = ?', params: [archived, id] }])
}

/** Reports made from it keep their own copy. */
export async function deleteTemplate(db: Db, id: number): Promise<void> {
  await db.batch([{ sql: 'DELETE FROM report_templates WHERE id = ?', params: [id] }])
}

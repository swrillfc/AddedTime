import { STANDARD } from '@/domain/reports/definition'
import type { TemplateDraft } from '@/domain/reports/template'
import { deleteTemplate, listTemplates, saveTemplate, setTemplateArchived } from './templates'
import { createTestDb } from './testDb'

const draft = (over: Partial<TemplateDraft> = {}): TemplateDraft => ({
  name: 'Piedmont',
  leagueId: '1',
  ageGroupId: '',
  definition: STANDARD,
  ...over,
})
async function setup() {
  const db = createTestDb()
  await db.batch([{ sql: "INSERT INTO leagues (name) VALUES ('Piedmont Youth League'), ('Other')", params: [] }])
  return db
}
const refused = (errors: Record<string, string>) => ({ ok: false, errors })

test('a template is saved, listed with what it is for, edited and deleted', async () => {
  const db = await setup()
  expect((await saveTemplate(db, draft())).ok).toBe(true)
  expect(await listTemplates(db)).toEqual([
    { id: 1, name: 'Piedmont', league_id: 1, league: 'Piedmont Youth League', age_group_id: null, ageGroup: null, definition: STANDARD, archived: 0 },
  ])
  await saveTemplate(db, draft({ name: 'New name', ageGroupId: '5' }), 1)
  expect(await listTemplates(db)).toMatchObject([{ name: 'New name', ageGroup: 'U16' }])
  await deleteTemplate(db, 1)
  expect(await listTemplates(db)).toEqual([])
})

test('one template for each league and age group, not counting archived ones', async () => {
  const db = await setup()
  await saveTemplate(db, draft())
  const second = draft({ name: 'Second' })
  const clash = refused({ leagueId: '“Piedmont” is already for this league and age group' })
  expect(await saveTemplate(db, second)).toEqual(clash)
  expect((await saveTemplate(db, draft({ name: 'Second', leagueId: '' }))).ok).toBe(true)
  expect((await saveTemplate(db, draft(), 1)).ok).toBe(true)
  await setTemplateArchived(db, 1, true)
  expect((await saveTemplate(db, { ...second, name: 'Third' })).ok).toBe(true)
  await expect(setTemplateArchived(db, 1, false)).rejects.toThrow('“Third” is already for this league and age group')
})

test('what a template needs', async () => {
  const db = await setup()
  await saveTemplate(db, draft({ leagueId: '2' }))
  const field = { id: 'a', label: ' ', kind: 'text' as const, required: false }
  const sections = [
    { id: 's', title: '', fields: [field, { ...field, label: 'Pitch', kind: 'choice' as const, options: ['Good', ' '] }] },
  ]
  expect(await saveTemplate(db, draft({ name: 'piedmont', definition: { ...STANDARD, sections } }))).toEqual(
    refused({
      name: 'Already in this list',
      'sections.0': 'Required',
      'sections.0.0': 'Required',
      'sections.0.1.options': 'Enter at least two choices, one per line',
    }),
  )
})

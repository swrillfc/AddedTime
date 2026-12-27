import type { Param } from '@/db/types'

export const FLAGS = {
  red_card: 'Red card issued',
  any_card: 'Any card issued',
  overtime_or_pks: 'Extra time or penalties',
  abandoned: 'Stopped early',
} as const
export type Flag = keyof typeof FLAGS

/** Choices within one list are alternatives; the lists narrow each other down. */
export type MatchFilter = {
  from: string | null
  to: string | null
  ageGroupIds: number[]
  leagueIds: number[]
  assignerIds: number[]
  roleIds: number[]
  venueIds: number[]
  surfaces: string[]
  tagIds: number[]
  flags: Flag[]
  search: string
}

export const NO_FILTER: MatchFilter = {
  from: null,
  to: null,
  ageGroupIds: [],
  leagueIds: [],
  assignerIds: [],
  roleIds: [],
  venueIds: [],
  surfaces: [],
  tagIds: [],
  flags: [],
  search: '',
}

const hasCard = (card: string) => `EXISTS (SELECT 1 FROM match_events e WHERE e.match_id = m.id AND e.card ${card})`
const FLAG_SQL: Record<Flag, string> = {
  red_card: hasCard("= 'red'"),
  any_card: hasCard('IS NOT NULL'),
  overtime_or_pks: '(m.et_home IS NOT NULL OR m.pk_home IS NOT NULL)',
  abandoned: "m.status IN ('abandoned', 'suspended')",
}

/**
 * The one place that decides which matches count, for "FROM matches m".
 * Subqueries instead of joins, so a match with three cards is still one match.
 */
export function matchWhere(filter: MatchFilter): { sql: string; params: Param[] } {
  const conditions: string[] = []
  const params: Param[] = []
  const add = (sql: string, ...values: Param[]) => {
    conditions.push(sql)
    params.push(...values)
  }
  const oneOf = (values: (string | number)[], sql: (list: string) => string) => {
    if (values.length) add(sql(`(${values.map(() => '?').join(', ')})`), ...values)
  }

  if (filter.from) add('m.match_date >= ?', filter.from)
  if (filter.to) add('m.match_date <= ?', filter.to)
  oneOf(filter.ageGroupIds, (list) => `m.age_group_id IN ${list}`)
  oneOf(filter.leagueIds, (list) => `m.league_id IN ${list}`)
  oneOf(filter.assignerIds, (list) => `m.assigner_id IN ${list}`)
  oneOf(filter.roleIds, (list) => `m.my_role_id IN ${list}`)
  oneOf(filter.surfaces, (list) => `m.surface IN ${list}`)
  oneOf(filter.venueIds, (list) => `m.field_id IN (SELECT id FROM fields WHERE venue_id IN ${list})`)
  oneOf(filter.tagIds, (list) => `EXISTS (SELECT 1 FROM match_tags t WHERE t.match_id = m.id AND t.tag_id IN ${list})`)
  if (filter.flags.length) add(`(${filter.flags.map((f) => FLAG_SQL[f]).join(' OR ')})`)

  const search = filter.search.trim()
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`
    const columns = ['home_team', 'away_team', 'external_ref', 'notes']
    add(`(${columns.map((c) => `m.${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`, ...columns.map(() => like))
  }
  return { sql: conditions.length ? conditions.join(' AND ') : '1', params }
}

export const isFiltering = (filter: MatchFilter) =>
  Object.values(filter).some((v) => (Array.isArray(v) ? v.length > 0 : !!v))

import { blankToNull, type Checked, checked, sameName } from '@/domain/checked'
import { formatDateLong, toInstant } from '@/domain/time'
import type { MatchStatus } from './values'

export type ScoreKey = 'ht' | 'ft' | 'et' | 'pk'
/** `knownEmail` is the address the official had when the row was filled in: only a different one was typed here. */
export type CrewDraft = { officialId?: number; name: string; email: string; knownEmail?: string; roleId: string }
export type MatchDraft = {
  externalRef: string
  status: MatchStatus
  date: string
  time: string
  timeZone: string
  leagueId: string
  assignerId: string
  ageGroupId: string
  myRoleId: string
  fieldId: string
  surface: string
  home: string
  away: string
  halfMinutes: string
  score: Record<ScoreKey, { home: string; away: string }>
  weather: string
  temperatureF: string
  fieldConditions: string
  stoppageReason: string
  stoppedMinute: string
  notes: string
  tagIds: number[]
  crew: CrewDraft[]
}

/** Named as the columns of `matches`, plus crew and tags. */
export type MatchColumns = {
  external_ref: string | null
  status: MatchStatus
  match_date: string
  kickoff_at: number | null
  timezone: string
  league_id: number | null
  assigner_id: number | null
  age_group_id: number | null
  my_role_id: number
  field_id: number | null
  surface: string | null
  home_team: string
  away_team: string
  half_minutes: number | null
  ht_home: number | null
  ht_away: number | null
  ft_home: number | null
  ft_away: number | null
  et_home: number | null
  et_away: number | null
  pk_home: number | null
  pk_away: number | null
  weather: string | null
  temperature_f: number | null
  field_conditions: string | null
  stoppage_reason: string | null
  stopped_minute: number | null
  notes: string | null
}
export type MatchValues = MatchColumns & {
  crew: { officialId?: number; name: string; email: string; emailTyped: boolean; roleId: number }[]
  tagIds: number[]
}

export const emptyMatch = (date: string, timeZone: string): MatchDraft => ({
  externalRef: '',
  status: 'scheduled',
  date,
  time: '',
  timeZone,
  leagueId: '',
  assignerId: '',
  ageGroupId: '',
  myRoleId: '',
  fieldId: '',
  surface: '',
  home: '',
  away: '',
  halfMinutes: '',
  score: {
    ht: { home: '', away: '' },
    ft: { home: '', away: '' },
    et: { home: '', away: '' },
    pk: { home: '', away: '' },
  },
  weather: '',
  temperatureF: '',
  fieldConditions: '',
  stoppageReason: '',
  stoppedMinute: '',
  notes: '',
  tagIds: [],
  crew: [],
})

const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text))
const idOrNull = (text: string) => (text ? Number(text) : null)

type Pair = { home: number; away: number } | null

function checkScores(score: MatchDraft['score'], errors: Record<string, string>): Record<ScoreKey, Pair> {
  const read = (key: ScoreKey): Pair => {
    const { home, away } = { home: score[key].home.trim(), away: score[key].away.trim() }
    if (!home && !away) return null
    if (!home || !away) errors[`score.${key}`] = 'Enter both scores or neither'
    else if (!/^\d{1,3}$/.test(home) || !/^\d{1,3}$/.test(away)) errors[`score.${key}`] = 'Enter whole numbers'
    else return { home: Number(home), away: Number(away) }
    return null
  }
  const [ht, ft, et, pk] = [read('ht'), read('ft'), read('et'), read('pk')]
  const lower = (later: Pair, earlier: Pair) =>
    later && earlier && (later.home < earlier.home || later.away < earlier.away)

  if (lower(ft, ht)) errors['score.ft'] = 'Full time cannot be lower than half time'
  if (et && !ft) errors['score.et'] ??= 'Enter the full time score too'
  if (lower(et, ft)) errors['score.et'] = 'Extra time cannot be lower than full time'
  if (pk) {
    const before = et ?? ft
    if (pk.home === pk.away) errors['score.pk'] = 'Penalties cannot end level'
    else if (!before || before.home !== before.away) errors['score.pk'] = 'Penalties need a level score before them'
  }
  return { ht, ft, et, pk }
}

export function validateMatch(draft: MatchDraft): Checked<MatchValues> {
  const errors: Record<string, string> = {}
  if (!isDate(draft.date)) errors.date = draft.date ? 'Enter a valid date' : 'Required'
  if (draft.time && !/^\d{2}:\d{2}$/.test(draft.time)) errors.time = 'Enter a valid time'
  if (!draft.myRoleId) errors.myRoleId = 'Required'
  if (!draft.home.trim()) errors.home = 'Required'
  if (!draft.away.trim()) errors.away = 'Required'

  const integer = (key: 'halfMinutes' | 'stoppedMinute', min: number, max: number, what: string) => {
    const text = draft[key].trim()
    if (!text) return null
    const n = /^\d+$/.test(text) ? Number(text) : Number.NaN
    if (n >= min && n <= max) return n
    errors[key] = `Enter ${what} from ${min} to ${max}`
    return null
  }
  const halfMinutes = integer('halfMinutes', 5, 60, 'minutes')
  // The form hides these for any other status, so what they hold no longer applies.
  const stopped = draft.status === 'abandoned' || draft.status === 'suspended'
  const stoppedMinute = stopped ? integer('stoppedMinute', 0, 150, 'a minute') : null
  const temperature = draft.temperatureF.trim()
  if (temperature && !/^-?\d+(\.\d+)?$/.test(temperature)) errors.temperatureF = 'Enter a number'
  if (stopped && !draft.stoppageReason.trim()) errors.stoppageReason = 'Say why the match stopped'

  const { ht, ft, et, pk } = checkScores(draft.score, errors)

  const crew: MatchValues['crew'] = []
  draft.crew.forEach(({ officialId, name, email, knownEmail, roleId }, i) => {
    if (!name.trim() && !email.trim()) return // a row nobody filled in
    if (!name.trim()) errors[`crew.${i}`] = 'Enter a name'
    else if (draft.crew.slice(0, i).some((c) => sameName(c.name, name))) errors[`crew.${i}`] = 'Already in the crew'
    else if (!roleId) errors[`crew.${i}`] = 'Choose a role'
    crew.push({
      ...(officialId && { officialId }),
      name: name.trim(),
      email: email.trim(),
      emailTyped: email.trim() !== (knownEmail ?? ''),
      roleId: Number(roleId),
    })
  })

  return checked(
    {
      external_ref: blankToNull(draft.externalRef),
      status: draft.status,
      match_date: draft.date,
      kickoff_at:
        draft.time && !errors.date && !errors.time ? toInstant(draft.date, draft.time, draft.timeZone) : null,
      timezone: draft.timeZone,
      league_id: idOrNull(draft.leagueId),
      assigner_id: idOrNull(draft.assignerId),
      age_group_id: idOrNull(draft.ageGroupId),
      my_role_id: Number(draft.myRoleId),
      field_id: idOrNull(draft.fieldId),
      surface: draft.surface || null,
      home_team: draft.home.trim(),
      away_team: draft.away.trim(),
      half_minutes: halfMinutes,
      ht_home: ht?.home ?? null,
      ht_away: ht?.away ?? null,
      ft_home: ft?.home ?? null,
      ft_away: ft?.away ?? null,
      et_home: et?.home ?? null,
      et_away: et?.away ?? null,
      pk_home: pk?.home ?? null,
      pk_away: pk?.away ?? null,
      weather: blankToNull(draft.weather),
      temperature_f: temperature ? Number(temperature) : null,
      field_conditions: blankToNull(draft.fieldConditions),
      stoppage_reason: stopped ? blankToNull(draft.stoppageReason) : null,
      stopped_minute: stoppedMinute,
      notes: blankToNull(draft.notes),
      crew,
      tagIds: draft.tagIds,
    },
    errors,
  )
}

/** Something you need for the match that will have expired. `neededBy` names the registrations a requirement counts towards. */
export type Lapsed = { name: string; expiresOn: string; neededBy: string | null }

/** Other matches in the same slot, the goals recorded as events, and what will have expired. */
export type MatchContext = { sameSlot: number; homeGoals: number; awayGoals: number; lapsed: Lapsed[] }

export function matchWarnings(
  values: Pick<MatchColumns, 'ft_home' | 'ft_away' | 'et_home' | 'et_away'>,
  { sameSlot, homeGoals, awayGoals, lapsed }: MatchContext,
): string[] {
  const warnings: string[] = []
  if (sameSlot) warnings.push('Another match has the same date, time and field.')
  const home = values.et_home ?? values.ft_home
  const away = values.et_away ?? values.ft_away
  // Many leagues do not record scorers, so no goals at all is not a mismatch.
  if (home !== null && homeGoals + awayGoals > 0 && (home !== homeGoals || away !== awayGoals))
    warnings.push(`The goals you entered add up to ${homeGoals} : ${awayGoals}, but the score is ${home} : ${away}.`)
  for (const { name, expiresOn, neededBy } of lapsed)
    warnings.push(
      neededBy
        ? `Your ${name}, needed for ${neededBy}, expires on ${formatDateLong(expiresOn)}, before this match.`
        : `Your ${name} registration expires on ${formatDateLong(expiresOn)}, before this match.`,
    )
  return warnings
}

/** Rows for the others who usually work a match, waiting for names. */
export function usualCrew(roles: { id: number; family?: unknown; archived?: unknown }[], myRoleId: string): CrewDraft[] {
  return roles
    .filter((r) => !r.archived && (r.family === 'center' || r.family === 'assistant') && String(r.id) !== myRoleId)
    .map((r) => ({ name: '', email: '', roleId: String(r.id) }))
}

/** What stays the same for the next match of the day. */
export const nextMatch = (d: MatchDraft): MatchDraft => ({
  ...emptyMatch(d.date, d.timeZone),
  leagueId: d.leagueId,
  assignerId: d.assignerId,
  ageGroupId: d.ageGroupId,
  myRoleId: d.myRoleId,
  fieldId: d.fieldId,
  surface: d.surface,
  crew: d.crew.map((c) => ({ ...c, knownEmail: c.email })),
})

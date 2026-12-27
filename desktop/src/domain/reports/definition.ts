export const REQUIREMENTS = {
  kickoff: 'Kickoff time',
  venue: 'Field',
  half_time_score: 'Half time score',
  final_score: 'Full time score',
  full_crew: 'Three named officials',
  crew_emails: 'An email for each crew member',
  weather: 'Weather',
  player_names_on_cards: 'A name on every card',
  red_card_narratives: 'A narrative for every red card',
  yellow_card_narratives: 'A narrative for every yellow card',
  injury_narratives: 'A narrative for every injury',
} as const
export type Requirement = keyof typeof REQUIREMENTS

export const FIELD_KINDS = {
  text: 'Short text',
  long_text: 'Long text',
  number: 'Number',
  yes_no: 'Yes or no',
  choice: 'Choice',
} as const

export type ReportField = { id: string; label: string; required: boolean } & (
  | { kind: 'text' | 'long_text' | 'number' | 'yes_no' }
  | { kind: 'choice'; options: string[] }
)
export type ReportSection = { id: string; title: string; fields: ReportField[] }
export type ReportDefinition = { version: 1; requires: Requirement[]; sections: ReportSection[] }

/** Used when no template fits the match. */
export const STANDARD: ReportDefinition = {
  version: 1,
  requires: ['kickoff', 'venue', 'final_score', 'player_names_on_cards', 'red_card_narratives'],
  sections: [
    {
      id: 'comments',
      title: 'Comments',
      fields: [{ id: 'comments', label: 'Comments', kind: 'long_text', required: false }],
    },
  ],
}

/** Drops anything a different version of the app may have stored and this one does not know. */
export function readDefinition(json: string): ReportDefinition {
  const stored = JSON.parse(json) as Partial<ReportDefinition>
  return {
    version: 1,
    requires: (stored.requires ?? []).filter((r) => r in REQUIREMENTS),
    sections: (stored.sections ?? []).map((s) => ({ ...s, fields: s.fields.filter((f) => f.kind in FIELD_KINDS) })),
  }
}

type Target = { league_id: number | null; age_group_id: number | null }

/** League and age group, then league, then age group, then a template for any match. */
export function pickTemplate<T extends Target>(
  templates: T[],
  { leagueId, ageGroupId }: { leagueId: number | null; ageGroupId: number | null },
): T | null {
  const fits = (wanted: number | null, actual: number | null) => wanted === null || wanted === actual
  const rank = (t: T) => (t.league_id === null ? 0 : 2) + (t.age_group_id === null ? 0 : 1)
  return (
    templates
      .filter((t) => fits(t.league_id, leagueId) && fits(t.age_group_id, ageGroupId))
      .sort((a, b) => rank(b) - rank(a))[0] ?? null
  )
}

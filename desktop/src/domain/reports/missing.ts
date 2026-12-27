import type { MatchEvent } from '@/domain/matches/events'
import type { Requirement } from './definition'
import { type MatchFacts, ME, type ReportContent } from './facts'
import { valueText, whoText } from './words'

/** Something a final report still needs, and where to fix it. */
export type Missing = { where: 'you' | 'match' | 'events' | 'report'; text: string; eventId?: number }

const NOT_PLAYED = ['cancelled', 'postponed', 'forfeit']

function unmet(requirement: Requirement, facts: MatchFacts): Missing[] {
  const match = (isMissing: boolean, text: string): Missing[] => (isMissing ? [{ where: 'match', text }] : [])
  const played = !NOT_PLAYED.includes(facts.status)
  const events = (which: (e: MatchEvent) => boolean, needs: 'name' | 'narrative'): Missing[] =>
    facts.events
      .filter((e) => which(e) && !(needs === 'name' ? e.person_name : e.narrative))
      .map((e) => {
        const what = e.card ? `${e.card === 'red' ? 'Red' : 'Yellow'} card` : 'Injury'
        return { where: 'events', eventId: e.id, text: `${what} for ${whoText(e, facts)} needs a ${needs}` }
      })

  switch (requirement) {
    case 'kickoff':
      return match(facts.kickoffAt === null, 'Add the kickoff time')
    case 'venue':
      return match(!facts.field, 'Choose the field')
    case 'half_time_score':
      return match(played && !facts.score.ht, 'Add the half time score')
    case 'final_score':
      return match(played && !facts.score.ft, 'Add the full time score')
    case 'full_crew':
      return match(facts.officials.length < 3, 'Name all three officials')
    case 'crew_emails':
      return facts.officials
        .filter((o) => o.id !== ME && !o.email)
        .map((o) => ({ where: 'match', text: `Add an email for ${o.name}` }))
    case 'weather':
      return match(!facts.weather, 'Add the weather')
    case 'player_names_on_cards':
      return events((e) => e.type === 'card', 'name')
    case 'red_card_narratives':
      return events((e) => e.card === 'red', 'narrative')
    case 'yellow_card_narratives':
      return events((e) => e.card === 'yellow', 'narrative')
    case 'injury_narratives':
      return events((e) => e.type === 'injury', 'narrative')
  }
}

export function missingItems({ definition, facts, values }: ReportContent): Missing[] {
  const missing: Missing[] = []
  if (facts.officials.some((o) => o.id === ME && !o.name)) missing.push({ where: 'you', text: 'Add your name' })
  for (const requirement of definition.requires) missing.push(...unmet(requirement, facts))
  for (const field of definition.sections.flatMap((s) => s.fields)) {
    const value = valueText(field, values[field.id])
    if (!value && field.required) missing.push({ where: 'report', text: `Fill in “${field.label}”` })
    if (value && field.kind === 'number' && !/^-?\d+(\.\d+)?$/.test(value))
      missing.push({ where: 'report', text: `“${field.label}” must be a number` })
  }
  return missing
}

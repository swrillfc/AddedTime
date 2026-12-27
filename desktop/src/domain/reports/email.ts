import type { Version } from '@/db/reportVersions'
import { formatDateLong } from '@/domain/time'
import { ME } from './facts'
import { layoutReport } from './layout'
import { replacedLabel } from './pdf'

/**
 * A draft for the version's email. It names the match but never a player: many
 * are minors, and an address can be mistyped.
 */
export function reportEmail(version: Version): { subject: string; body: string } {
  const { facts } = version.content
  const match = `${facts.home} vs. ${facts.away}`
  const date = formatDateLong(facts.date)
  const game = facts.gameNumber ? ` (game ${facts.gameNumber})` : ''
  const { subtitle } = layoutReport(version.content)
  const notPlayed = facts.status === 'cancelled' || facts.status === 'postponed' || facts.status === 'forfeit'
  const replaces = replacedLabel(version)
  const me = facts.officials.find((o) => o.id === ME)

  const paragraphs = [
    'Hello,',
    `Attached is my match report for ${match}, ${notPlayed ? 'scheduled for' : 'played'} ${date}${subtitle && ` (${subtitle})`}.`,
    replaces && `This is version ${version.label} and replaces version ${replaces}. Reason: ${version.reason}`,
    `${me?.name}\n${me?.role.name}`,
  ]
  return {
    subject: `${replaces ? 'Corrected ' : ''}Match Report: ${match}, ${date}${game}`,
    body: `${paragraphs.filter(Boolean).join('\n\n')}\n`,
  }
}

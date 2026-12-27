import type { Checked } from '@/domain/checked'
import {
  compareMoments,
  type EventDraft,
  type EventValues,
  type MatchEvent,
  sortEvents,
  validateEvent,
} from '@/domain/matches/events'
import type { Db, Param, Statement } from './types'

export async function listEvents(db: Db, matchId: number): Promise<MatchEvent[]> {
  const events = await db.select<MatchEvent>(
    `SELECT e.id, e.type, e.period, e.minute, e.added_minute, e.side, e.person_name, e.person_number, e.person_kind,
            e.card, e.misconduct_code_id, e.first_caution_id, e.goal_kind, e.off_name, e.off_number, e.narrative,
            c.code, c.label AS codeLabel
     FROM match_events e LEFT JOIN misconduct_codes c ON c.id = e.misconduct_code_id
     WHERE e.match_id = ?`,
    [matchId],
  )
  return sortEvents(events)
}

const touch = (matchId: number): Statement => ({
  sql: 'UPDATE matches SET updated_at = ? WHERE id = ?',
  params: [Date.now(), matchId],
})

const insert = (matchId: number, values: Record<string, Param>): Statement => {
  const row: Record<string, Param> = { match_id: matchId, ...values, created_at: Date.now() }
  const names = Object.keys(row)
  return {
    sql: `INSERT INTO match_events (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    params: Object.values(row),
  }
}

export async function saveEvent(
  db: Db,
  matchId: number,
  draft: EventDraft,
  id?: number,
  /** The other yellow, to also record the send-off. */
  also?: { secondCautionOf: number; sendOffNarrative?: string },
): Promise<Checked<EventValues>> {
  const codes = await db.select<{ id: number; code: string; card: string }>('SELECT id, code, card FROM misconduct_codes')
  const result = validateEvent(draft, codes)
  if (!result.ok) return result
  const { values } = result
  const names = Object.keys(values) as (keyof EventValues)[]

  const batch: Statement[] =
    id === undefined
      ? [insert(matchId, values)]
      : [
          {
            sql: `UPDATE match_events SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`,
            params: [...names.map((n) => values[n]), id],
          },
        ]
  const other = also && (await listEvents(db, matchId)).find((e) => e.id === also.secondCautionOf)
  if (other) {
    // The player goes off at the later of the two, whichever was typed first.
    const otherIsLater = compareMoments(other, values) > 0
    const { period, minute, added_minute } = otherIsLater ? other : values
    batch.push(
      insert(matchId, {
        ...values,
        period,
        minute,
        added_minute,
        card: 'red',
        misconduct_code_id: codes.find((c) => c.code === '2CT' && c.card === 'red')?.id ?? null,
        first_caution_id: otherIsLater ? (id ?? { $ref: 0 }) : other.id,
        narrative: also.sendOffNarrative?.trim() || null,
      }),
    )
  }
  await db.batch([...batch, touch(matchId)])
  return result
}

export async function deleteEvent(db: Db, id: number): Promise<void> {
  const [event] = await db.select<{ match_id: number }>('SELECT match_id FROM match_events WHERE id = ?', [id])
  if (!event) return
  await db.batch([{ sql: 'DELETE FROM match_events WHERE id = ?', params: [id] }, touch(event.match_id)])
}

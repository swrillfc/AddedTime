import { type Change, diffReports } from '@/domain/reports/changes'
import { readDefinition } from '@/domain/reports/definition'
import type { ReportContent } from '@/domain/reports/facts'
import { missingItems } from '@/domain/reports/missing'
import { getReportById } from './reports'
import type { Db } from './types'

export type ActivityKind = 'email_drafted' | 'pdf_saved' | 'submitted'
export type Activity = { kind: ActivityKind; detail: string | null; at: number }
export type Version = {
  id: number
  label: string
  finalisedAt: number
  reason: string | null
  showChanges: boolean
  content: ReportContent
  /** Since the version before it. */
  changes: Change[]
  activity: Activity[]
}

type VersionRow = {
  id: number
  minor: number
  finalised_at: number
  reason: string | null
  show_changes: 0 | 1
  definition: string
  facts: string
  field_values: string
}

export const versionLabel = (minor: number) => `1.${minor}`

/** Newest first. */
export async function listVersions(db: Db, reportId: number): Promise<Version[]> {
  const rows = await db.select<VersionRow>('SELECT * FROM report_versions WHERE report_id = ? ORDER BY minor DESC', [
    reportId,
  ])
  const activity = await db.select<Activity & { version_id: number }>(
    `SELECT a.version_id, a.kind, a.detail, a.at FROM report_activity a
     JOIN report_versions v ON v.id = a.version_id WHERE v.report_id = ? ORDER BY a.id`,
    [reportId],
  )
  const contents = rows.map(
    (r): ReportContent => ({
      definition: readDefinition(r.definition),
      facts: JSON.parse(r.facts),
      values: JSON.parse(r.field_values),
    }),
  )
  return rows.map((r, i) => ({
    id: r.id,
    label: versionLabel(r.minor),
    finalisedAt: r.finalised_at,
    reason: r.reason,
    showChanges: !!r.show_changes,
    content: contents[i],
    changes: i + 1 < rows.length ? diffReports(contents[i + 1], contents[i]) : [],
    activity: activity.filter((a) => a.version_id === r.id).map(({ kind, detail, at }) => ({ kind, detail, at })),
  }))
}

/** The report as it is now, against the newest version. */
export async function pendingChanges(db: Db, reportId: number): Promise<Change[]> {
  const [newest] = await listVersions(db, reportId)
  return newest ? diffReports(newest.content, (await getReportById(db, reportId)).content) : []
}

/** Matches whose final report no longer says what was last issued. */
export async function withCorrections(db: Db): Promise<Set<number>> {
  // The times only narrow it down: an edit may have been undone, or not concern the report.
  const touched = await db.select<{ id: number; match_id: number }>(
    `SELECT p.id, p.match_id FROM match_reports p JOIN matches m ON m.id = p.match_id
     WHERE max(m.updated_at, p.updated_at) >= (SELECT max(finalised_at) FROM report_versions WHERE report_id = p.id)`,
  )
  const found = new Set<number>()
  for (const { id, match_id } of touched) if ((await pendingChanges(db, id)).length) found.add(match_id)
  return found
}

/** Issues the report as it is now: 1.0 the first time, then 1.1, 1.2 and so on. */
export async function finalise(
  db: Db,
  reportId: number,
  { reason, showChanges }: { reason: string; showChanges: boolean } = { reason: '', showChanges: true },
): Promise<Version> {
  const { content } = await getReportById(db, reportId)
  const [newest] = await listVersions(db, reportId)
  const missing = missingItems(content)
  if (missing.length) throw new Error(`Not ready yet. ${missing.map((m) => m.text).join('. ')}.`)
  if (newest) {
    if (!diffReports(newest.content, content).length) throw new Error(`Nothing has changed since version ${newest.label}`)
    if (!reason.trim()) throw new Error('Say why this version was issued')
  }
  const { definition, facts, values } = content
  await db.batch([
    {
      sql: `INSERT INTO report_versions (report_id, minor, finalised_at, reason, show_changes, definition, facts, field_values)
            VALUES (?, (SELECT coalesce(max(minor), -1) + 1 FROM report_versions WHERE report_id = ?), ?, ?, ?, ?, ?, ?)`,
      params: [
        reportId,
        reportId,
        Date.now(),
        newest ? reason.trim() : null,
        showChanges,
        JSON.stringify(definition),
        JSON.stringify(facts),
        JSON.stringify(values),
      ],
    },
    { sql: "UPDATE match_reports SET status = 'final', submitted_at = NULL WHERE id = ?", params: [reportId] },
  ])
  return (await listVersions(db, reportId))[0]
}

export async function logActivity(db: Db, versionId: number, kind: ActivityKind, detail?: string): Promise<void> {
  const at = Date.now()
  await db.batch([
    {
      sql: 'INSERT INTO report_activity (version_id, kind, detail, at) VALUES (?, ?, ?, ?)',
      params: [versionId, kind, detail ?? null, at],
    },
    ...(kind === 'submitted'
      ? [
          {
            sql: `UPDATE match_reports SET status = 'submitted', submitted_at = ?
                  WHERE id = (SELECT report_id FROM report_versions WHERE id = ?)`,
            params: [at, versionId],
          },
        ]
      : []),
  ])
}

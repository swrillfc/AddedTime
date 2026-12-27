import { useQuery } from '@tanstack/react-query'
import { useDb } from '@/app/DbGate'
import { betterTemplate, getReport } from '@/db/reports'
import { listVersions } from '@/db/reportVersions'
import { listTemplates } from '@/db/templates'
import type { Db } from '@/db/types'

async function readReport(db: Db, matchId: number) {
  const report = await getReport(db, matchId)
  if (!report) return null
  const versions = await listVersions(db, report.id)
  return { ...report, versions, otherTemplate: versions.length ? null : await betterTemplate(db, report) }
}
export type ReportData = NonNullable<Awaited<ReturnType<typeof readReport>>>

export const reportKey = (matchId: number) => ['match', matchId, 'report']

export function useReport(matchId: number) {
  const db = useDb()
  return useQuery({ queryKey: reportKey(matchId), queryFn: () => readReport(db, matchId) })
}

export function useTemplates() {
  const db = useDb()
  return useQuery({ queryKey: ['templates'], queryFn: () => listTemplates(db) })
}

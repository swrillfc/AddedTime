import { invoke } from '@tauri-apps/api/core'
import { logActivity, type Version } from '@/db/reportVersions'
import type { Db } from '@/db/types'
import { reportFileName } from '@/domain/reports/pdf'
import { makePdf } from './makePdf'

const file = async (version: Version) => ({
  fileName: reportFileName(version),
  bytes: Array.from(await makePdf(version)),
})

export async function openPdf(version: Version): Promise<void> {
  await invoke('open_report_pdf', await file(version))
}

/** False if the save dialog was closed. */
export async function savePdf(db: Db, version: Version): Promise<boolean> {
  const saved = await invoke<boolean>('save_report_pdf', await file(version))
  if (saved) await logActivity(db, version.id, 'pdf_saved')
  return saved
}

export type Email = { to: string[]; subject: string; body: string }

/** Opens a draft with the PDF attached. Whether it is ever sent is up to the referee, and unknown here. */
export async function draftEmail(db: Db, version: Version, email: Email): Promise<'opened' | 'noMailApp'> {
  const result = await invoke<'opened' | 'noMailApp'>('draft_report_email', { ...email, ...(await file(version)) })
  if (result === 'opened') await logActivity(db, version.id, 'email_drafted', email.to.join(', '))
  return result
}

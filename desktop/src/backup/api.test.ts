import { mockBackend } from '@/test/backend'
import { BackupFailure, inspectBackup, pickBackupFile, pickFolder } from './api'

test('a refusal keeps its kind and words', async () => {
  const refusal = { kind: 'wrongPassword', message: 'That password does not open this backup.', detail: null }
  mockBackend(undefined, { inspect_backup: () => Promise.reject(refusal) })
  const error = await inspectBackup('/b.atbackup', 'nope').catch((e) => e)
  expect(error).toBeInstanceOf(BackupFailure)
  expect(error).toMatchObject({ kind: 'wrongPassword', message: refusal.message })
})

test('any other rejection is still an Error with words', async () => {
  mockBackend(undefined, { inspect_backup: () => Promise.reject('command not found') })
  await expect(inspectBackup('/b.atbackup')).rejects.toThrow(new BackupFailure('io', 'command not found'))
})

test('picking asks for one backup file, or one folder', async () => {
  const { called } = mockBackend(undefined, { 'plugin:dialog|open': () => null })
  expect(await pickBackupFile()).toBeNull()
  expect(await pickFolder()).toBeNull()
  const [file, folder] = called('plugin:dialog|open').map((c) => c.args.options)
  expect(file).toMatchObject({ filters: [{ extensions: ['atbackup'] }] })
  expect(folder).toMatchObject({ directory: true })
})

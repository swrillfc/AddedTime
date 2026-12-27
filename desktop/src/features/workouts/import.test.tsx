import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { saveMatch } from '@/db/matches'
import { createTestDb } from '@/db/testDb'
import { emptyMatch } from '@/domain/matches/match'
import { mockBackend } from '@/test/backend'
import { renderApp } from '@/test/renderApp'
import { fit, gpx, run, START } from '@/test/workoutFiles'
import { zip } from '@/test/zip'

const user = userEvent.setup()
const FILE = new File([fit(run(5400, 10))], 'match.fit')
const backend = () => {
  let n = 0
  return mockBackend(undefined, {
    keep_workout: () => ({ relPath: `workouts/file-${++n}.fit`, sha256: `sha${n}` }),
    delete_files: () => null,
  })
}
async function setup() {
  const db = createTestDb()
  const add = (home: string, time: string) =>
    saveMatch(db, { ...emptyMatch('2026-09-12', 'America/New_York'), myRoleId: '1', home, away: 'Away', time })
  await add('First', '14:30')
  await add('Second', '16:30')
  const { called } = backend()
  renderApp('/integrations', db)
  await screen.findByText('No recordings yet.')
  return { db, called, choose: (...files: File[]) => user.upload(screen.getByLabelText('Watch files'), files) }
}

test('a watch file is read, matched to its match, and kept', async () => {
  const { choose, called } = await setup()
  await choose(FILE)
  expect(await screen.findByRole('checkbox', { name: /First vs. Away/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /Second vs. Away/ })).not.toBeChecked()
  expect(screen.getByText(/1 h 30 min, 5.9 miles, average heart rate 141/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Import 1 recording' }))
  expect(await screen.findByText('1 recording imported.')).toBeInTheDocument()
  const list = await screen.findByRole('region', { name: 'Recordings' })
  expect(within(list).getByRole('link', { name: 'First vs. Away' })).toHaveAttribute('href', '/matches/1')
  expect(called('keep_workout')).toHaveLength(1)
})

test('files that cannot be used say why, and the others still go in', async () => {
  const { choose } = await setup()
  await choose(new File(['nonsense'], 'broken.fit'), FILE, new File([gpx(run(5400, 10))], 'same.gpx'))
  expect(await screen.findByText(/could not be read/)).toBeInTheDocument()
  expect(await screen.findByText('This recording is already here.')).toBeInTheDocument()
  await user.click(await screen.findByRole('button', { name: 'Import 1 recording' }))
  await screen.findByText('1 recording imported.')
  expect(screen.getByText('broken.fit')).toBeInTheDocument()
})

test('of two activities in one file, only the new one goes in', async () => {
  const { choose } = await setup()
  await choose(FILE)
  await user.click(await screen.findByRole('button', { name: 'Import 1 recording' }))
  await screen.findByText('1 recording imported.')
  const later = gpx(run(3600, 10), { start: START + 86_400_000 }).match(/<trk>[\s\S]*<\/trk>/)![0]
  await choose(new File([gpx(run(5400, 10)).replace('</gpx>', `${later}</gpx>`)], 'both.gpx'))
  expect(await screen.findByRole('button', { name: 'Import 1 recording' })).toBeInTheDocument()
})

test('matches can be changed later, and a deleted recording takes its file along', async () => {
  const { choose, called } = await setup()
  await choose(FILE)
  await user.click(await screen.findByRole('button', { name: 'Import 1 recording' }))
  await user.click(await screen.findByRole('button', { name: /^Matches / }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('checkbox', { name: /First/ }))
  await user.click(within(dialog).getByRole('checkbox', { name: /Second/ }))
  await user.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('link', { name: 'Second vs. Away' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'First vs. Away' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Delete / }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText('No recordings yet.')).toBeInTheDocument()
  await waitFor(() => expect(called('delete_files')[0].args).toEqual({ relPaths: ['workouts/file-1.fit'] }))
})

test('a failed save leaves no file behind', async () => {
  const { db, choose, called } = await setup()
  await choose(FILE)
  const button = await screen.findByRole('button', { name: 'Import 1 recording' })
  vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('disk full'))
  await user.click(button)
  expect(await screen.findByText('disk full')).toBeInTheDocument()
  expect(called('delete_files')).toHaveLength(1)
})

test('of a whole Strava export, only the recordings of matches are offered', async () => {
  const { choose, called } = await setup()
  const text = (s: string) => new TextEncoder().encode(s)
  await choose(
    await zip('export.zip', {
      'activities/1.fit.gz': await zip.gzip(fit(run(5400, 10))),
      'activities/2.gpx': text(gpx(run(600, 10), { start: START - 40 * 86_400_000 })),
      'activities/3.gpx': text('broken'),
    }),
  )
  expect(
    await screen.findByText(
      '1 of 3 recordings was made during a match. The others were left out. 1 could not be read.',
    ),
  ).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /First vs. Away/ })).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Import 1 recording' }))
  expect(await screen.findByText('1 recording imported.')).toBeInTheDocument()
  expect(called('keep_workout')).toHaveLength(1)
})

test('a ZIP with one recording works like the file inside it', async () => {
  const { choose } = await setup()
  await choose(await zip('garmin.zip', { '1_ACTIVITY.fit': fit(run(600, 10), START - 40 * 86_400_000) }))
  expect(await screen.findByText('1_ACTIVITY.fit')).toBeInTheDocument()
  expect(screen.getByText(/No match around this time/)).toBeInTheDocument()
})

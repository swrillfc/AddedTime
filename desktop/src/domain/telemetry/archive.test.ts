import { zip } from '@/test/zip'
import { unpack } from './archive'

const text = (s: string) => new TextEncoder().encode(s)
const inside = async (file: File) =>
  Promise.all((await unpack(file)).map(async (e) => [e.name, new TextDecoder().decode(await e.read())]))

test('watch files in a ZIP come out as they went in, and the rest is left', async () => {
  const file = await zip('export.zip', {
    'activities.csv': text('no'),
    'activities/1.fit': text('one'),
    'activities/2.GPX.gz': await zip.gzip(text('two')),
    '__MACOSX/activities/._1.fit': text('no'),
  })
  expect(await inside(file)).toEqual([
    ['1.fit', 'one'],
    ['2.GPX', 'two'],
  ])
})

test('sizes beyond 4 GB are read from where a ZIP keeps those', async () => {
  expect(await inside(await zip('big.zip', { 'a.tcx': text('three') }, { zip64: true }))).toEqual([['a.tcx', 'three']])
})

test('a file on its own, or in gzip only, is one file', async () => {
  expect(await inside(new File([text('x')], 'a.fit'))).toEqual([['a.fit', 'x']])
  expect(await inside(new File([await zip.gzip(text('y'))], 'a.fit.gz'))).toEqual([['a.fit', 'y']])
})

test('what cannot be used says why', async () => {
  await expect(unpack(new File(['nonsense'], 'a.zip'))).rejects.toThrow('This ZIP could not be read')
  await expect(unpack(await zip('a.zip', { 'b.txt': text('x') }))).rejects.toThrow('no FIT, GPX or TCX file')
  const [broken] = await unpack(new File(['nonsense'], 'a.fit.gz'))
  await expect(broken.read()).rejects.toThrow('may be damaged')
})

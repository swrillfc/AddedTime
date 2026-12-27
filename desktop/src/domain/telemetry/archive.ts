import { MOST_BYTES } from './read'

export type Entry = { name: string; read: () => Promise<Uint8Array<ArrayBuffer>> }

const DAMAGED = 'This file could not be read. It may be damaged.'
const LARGE = 'This file is larger than 50 MB.'
const isGzip = (name: string) => /\.gz$/i.test(name)

async function view(data: Blob, from: number, to: number): Promise<DataView> {
  return new DataView(await data.slice(from, to).arrayBuffer())
}

/** Unpacked as it is read, so a small file that unpacks to a huge one is stopped on the way. */
async function unpacked(data: Blob, formats: CompressionFormat[]): Promise<Uint8Array<ArrayBuffer>> {
  if (data.size > MOST_BYTES) throw new Error(LARGE)
  let stream = new Response(await data.arrayBuffer()).body as ReadableStream<Uint8Array<ArrayBuffer>>
  for (const format of formats) stream = stream.pipeThrough(new DecompressionStream(format))
  const reader = stream.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new Error(DAMAGED)
    })
    if (done) break
    parts.push(value)
    size += value.length
    if (size > MOST_BYTES) {
      reader.cancel().catch(() => {})
      throw new Error(LARGE)
    }
  }
  const whole = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}

const END = 0x06054b50
const END_64 = 0x06064b50
const LOCATOR_64 = 0x07064b50
const CENTRAL = 0x02014b50
const FULL = 0xffffffff
const big = (v: DataView, at: number) => Number(v.getBigUint64(at, true))

/** Where the list of files is. It is at the end, followed at most by a comment. */
async function listOf(zip: File): Promise<DataView> {
  const start = Math.max(0, zip.size - 65_557)
  const tail = await view(zip, start, zip.size)
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== END) end--
  if (end < 0) throw new Error()
  let [size, offset] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)]
  if (end >= 20 && tail.getUint32(end - 20, true) === LOCATOR_64) {
    const at = big(tail, end - 12)
    const end64 = await view(zip, at, at + 56)
    if (end64.getUint32(0, true) !== END_64) throw new Error()
    ;[size, offset] = [big(end64, 40), big(end64, 48)]
  }
  return view(zip, offset, offset + size)
}

/** Reads the list only, so an export of many gigabytes with photos is no trouble. */
async function filesIn(zip: File): Promise<Entry[]> {
  const list = await listOf(zip)
  const entries: Entry[] = []
  for (let at = 0; at + 46 <= list.byteLength;) {
    if (list.getUint32(at, true) !== CENTRAL) throw new Error()
    const method = list.getUint16(at + 10, true)
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((i) => list.getUint16(at + i, true))
    const path = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength))
    // Sizes past 4 GB are in an extra field, in this order, and only those that need it.
    const sizes = [24, 20, 42].map((i) => list.getUint32(at + i, true))
    const extraEnd = at + 46 + nameLength + extraLength
    for (let x = at + 46 + nameLength; x + 4 <= extraEnd; x += 4 + list.getUint16(x + 2, true)) {
      if (list.getUint16(x, true) !== 1) continue
      let next = x + 4
      sizes.forEach((size, i) => {
        if (size !== FULL) return
        sizes[i] = big(list, next)
        next += 8
      })
    }
    const [, packed, offset] = sizes
    at = extraEnd + commentLength
    if (!/\.(fit|gpx|tcx)(\.gz)?$/i.test(path) || path.startsWith('__MACOSX/')) continue
    const file = path.split('/').at(-1)!
    entries.push({
      name: file.replace(/\.gz$/i, ''),
      read: async () => {
        if (method !== 0 && method !== 8) throw new Error(DAMAGED)
        const head = await view(zip, offset, offset + 30)
        const start = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
        return unpacked(zip.slice(start, start + packed), [
          ...(method === 8 ? (['deflate-raw'] as const) : []),
          ...(isGzip(path) ? (['gzip'] as const) : []),
        ])
      },
    })
  }
  return entries
}

/** The watch files in a ZIP, or the file itself. */
export async function unpack(file: File): Promise<Entry[]> {
  if (!/\.zip$/i.test(file.name))
    return [{ name: file.name.replace(/\.gz$/i, ''), read: () => unpacked(file, isGzip(file.name) ? ['gzip'] : []) }]
  const entries = await filesIn(file).catch(() => {
    throw new Error('This ZIP could not be read. It may be damaged.')
  })
  if (!entries.length) throw new Error('There is no FIT, GPX or TCX file in this ZIP.')
  return entries
}

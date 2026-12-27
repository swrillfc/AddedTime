const squeeze = async (data: Uint8Array<ArrayBuffer>, format: 'gzip' | 'deflate-raw') =>
  new Uint8Array(await new Response(new Response(data).body!.pipeThrough(new CompressionStream(format))).arrayBuffer())

/** A little-endian record of [bytes, value] pairs. */
function record(...fields: [2 | 4 | 8, number][]): Uint8Array<ArrayBuffer> {
  const out = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, value] of fields) {
    if (size === 2) out.setUint16(at, value, true)
    else if (size === 4) out.setUint32(at, value, true)
    else out.setBigUint64(at, BigInt(value), true)
    at += size
  }
  return new Uint8Array(out.buffer)
}

/** Checksums are left at zero: the app relies on the ones inside the watch files. */
export async function zip(
  name: string,
  files: Record<string, Uint8Array<ArrayBuffer>>,
  { zip64 = false } = {},
): Promise<File> {
  const parts: Uint8Array<ArrayBuffer>[] = []
  const central: Uint8Array<ArrayBuffer>[] = []
  const length = (all: Uint8Array[]) => all.reduce((n, p) => n + p.length, 0)
  const [big, many] = [0xffffffff, 0xffff]
  for (const [path, data] of Object.entries(files)) {
    const [title, packed, at] = [new TextEncoder().encode(path), await squeeze(data, 'deflate-raw'), length(parts)]
    const extra = zip64 ? record([2, 1], [2, 24], [8, data.length], [8, packed.length], [8, at]) : new Uint8Array()
    const sizes: [4, number][] = zip64
      ? [
          [4, big],
          [4, big],
        ]
      : [
          [4, packed.length],
          [4, data.length],
        ]
    parts.push(
      record(
        [4, 0x04034b50],
        [2, 20],
        [2, 0],
        [2, 8],
        [4, 0],
        [4, 0],
        [4, packed.length],
        [4, data.length],
        [2, title.length],
        [2, 0],
      ),
      title,
      packed,
    )
    central.push(
      record(
        [4, 0x02014b50],
        [2, 20],
        [2, 20],
        [2, 0],
        [2, 8],
        [4, 0],
        [4, 0],
        ...sizes,
        [2, title.length],
        [2, extra.length],
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, zip64 ? big : at],
      ),
      title,
      extra,
    )
  }
  const [start, size, count] = [length(parts), length(central), Object.keys(files).length]
  const end = zip64
    ? [
        record(
          [4, 0x06064b50],
          [8, 44],
          [2, 45],
          [2, 45],
          [4, 0],
          [4, 0],
          [8, count],
          [8, count],
          [8, size],
          [8, start],
        ),
        record([4, 0x07064b50], [4, 0], [8, start + size], [4, 1]),
        record([4, 0x06054b50], [2, 0], [2, 0], [2, many], [2, many], [4, big], [4, big], [2, 0]),
      ]
    : [record([4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, start], [2, 0])]
  return new File([...parts, ...central, ...end], name)
}
zip.gzip = (data: Uint8Array<ArrayBuffer>) => squeeze(data, 'gzip')

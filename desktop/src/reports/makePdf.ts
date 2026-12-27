import type { Version } from '@/db/reportVersions'
import { reportPdf } from '@/domain/reports/pdf'

const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1)

/** pdfmake and the fonts, loaded once and only when a PDF is first wanted. */
let ready: Promise<typeof import('pdfmake/build/pdfmake')> | undefined

async function load() {
  const [{ default: pdfmake }, { default: regular }, { default: bold }] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('@/assets/fonts/LiberationSans-Regular.ttf?inline'),
    import('@/assets/fonts/LiberationSans-Bold.ttf?inline'),
  ])
  pdfmake.addVirtualFileSystem({ 'Regular.ttf': base64(regular), 'Bold.ttf': base64(bold) })
  pdfmake.addFonts({
    Sans: { normal: 'Regular.ttf', bold: 'Bold.ttf', italics: 'Regular.ttf', bolditalics: 'Bold.ttf' },
  })
  // A report never fetches anything.
  pdfmake.setUrlAccessPolicy(() => false)
  return pdfmake
}

export async function makePdf(version: Version): Promise<Uint8Array> {
  ready ??= load()
  const pdfmake = await ready
  return pdfmake.createPdf(reportPdf(version)).getBuffer()
}

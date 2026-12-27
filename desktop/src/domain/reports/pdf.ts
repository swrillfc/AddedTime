import type { Content, ContentTable, CustomTableLayout, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'
import type { Version } from '@/db/reportVersions'
import { formatDateLong, toLocal } from '@/domain/time'
import { ME } from './facts'
import { type Block, layoutReport } from './layout'

const GRAY = '#55585f'

const lines: CustomTableLayout = {
  hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : i === 1 ? 1 : 0.5),
  vLineWidth: () => 0,
  hLineColor: (i) => (i === 1 ? '#000' : '#c9ccd1'),
  paddingLeft: (i) => (i ? 6 : 0),
  paddingRight: () => 6,
  paddingTop: () => 3,
  paddingBottom: () => 2,
}
const noLines: CustomTableLayout = {
  hLineWidth: () => 0,
  vLineWidth: () => 0,
  paddingLeft: () => 0,
  paddingRight: () => 6,
  paddingTop: () => 2,
  paddingBottom: () => 2,
}
const scoreLines: CustomTableLayout = {
  hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 1 : 0),
  vLineWidth: () => 0,
  paddingTop: (i) => (i ? 0 : 9),
  paddingBottom: (i, node) => (i === node.table.body.length - 1 ? 9 : 0),
}

const WIDTHS: Partial<Record<Block['id'], ContentTable['table']['widths']>> = {
  officials: [130, '*', 150],
  goals: [50, 110, '*', 100],
  cards: [44, 88, '*', 38, 190],
}

const heading = (text: string): Content => ({
  text,
  bold: true,
  fontSize: 12,
  margin: [0, 12, 0, 3],
  headlineLevel: 1,
})
const table = (widths: ContentTable['table']['widths'], head: string[], rows: string[][]): Content => ({
  table: {
    headerRows: 1,
    dontBreakRows: true,
    keepWithHeaderRows: 1,
    widths,
    body: [
      head.map((text): TableCell => ({ text, color: GRAY, fontSize: 9 })),
      ...rows.map((row) => row.map((text): TableCell => (text === 'Red' ? { text, bold: true } : text))),
    ],
  },
  layout: lines,
})
const facts = (rows: [string, string][]): Content =>
  rows.length
    ? {
        table: { widths: [68, '*'], body: rows.map(([label, value]) => [{ text: label, color: GRAY }, value]) },
        layout: noLines,
      }
    : ''
const paragraph = (text: string): Content => ({ text, margin: [0, 2, 0, 2] })

const block = ({ id, heading: title, table: data, paragraphs }: Block): Content[] => [
  heading(title),
  ...(data ? [data.rows.length ? table(WIDTHS[id], data.head, data.rows) : paragraph('None')] : []),
  ...paragraphs.map(paragraph),
]

/** 1.0 for 1.1, and nothing for 1.0. */
export function replacedLabel({ label }: Pick<Version, 'label'>): string | null {
  const minor = Number(label.split('.')[1])
  return minor ? `1.${minor - 1}` : null
}

const issuedBy = ({ content }: Version) => content.facts.officials.find((o) => o.id === ME)

/** The document for pdfmake. It contains nothing that is not in the version, so it can be made again at any time. */
export function reportPdf(version: Version): TDocumentDefinitions {
  const { label, reason, changes, showChanges, finalisedAt, content } = version
  const report = layoutReport(content)
  const replaces = replacedLabel(version)
  const me = issuedBy(version)
  const issued = formatDateLong(toLocal(finalisedAt, content.facts.timeZone).date)
  // One short note sits under the score, as in most reports; more get a line of their own.
  const short = report.scoreNote.length <= 20
  const note = { text: report.scoreNote, fontSize: 8.5, color: GRAY, alignment: 'center' } as const

  return {
    pageSize: 'LETTER',
    pageMargins: [54, 44, 54, 50],
    defaultStyle: { font: 'Sans', fontSize: 10, lineHeight: 1.15 },
    info: {
      title: `Match Report: ${report.home} vs. ${report.away}, ${formatDateLong(content.facts.date)}`,
      author: me?.name,
    },
    footer: (page, pages) => ({
      margin: [54, 14, 54, 0],
      fontSize: 8.5,
      color: GRAY,
      columns: [
        { text: `Prepared by ${me?.name} (${me?.role.name}), ${issued}. Version ${label}` },
        { text: `Page ${page} of ${pages}`, alignment: 'right', width: 80 },
      ],
    }),
    // A heading never stays behind at the foot of a page.
    pageBreakBefore: (node, query) => node.headlineLevel === 1 && query.getFollowingNodesOnPage().length === 0,
    content: [
      {
        columns: [
          { text: report.title, bold: true, fontSize: 20 },
          {
            text: `Final, version ${label}${replaces ? `\nReplaces version ${replaces}` : ''}`,
            alignment: 'right',
            margin: [0, 6, 0, 0],
          },
        ],
      },
      { text: report.subtitle, color: GRAY, margin: [0, 1, 0, 12] },
      {
        table: {
          widths: ['*', 60, '*'],
          body: [
            [
              { text: report.home, bold: true, fontSize: 15, alignment: 'right' },
              { text: report.score, bold: true, fontSize: 18, alignment: 'center', margin: [0, -2, 0, 0] },
              { text: report.away, bold: true, fontSize: 15 },
            ],
            [
              { text: 'Home', color: GRAY, alignment: 'right' },
              short ? { ...note, noWrap: true } : '',
              { text: 'Away', color: GRAY },
            ],
            ...(short ? [] : [[{ ...note, colSpan: 3 }, '', '']]),
          ],
        },
        layout: scoreLines,
      },
      { columnGap: 20, margin: [0, 10, 0, 0], columns: report.facts.map(facts) },
      ...report.blocks.flatMap(block),
      ...(showChanges && changes.length
        ? [
            heading(`Changes in version ${label}`),
            table(
              [120, '*', '*'],
              ['Item', `Version ${replaces}`, `Version ${label}`],
              changes.map((c) => [c.item, c.before ?? 'None', c.after ?? 'None']),
            ),
            { text: `Reason: ${reason}`, margin: [0, 6, 0, 0] } satisfies Content,
          ]
        : []),
    ],
  }
}

/** "Match Report 2026-09-12 Lakeside United vs Ridgeview FC v1.1.pdf" */
export function reportFileName({ label, content: { facts: match } }: Version): string {
  const safe = (team: string) =>
    team
      .replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-')
      .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
      .slice(0, 40)
      .trim()
  return `Match Report ${match.date} ${safe(match.home)} vs ${safe(match.away)} v${label}.pdf`
}

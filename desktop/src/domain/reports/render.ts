import type { ReportContent } from './facts'
import { layoutReport } from './layout'

/** The report as plain text, for pasting into a league's web form. */
export function renderText(content: ReportContent): string {
  const { title, subtitle, home, away, score, scoreNote, facts, blocks } = layoutReport(content)
  const parts = [
    [title, subtitle],
    [`${home} ${score} ${away}`, scoreNote],
    facts.flat().map(([label, value]) => `${label}: ${value}`),
    ...blocks.map(({ heading, table, paragraphs }) => [
      heading,
      ...(table?.rows.map((row) => row.filter(Boolean).join(', ')) ?? []),
      ...(table && !table.rows.length ? ['None'] : []),
      ...paragraphs,
    ]),
  ]
  return `${parts.map((lines) => lines.filter(Boolean).join('\n')).join('\n\n')}\n`
}

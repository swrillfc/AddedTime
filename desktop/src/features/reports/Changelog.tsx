import { Button } from '@/components/ui/button'
import type { Activity, Version } from '@/db/reportVersions'
import type { Change } from '@/domain/reports/changes'
import { formatMoment } from '@/lib/format'

export function ChangeTable({ changes }: { changes: Change[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          {['Item', 'Was', 'Now'].map((h) => (
            <th key={h} className="py-1 pr-4 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {changes.map((c, i) => (
          <tr key={i} className="border-t align-top">
            <td className="w-1/3 py-1.5 pr-4">{c.item}</td>
            <td className="w-1/3 py-1.5 pr-4 break-words text-muted-foreground">{c.before ?? 'Not listed'}</td>
            <td className="w-1/3 py-1.5 break-words">{c.after ?? 'Removed'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const describe = ({ kind, detail }: Activity) =>
  ({
    email_drafted: detail ? `Email draft opened for ${detail}` : 'Email draft opened',
    pdf_saved: 'PDF saved',
    submitted: 'Marked as submitted',
  })[kind]

export function Changelog({ versions, onOpen }: { versions: Version[]; onOpen: (version: Version) => void }) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 text-lg font-semibold">Changelog</h2>
      <ol aria-label="Changelog" className="flex flex-col">
        {versions.map((v) => (
          <li key={v.id} className="grid grid-cols-[3rem_1fr_auto] gap-x-4 border-t py-3">
            <span className="font-semibold tabular-nums">{v.label}</span>
            <div className="min-w-0">
              <p>
                {v.reason ?? 'First final report'}
                <span className="ml-3 text-muted-foreground">{formatMoment(v.finalizedAt)}</span>
              </p>
              {v.changes.length > 0 && (
                <div className="mt-2">
                  <ChangeTable changes={v.changes} />
                </div>
              )}
              {v.activity.map((a, i) => (
                <p key={i} className="mt-1 text-sm text-muted-foreground">
                  {describe(a)}, {formatMoment(a.at)}
                </p>
              ))}
            </div>
            <Button size="sm" variant="ghost" onClick={() => onOpen(v)}>
              Open PDF
            </Button>
          </li>
        ))}
      </ol>
    </section>
  )
}

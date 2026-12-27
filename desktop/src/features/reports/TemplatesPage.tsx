import { useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { deleteTemplate, setTemplateArchived } from '@/db/templates'
import type { Template } from '@/domain/reports/template'
import { cn } from '@/lib/utils'
import { TemplateEditor } from './TemplateEditor'
import { useTemplates } from './useReport'

type Open = { kind: 'add' } | { kind: 'edit' | 'delete'; template: Template } | null

export function TemplatesPage() {
  const db = useDb()
  const templates = useTemplates()
  const [open, setOpen] = useState<Open>(null)
  const archive = useWrite(({ id, archived }: Template) => setTemplateArchived(db, id, !archived))
  const remove = useWrite((id: number) => deleteTemplate(db, id))
  const close = () => setOpen(null)

  if (open?.kind === 'add') return <TemplateEditor onClose={close} />
  if (open?.kind === 'edit') return <TemplateEditor template={open.template} onClose={close} />
  return (
    <section>
      <header className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Report Templates</h2>
        <Button onClick={() => setOpen({ kind: 'add' })}>Add template</Button>
      </header>
      <p className="mb-4 max-w-prose text-muted-foreground">
        A template adds a league’s own questions to the report and says what must be filled in. Matches without one use
        the standard report, which only asks for comments.
      </p>
      {templates.error && <ErrorNote what="Your templates could not be read." error={templates.error} />}
      {archive.error && <ErrorNote what="This could not be changed." error={archive.error} />}
      {!!templates.data?.length && (
        <table className="w-full text-left">
          <thead className="text-sm text-muted-foreground">
            <tr className="border-b">
              {['Name', 'Used for'].map((h) => (
                <th key={h} className="py-2 pr-6 font-medium">
                  {h}
                </th>
              ))}
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {templates.data.map((t) => (
              <tr key={t.id} className={cn('border-b', t.archived && 'text-muted-foreground')}>
                <td className="py-2 pr-6">{t.name}</td>
                <td className="py-2 pr-6">
                  {t.archived ? 'Archived' : [t.league, t.ageGroup].filter(Boolean).join(', ') || 'Any match'}
                </td>
                <td className="py-1.5 text-right whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${t.name}`}
                    onClick={() => setOpen({ kind: 'edit', template: t })}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t.archived ? 'Restore' : 'Archive'} ${t.name}`}
                    onClick={() => archive.mutate(t)}
                  >
                    {t.archived ? 'Restore' : 'Archive'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => setOpen({ kind: 'delete', template: t })}
                  >
                    Delete
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open?.kind === 'delete' && (
        <Dialog title={`Delete ${open.template.name}?`} onClose={close}>
          <p className="text-muted-foreground">
            Reports already made from it keep their questions and answers. This cannot be undone.
          </p>
          {remove.error && <ErrorNote what="This could not be deleted." error={remove.error} />}
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate(open.template.id, { onSuccess: close })}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  )
}

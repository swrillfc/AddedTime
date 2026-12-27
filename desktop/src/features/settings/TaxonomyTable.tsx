import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Switch } from '@/components/ui/switch'
import { type Field, TAXONOMIES, type TaxonomyDef, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import type { Row, Value } from '@/domain/taxonomies/validate'
import { cn } from '@/lib/utils'
import { DeleteDialog } from './DeleteDialog'
import { TaxonomyDialog } from './TaxonomyDialog'
import { useTaxonomy } from './useTaxonomy'

type Open = { kind: 'add' } | { kind: 'edit' | 'delete'; row: Row } | null

export function TaxonomyTable({ def }: { def: TaxonomyDef }) {
  const [showArchived, setShowArchived] = useState(false)
  const [open, setOpen] = useState<Open>(null)
  const { rows, setArchived } = useTaxonomy(def.key, showArchived)
  const all = useTaxonomy(def.key, true).rows
  const close = () => setOpen(null)

  return (
    <section>
      <header className="mb-4 flex items-center gap-6">
        <h2 className="mr-auto text-lg font-semibold">{def.label}</h2>
        {def.canArchive && (
          <label className="flex items-center gap-2 text-muted-foreground">
            <Switch checked={showArchived} onCheckedChange={setShowArchived} />
            Show archived
          </label>
        )}
        <Button onClick={() => setOpen({ kind: 'add' })}>Add {def.singular}</Button>
      </header>

      {rows.error && <ErrorNote what="This list could not be read." error={rows.error} />}
      {setArchived.error && <ErrorNote what="This could not be changed." error={setArchived.error} />}
      {rows.data?.length === 0 && (
        <p className="text-muted-foreground">
          {all.data?.length ? 'Everything in this list is archived.' : `Nothing here yet. Add your first ${def.singular}.`}
        </p>
      )}
      {!!rows.data?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-sm text-muted-foreground">
              <tr className="border-b">
                {def.fields.map((f) => (
                  <th key={f.name} className="py-2 pr-6 font-medium whitespace-nowrap">
                    {f.label}
                  </th>
                ))}
                <th className="sticky right-0 bg-background py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((row) => {
                const title = row[def.titleField]
                return (
                  <tr key={row.id} className={cn('border-b', row.archived && 'text-muted-foreground')}>
                    {def.fields.map((f) => (
                      <td key={f.name} className="max-w-72 py-2 pr-6 break-words tabular-nums">
                        <CellValue field={f} value={row[f.name]} />
                      </td>
                    ))}
                    <td className="sticky right-0 bg-background py-1.5 pl-3 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${title}`}
                        onClick={() => setOpen({ kind: 'edit', row })}
                      >
                        Edit
                      </Button>
                      {def.canArchive && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${row.archived ? 'Restore' : 'Archive'} ${title}`}
                          disabled={setArchived.isPending}
                          onClick={() => setArchived.mutate({ id: row.id, archived: !row.archived })}
                        >
                          {row.archived ? 'Restore' : 'Archive'}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${title}`}
                        onClick={() => setOpen({ kind: 'delete', row })}
                      >
                        Delete
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {open?.kind === 'add' && <TaxonomyDialog def={def} onClose={close} />}
      {open?.kind === 'edit' && <TaxonomyDialog def={def} row={open.row} onClose={close} />}
      {open?.kind === 'delete' && <DeleteDialog def={def} row={open.row} onClose={close} />}
    </section>
  )
}

function CellValue({ field, value }: { field: Field; value: Value }) {
  if (field.type === 'flag') return value === 1 ? 'Yes' : 'No'
  if (value === null || value === '') return null
  if (field.type === 'choice') return field.options.find((o) => o.value === value)?.label ?? value
  if (field.type === 'ref') return <RefName to={field.to} id={value} />
  return value
}

function RefName({ to, id }: { to: TaxonomyKey; id: Value }) {
  const { data } = useTaxonomy(to, true).rows
  return data?.find((row) => row.id === id)?.[TAXONOMIES[to].titleField]
}

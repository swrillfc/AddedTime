import { TAXONOMIES, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import { useTaxonomy } from '@/features/settings/useTaxonomy'

/** Active rows, plus the current one if it has since been archived. */
export function RefOptions({ to, current }: { to: TaxonomyKey; current: string }) {
  const { data } = useTaxonomy(to, true).rows
  // A select drops a value it has no option for, so the chosen one holds its place until the list is read.
  if (!data) return current ? [<option key={current} value={current} />] : []
  return data
    .filter((row) => !row.archived || String(row.id) === current)
    .map((row) => (
      <option key={row.id} value={row.id}>
        {row[TAXONOMIES[to].titleField]}
        {row.archived ? ' (archived)' : ''}
      </option>
    ))
}

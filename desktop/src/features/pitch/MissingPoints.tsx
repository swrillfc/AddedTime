import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { ErrorNote } from '@/components/ui/error-note'
import { fieldsWithoutPoints } from '@/db/pitches'
import { today } from '@/domain/registrations'

const SHOWN = 5

/** Fields of coming and recorded matches that no heatmap can be drawn on yet. Nothing at all when there are none. */
export function MissingPoints() {
  const db = useDb()
  const now = today()
  const { data, error } = useQuery({
    queryKey: ['fields without points', now],
    queryFn: () => fieldsWithoutPoints(db, now),
  })
  if (error) return <ErrorNote what="Your fields could not be read." error={error} />
  if (!data?.length) return null
  return (
    <section aria-labelledby="missing-points" className="mb-10 max-w-2xl">
      <h2 id="missing-points" className="mb-1 text-lg font-semibold">
        Fields that need GPS reference points
      </h2>
      <p className="mb-2 text-muted-foreground">
        Mark the four corners once, and every match there can have a heatmap.
      </p>
      <ul>
        {data.slice(0, SHOWN).map((f) => (
          <li key={f.id} className="border-t py-2 first:border-t-0">
            <Link to={`/pitch/fields/${f.id}`} className="font-medium break-words hover:underline">
              {f.venue}, {f.field}
            </Link>
          </li>
        ))}
      </ul>
      {data.length > SHOWN && (
        <Link to="/pitch" className="text-muted-foreground hover:underline">
          And {data.length - SHOWN} more
        </Link>
      )}
    </section>
  )
}

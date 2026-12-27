import { NavLink, Navigate, useParams } from 'react-router'
import { Page } from '@/app/Shell'
import { TAXONOMIES, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import { cn } from '@/lib/utils'
import { TaxonomyTable } from './TaxonomyTable'

export function SettingsPage() {
  const { key = '' } = useParams()
  if (!Object.hasOwn(TAXONOMIES, key)) return <Navigate to="/settings/leagues" replace />
  const def = TAXONOMIES[key as TaxonomyKey]

  return (
    <Page title="Settings">
      <div className="flex gap-8">
        <nav aria-label="Lists" className="flex w-44 shrink-0 flex-col gap-0.5">
          {Object.values(TAXONOMIES).map((t) => (
            <NavLink
              key={t.key}
              to={`/settings/${t.key}`}
              aria-current="true" // the sidebar link is the current page
              className={({ isActive }) =>
                cn(
                  'rounded-md px-3 py-1.5',
                  isActive ? 'bg-muted font-semibold' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )
              }
            >
              {t.label}
            </NavLink>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {/* Keyed, so an open dialog or filter never carries over to another list. */}
          <TaxonomyTable key={def.key} def={def} />
        </div>
      </div>
    </Page>
  )
}

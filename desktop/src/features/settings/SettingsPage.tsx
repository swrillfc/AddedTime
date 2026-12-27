import { NavLink, Navigate, useParams } from 'react-router'
import { Page } from '@/app/Shell'
import { TAXONOMIES, type TaxonomyKey } from '@/domain/taxonomies/definitions'
import { BackupPage } from '@/features/backup/BackupPage'
import { HomePage } from '@/features/distance/HomePage'
import { MapsPage } from '@/features/pitch/MapsPage'
import { TemplatesPage } from '@/features/reports/TemplatesPage'
import { VenuesPage } from '@/features/venues/VenuesPage'
import { cn } from '@/lib/utils'
import { AppearancePage } from './AppearancePage'
import { RefereePage } from './Referee'
import { TaxonomyTable } from './TaxonomyTable'
import { UpdatesPage } from './UpdatesPage'

/** The entries that are not simple lists. */
const PAGES = [
  { key: 'backup', label: 'Backup & Import', page: BackupPage },
  { key: 'appearance', label: 'Appearance', page: AppearancePage },
  { key: 'you', label: 'Your Details', page: RefereePage },
  { key: 'home', label: 'Home & Distances', page: HomePage },
  { key: 'maps', label: 'Maps', page: MapsPage },
  { key: 'venues', label: 'Venues', page: VenuesPage },
  { key: 'templates', label: 'Report Templates', page: TemplatesPage },
  { key: 'updates', label: 'Updates', page: UpdatesPage },
]

export function SettingsPage() {
  const { key = '' } = useParams()
  const isList = Object.hasOwn(TAXONOMIES, key)
  const Special = PAGES.find((p) => p.key === key)?.page
  if (!isList && !Special) return <Navigate to="/settings/leagues" replace />

  return (
    <Page title="Settings">
      <div className="flex gap-8">
        <nav aria-label="Settings" className="flex w-44 shrink-0 flex-col gap-0.5">
          {[...PAGES, ...Object.values(TAXONOMIES)].map((t) => (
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
          {Special ? <Special /> : <TaxonomyTable key={key} def={TAXONOMIES[key as TaxonomyKey]} />}
        </div>
      </div>
    </Page>
  )
}

import type { ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { useAutoBackup, useBackupStatus } from '@/backup/useBackup'
import { useLogWeather } from '@/features/weather/useWeather'
import { cn } from '@/lib/utils'
import { useNewVersion } from '@/updates/useUpdates'
import { NAV } from './nav'

export function Shell() {
  useLogWeather()
  useAutoBackup()
  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col border-r bg-card">
        <div className="flex items-center gap-3 px-5 py-5">
          {/* The fourth official's added-time board */}
          <span
            aria-hidden
            className="rounded-md border-2 border-foreground bg-background px-2 py-0.5 text-lg font-bold text-brand tabular-nums"
          >
            +3
          </span>
          <span className="text-lg font-semibold">Added Time</span>
        </div>
        <nav aria-label="Sections" className="flex flex-col gap-0.5 px-3">
          {NAV.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3 py-2',
                  isActive
                    ? 'bg-muted font-semibold text-foreground'
                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )
              }
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2 px-6 py-5 text-sm">
          <NewVersion />
          <BackupTrouble />
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}

function NewVersion() {
  const { data } = useNewVersion()
  if (!data) return null
  return (
    <Link to="/settings/updates" className="hover:underline">
      Version {data.version} is available
    </Link>
  )
}

/** One quiet line, and only when a chosen place did not get its copy. */
function BackupTrouble() {
  const { data } = useBackupStatus()
  if (!data?.places.some((p) => data.last[p.id]?.error)) return null
  return (
    <Link to="/settings/backup" className="text-caution hover:underline">
      The last backup had a problem
    </Link>
  )
}

export function Page({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="px-8 py-7">
      <header className="mb-6 flex items-center justify-between gap-6">
        <h1 className="min-w-0 text-2xl font-semibold break-words">{title}</h1>
        {action}
      </header>
      {children}
    </div>
  )
}

import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router'
import { cn } from '@/lib/utils'
import { NAV } from './nav'

export function Shell() {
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
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-8 py-7">
      <h1 className="mb-6 text-2xl font-semibold">{title}</h1>
      {children}
    </div>
  )
}

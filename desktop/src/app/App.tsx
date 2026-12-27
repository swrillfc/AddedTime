import { Navigate, Route, Routes } from 'react-router'
import { MatchListPage } from '@/features/matches/MatchListPage'
import { MatchPage } from '@/features/matches/MatchPage'
import { NewMatchPage } from '@/features/matches/NewMatchPage'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { Page, Shell } from './Shell'

function Upcoming({ title, note }: { title: string; note: string }) {
  return (
    <Page title={title}>
      <p className="max-w-prose text-muted-foreground">{note}</p>
    </Page>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route
          index
          element={<Upcoming title="Dashboard" note="Season totals appear here once you can log matches, in phase 2." />}
        />
        <Route path="matches">
          <Route index element={<MatchListPage />} />
          <Route path="new" element={<NewMatchPage />} />
          <Route path=":id/*" element={<MatchPage />} />
        </Route>
        <Route
          path="finances"
          element={<Upcoming title="Finances & Taxes" note="Fees, mileage and expenses arrive in phase 3." />}
        />
        <Route
          path="pitch"
          element={<Upcoming title="Pitch Analytics & Heatmaps" note="Heatmaps and fitness charts arrive in phase 5." />}
        />
        <Route
          path="integrations"
          element={
            <Upcoming
              title="Integrations / Import"
              note="Importing watch files arrives in phase 4, and Strava in phase 6."
            />
          }
        />
        <Route path="settings">
          <Route index element={<SettingsPage />} />
          <Route path=":key" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

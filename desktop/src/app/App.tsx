import { Navigate, Route, Routes } from 'react-router'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { FinancesPage } from '@/features/finances/FinancesPage'
import { InsightsPage } from '@/features/insights/InsightsPage'
import { MatchListPage } from '@/features/matches/MatchListPage'
import { MatchPage } from '@/features/matches/MatchPage'
import { NewMatchPage } from '@/features/matches/NewMatchPage'
import { RegistrationsPage } from '@/features/registrations/RegistrationsPage'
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
        <Route index element={<DashboardPage />} />
        <Route path="matches">
          <Route index element={<MatchListPage />} />
          <Route path="new" element={<NewMatchPage />} />
          <Route path=":id/*" element={<MatchPage />} />
        </Route>
        <Route path="registrations" element={<RegistrationsPage />} />
        <Route path="finances/*" element={<FinancesPage />} />
        <Route path="insights" element={<InsightsPage />} />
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

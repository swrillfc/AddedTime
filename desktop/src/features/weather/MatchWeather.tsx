import { useMutation } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { FORECAST_AHEAD, inFull, inWords, MATCH_LENGTH, type Weather } from '@/domain/weather'
import { useForecasts, useLogWeather, useMatchWeather } from './useWeather'

/** The forecast before a match and what was looked up after it, beside the fields that go in the report. */
export function MatchWeather({ id, onUse }: { id: number; onUse: (weather: string, temperatureF: string) => void }) {
  const { data: match } = useMatchWeather(id)
  const forecasts = useForecasts()
  const log = useLogWeather()
  if (!match?.venue || match.kickoffAt === null) return null
  if (!match.located)
    return (
      <Note>
        {match.venue} has no location yet, so its weather cannot be shown.{' '}
        <Link to="/settings/venues" className="text-foreground underline">
          Edit the venue
        </Link>{' '}
        to add one.
      </Note>
    )

  if (match.logged) {
    const { logged } = match
    return (
      <Shown label="At kickoff" weather={logged} storms="There were thunderstorms in the area.">
        <Button variant="outline" size="sm" onClick={() => onUse(inWords(logged.code), String(logged.temperatureF))}>
          Fill in weather and temperature
        </Button>
      </Shown>
    )
  }

  const until = match.kickoffAt - Date.now()
  if (until < -MATCH_LENGTH) return log.error ? <Failed what="The weather" error={log.error} /> : null
  if (match.status !== 'scheduled') return null
  if (until > FORECAST_AHEAD) return <Note>The forecast appears 15 days before the match.</Note>
  const forecast = forecasts.data?.get(id)
  if (forecast) return <Shown label="Forecast for kickoff" weather={forecast} storms="Thunderstorms are possible during the match." />
  return forecasts.error ? <Failed what="The forecast" error={forecasts.error} /> : null
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground">{children}</p>

const Failed = ({ what, error }: { what: string; error: Error }) => (
  <Note>
    {what} could not be loaded. {error.message}
  </Note>
)

function Shown(props: { label: string; weather: Weather; storms: string; children?: ReactNode }) {
  const { label, weather, storms, children } = props
  const visit = useMutation({ mutationFn: () => invoke('open_website', { url: 'https://open-meteo.com/' }) })
  return (
    <div className="flex flex-col items-start gap-2">
      <p>{`${label}: ${inFull(weather)}.`}</p>
      {weather.storms && <p className="text-caution">{storms}</p>}
      {children}
      <p className="text-sm text-muted-foreground">
        Estimated for the area, not measured at the field.{' '}
        <button type="button" className="underline hover:text-foreground" onClick={() => visit.mutate()}>
          Weather data by Open-Meteo.com
        </button>
      </p>
    </div>
  )
}

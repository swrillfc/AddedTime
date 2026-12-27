import { useMutation, useQuery } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { useDb } from '@/app/DbGate'
import { Button } from '@/components/ui/button'
import { getSetting } from '@/db/settings'
import { type Home, milesOf } from '@/domain/distance'
import { parseLocation } from '@/domain/weather'

export const call = <T,>(cmd: string, args?: Record<string, unknown>) =>
  invoke<T>(cmd, args).catch((e) => {
    throw new Error(String(e))
  })

export function useHome() {
  const db = useDb()
  return useQuery({ queryKey: ['home'], queryFn: () => getSetting<Home>(db, 'home') })
}
export const useHasKey = () => useQuery({ queryKey: ['route key'], queryFn: () => call<boolean>('has_route_key') })

/** Worded as the service's terms ask. */
export const Credit = () => <span>© openrouteservice by HeiGIT | Data from OpenStreetMap</span>

/** Fills in a venue's round trip, only when asked to. */
export function RoundTrip({ location, onFound }: { location: string; onFound: (miles: string) => void }) {
  const home = useHome()
  const key = useHasKey()
  const look = useMutation({
    networkMode: 'always',
    mutationFn: (places: { home: Home['place']; venue: Home['place'] }) => call<number>('round_trip', places),
    onSuccess: (metres) => onFound(milesOf(metres)),
  })
  if (home.isPending || key.isPending) return null
  const hint = 'text-sm text-muted-foreground'
  if (!home.data || !key.data)
    return <p className={hint}>To look this up, add your home and a free key under Settings, Home & Distances.</p>
  const place = parseLocation(location)
  const venue = place.ok ? place.value : null
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={!venue || look.isPending}
        onClick={() => look.mutate({ home: home.data!.place, venue: venue! })}
      >
        Look up distance
      </Button>
      <p role="status" className={hint}>
        {!venue && 'Needs the location above.'}
        {look.isSuccess && <Credit />}
        {look.error && `The distance could not be looked up. ${look.error.message}`}
      </p>
    </>
  )
}

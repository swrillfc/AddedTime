import { useQuery } from '@tanstack/react-query'
import { KeyForm } from '@/components/form/KeyForm'
import { call } from '@/features/distance/RoundTrip'

export const useHasMapKey = () => useQuery({ queryKey: ['map key'], queryFn: () => call<boolean>('has_map_key') })

export function MapsPage() {
  return (
    <section className="max-w-md">
      <h2 className="mb-4 text-lg font-semibold">Maps</h2>
      <p className="text-muted-foreground">
        With a Mapbox token, you can place the corners of a field on a satellite picture. Only while that page is open,
        Mapbox gets the location of the field. Without a token you can still paste the corners from Apple Maps.
      </p>
      <KeyForm
        name="Mapbox token"
        has={useHasMapKey()}
        command="set_map_key"
        help="Sign up at account.mapbox.com and copy the default public token, which starts with pk."
      />
    </section>
  )
}

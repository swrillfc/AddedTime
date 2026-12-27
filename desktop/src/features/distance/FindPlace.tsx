import { useMutation } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { Button } from '@/components/ui/button'
import { addressUrl, formatLocation, foundAddress } from '@/domain/weather'
import { fetchJson } from '@/features/weather/useWeather'

/** Fills in a location from an address, or opens Apple Maps to copy one from. */
export function FindPlace({
  name = '',
  address,
  onFound,
}: {
  name?: string
  address: string
  onFound: (location: string) => void
}) {
  const find = useMutation({
    mutationFn: async (address: string) => foundAddress(await fetchJson(addressUrl(address))),
    onSuccess: (found) => found && onFound(formatLocation(found.place)),
  })
  const maps = useMutation({
    mutationFn: (search: string) =>
      invoke('open_in_maps', { search }).catch((e) => {
        throw new Error(String(e))
      }),
  })
  const search = [name, address]
    .map((t) => t.trim())
    .filter(Boolean)
    .join(', ')
  return (
    <>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={!address.trim() || find.isPending}
          onClick={() => {
            maps.reset()
            find.mutate(address)
          }}
        >
          Find from address
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!search}
          onClick={() => {
            find.reset()
            maps.mutate(search)
          }}
        >
          Look up in Apple Maps
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {find.data && `Found ${find.data.address}.`}
        {find.data === null && 'This address was not found. It needs a street and town. For a park, use Apple Maps.'}
        {maps.isSuccess && 'In Maps, choose the place, copy its link or coordinates, and paste it above.'}
        {maps.error && `Apple Maps could not be opened. ${maps.error.message}`}
        {find.error && `The address could not be looked up. ${find.error.message}`}
      </p>
    </>
  )
}

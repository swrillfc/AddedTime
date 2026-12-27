import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { onDbWrite } from '@/db/tauriDb'
import { backUp, getStatus, type Place, type Status, setPassword, setPlaces } from './api'
import { startAutoBackup } from './autoBackup'

const KEY = ['backup']

export const useBackupStatus = () => useQuery({ queryKey: KEY, queryFn: getStatus })

export function useBackup() {
  const client = useQueryClient()
  const keep = { onSuccess: (status: Status) => client.setQueryData(KEY, status) }
  return {
    status: useBackupStatus(),
    run: useMutation({ mutationFn: backUp, ...keep }),
    /** A newly added place gets its first copy straight away. */
    savePlaces: useMutation({
      mutationFn: async (places: Place[]) => {
        const before = client.getQueryData<Status>(KEY)?.places ?? []
        const status = await setPlaces(places)
        client.setQueryData(KEY, status)
        return places.some((p) => !before.some((b) => b.id === p.id && b.path === p.path)) ? backUp('manual') : status
      },
      ...keep,
    }),
    savePassword: useMutation({ mutationFn: setPassword, ...keep }),
  }
}

const savedToday = (at?: number | null) => !!at && new Date(at).toDateString() === new Date().toDateString()

/** Runs for as long as the app's main screen is up. */
export function useAutoBackup() {
  const client = useQueryClient()
  const ready = useBackupStatus().isSuccess
  useEffect(() => {
    if (!ready) return
    const status = () => client.getQueryData<Status>(KEY)
    return startAutoBackup({
      isDue: () => !!status()?.places.some((p) => !savedToday(status()?.last[p.id]?.savedAt)),
      onWrite: onDbWrite,
      backUp: async () => {
        if (status()?.places.length) client.setQueryData(KEY, await backUp('auto'))
      },
    })
  }, [ready, client])
}

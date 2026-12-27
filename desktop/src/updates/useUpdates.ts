import { useMutation, useQuery } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'

/** `updates` is false in a copy built by hand, which has nothing to check them against. */
export type About = { version: string; updates: boolean }
export type NewVersion = { version: string; notes: string | null }

const DAY = 24 * 60 * 60 * 1000

/** Errors from Rust arrive as plain text. */
const call = <T>(cmd: string) =>
  invoke<T>(cmd).catch((e: unknown) => {
    throw new Error(String(e))
  })

export const useAbout = () =>
  useQuery({ queryKey: ['about'], queryFn: () => call<About>('about_app'), staleTime: Number.POSITIVE_INFINITY })

/** Looks when the app opens and once a day after that. */
export function useNewVersion() {
  const about = useAbout()
  return useQuery({
    queryKey: ['new-version'],
    queryFn: () => call<NewVersion | null>('check_for_update'),
    enabled: !!about.data?.updates,
    staleTime: DAY,
    gcTime: Number.POSITIVE_INFINITY,
    refetchInterval: DAY,
  })
}

/** Succeeds just before the app restarts. */
export const useInstallUpdate = () => useMutation({ mutationFn: () => call<void>('install_update') })

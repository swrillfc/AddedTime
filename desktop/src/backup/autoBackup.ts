const MINUTE = 60_000
const AFTER_CHANGE = 10 * MINUTE
const LONGEST_WAIT = 30 * MINUTE
const NEW_DAY_CHECK = 10 * MINUTE

type Deps = {
  backUp: () => Promise<unknown>
  /** Whether some place has no backup from today, or lacks earlier changes. */
  isDue: () => boolean
  /** Calls back after each saved change; returns how to stop. */
  onWrite: (cb: () => void) => () => void
}

/**
 * Backs up at the first open of each day, and soon after changes. A failure
 * waits for the next change or the next day: an unplugged drive is not going to
 * come back by asking every ten minutes.
 */
export function startAutoBackup({ backUp, isDue, onWrite }: Deps): () => void {
  let triedOn = ''
  let firstChange: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = () => {
    clearTimeout(timer)
    firstChange = null
    triedOn = new Date().toDateString()
    backUp().catch(() => {}) // shown from the backup status
  }
  const checkDay = () => {
    if (triedOn !== new Date().toDateString() && isDue()) run()
  }

  checkDay()
  const daily = setInterval(checkDay, NEW_DAY_CHECK)
  const leave = onWrite(() => {
    firstChange ??= Date.now()
    clearTimeout(timer)
    timer = setTimeout(run, Math.max(0, Math.min(AFTER_CHANGE, firstChange + LONGEST_WAIT - Date.now())))
  })

  return () => {
    clearInterval(daily)
    clearTimeout(timer)
    leave()
  }
}

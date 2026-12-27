import { getCurrentWindow } from '@tauri-apps/api/window'
import { useSyncExternalStore } from 'react'

export type Theme = 'auto' | 'light' | 'dark'
const KEY = 'theme'

const listeners = new Set<() => void>()
let system: MediaQueryList | undefined

/** Kept outside the database: it belongs to this Mac, and is needed before the first thing is drawn. */
function chosen(): Theme {
  const saved = localStorage.getItem(KEY)
  return saved === 'auto' || saved === 'light' ? saved : 'dark'
}

function draw() {
  const theme = chosen()
  document.documentElement.classList.toggle('dark', theme === 'auto' ? !!system?.matches : theme === 'dark')
}

/** The window's own frame, and what the page is told the Mac prefers. */
async function setFrame(theme: Theme) {
  try {
    await getCurrentWindow().setTheme(theme === 'auto' ? null : theme)
  } catch (e) {
    console.warn('The window frame kept its colours:', e)
  }
}

export function startTheme(): void {
  system?.removeEventListener('change', draw)
  system = window.matchMedia('(prefers-color-scheme: dark)')
  system.addEventListener('change', draw)
  draw()
  void setFrame(chosen())
}

function choose(theme: Theme) {
  localStorage.setItem(KEY, theme)
  draw()
  void setFrame(theme)
  for (const tell of listeners) tell()
}

export function useTheme() {
  const theme = useSyncExternalStore((tell) => {
    listeners.add(tell)
    return () => void listeners.delete(tell)
  }, chosen)
  return { theme, choose }
}

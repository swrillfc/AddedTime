import { type Theme, useTheme } from '@/app/theme'

const CHOICES: { value: Theme; label: string; note: string }[] = [
  { value: 'auto', label: 'Auto', note: 'Follows your Mac, including when it changes at sunset.' },
  { value: 'light', label: 'Light', note: '' },
  { value: 'dark', label: 'Dark', note: '' },
]

export function AppearancePage() {
  const { theme, choose } = useTheme()
  return (
    <section>
      <h2 className="mb-4 text-lg font-semibold">Appearance</h2>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Appearance</legend>
        {CHOICES.map(({ value, label, note }) => (
          <label key={value} className="flex items-baseline gap-2.5">
            <input
              type="radio"
              name="theme"
              className="size-4 translate-y-0.5 accent-primary"
              checked={theme === value}
              onChange={() => choose(value)}
            />
            <span>
              {label}
              {note && <span className="block text-sm text-muted-foreground">{note}</span>}
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  )
}

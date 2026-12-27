import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { RefOptions } from '@/components/form/RefOptions'
import { sameName } from '@/domain/checked'
import type { CrewDraft } from '@/domain/matches/match'
import { useOfficials } from './useMatches'

export function CrewEditor({
  crew,
  errors,
  onChange,
}: {
  crew: CrewDraft[]
  errors: Record<string, string>
  onChange: (crew: CrewDraft[]) => void
}) {
  const { data: officials = [] } = useOfficials()
  const known = (name: string) => officials.find((o) => sameName(o.name, name))
  const change = (i: number, part: Partial<CrewDraft>) =>
    onChange(crew.map((c, j) => (j === i ? { ...c, ...part } : c)))

  const rename = (i: number, name: string) => {
    // A known person brings their email, unless a different one was typed.
    const typed = crew[i].email && crew[i].email !== (known(crew[i].name)?.email ?? '')
    const knownEmail = known(name)?.email ?? ''
    change(i, { name, officialId: known(name)?.id, knownEmail, ...(!typed && { email: knownEmail }) })
  }

  return (
    <div className="flex flex-col gap-2">
      <datalist id="known-officials">
        {officials.map((o) => (
          <option key={o.id} value={o.name} />
        ))}
      </datalist>
      {crew.map((person, i) => {
        const label = `Crew ${i + 1}`
        const error = errors[`crew.${i}`]
        return (
          <div key={i}>
            <div className="flex gap-2">
              <Select
                aria-label={`${label} role`}
                className="w-52 shrink-0"
                value={person.roleId}
                onChange={(e) => change(i, { roleId: e.target.value })}
              >
                <option value="">Role</option>
                <RefOptions to="roles" current={person.roleId} />
              </Select>
              <Input
                aria-label={`${label} name`}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `crew-${i}-error` : undefined}
                placeholder="Name"
                list="known-officials"
                autoComplete="off"
                value={person.name}
                onChange={(e) => rename(i, e.target.value)}
              />
              <Input
                aria-label={`${label} email`}
                placeholder="Email"
                type="email"
                autoComplete="off"
                value={person.email}
                onChange={(e) => change(i, { email: e.target.value })}
              />
              <Button
                variant="ghost"
                aria-label={`Remove crew ${i + 1}`}
                onClick={() => onChange(crew.filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            </div>
            {error && (
              <p id={`crew-${i}-error`} className="mt-1 text-sm text-caution">
                {error}
              </p>
            )}
          </div>
        )
      })}
      <Button
        variant="outline"
        className="self-start"
        onClick={() => onChange([...crew, { name: '', email: '', roleId: '' }])}
      >
        Add crew member
      </Button>
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'
import { Popover } from 'radix-ui'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { matchYears } from '@/db/matches'
import { FLAGS, isFiltering, type MatchFilter } from '@/domain/filters'
import { SURFACES } from '@/domain/matches/values'
import type { TaxonomyKey } from '@/domain/taxonomies/definitions'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { useVenues } from '@/features/venues/useVenues'
import { count } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useDb } from './DbGate'
import { useFilter } from './filterStore'

type ListKey = { [K in keyof MatchFilter]: MatchFilter[K] extends unknown[] ? K : never }[keyof MatchFilter]
type Choice = { value: string | number; label: string }

/** The years that have matches, newest first. Empty for an empty app. */
export function useMatchYears() {
  const db = useDb()
  return useQuery({ queryKey: ['matches', 'years'], queryFn: () => matchYears(db) })
}

function useRows(key: TaxonomyKey): Choice[] | undefined {
  return useTaxonomy(key, true).rows.data?.map((r) => ({ value: r.id, label: String(r.name) }))
}

const listed = (list: Record<string, string>): Choice[] =>
  Object.entries(list).map(([value, label]) => ({ value, label }))

/** Which matches everything on the page is about. */
export function FilterBar({ shown }: { shown: number | undefined }) {
  const { filter, change, clear } = useFilter()
  const lists: [ListKey, string, Choice[] | undefined][] = [
    ['leagueIds', 'League', useRows('leagues')],
    ['ageGroupIds', 'Age group', useRows('age_groups')],
    ['roleIds', 'Role', useRows('roles')],
    ['assignerIds', 'Assigner', useRows('assigners')],
    ['venueIds', 'Venue', useVenues(true).data?.map((v) => ({ value: v.id, label: v.name }))],
    ['surfaces', 'Surface', listed(SURFACES)],
    ['tagIds', 'Tag', useRows('tags')],
    ['flags', 'Events', listed(FLAGS)],
  ]

  // A deleted league must not keep hiding matches with a choice nobody can see.
  const gone = lists.filter(
    ([key, , choices]) => choices && filter[key].some((v) => !choices.some((c) => c.value === v)),
  )
  useEffect(() => {
    if (!gone.length) return
    change(
      Object.fromEntries(
        gone.map(([key, , choices]) => [
          key,
          (filter[key] as (string | number)[]).filter((v) => choices?.some((c) => c.value === v)),
        ]),
      ),
    )
  })

  return (
    <search className="mb-6 flex flex-wrap items-center gap-2">
      <Input
        aria-label="Search"
        type="search"
        placeholder="Team, game number or note"
        className="w-56"
        value={filter.search}
        onChange={(e) => change({ search: e.target.value })}
      />
      <Dates />
      {lists.map(
        ([key, label, choices]) =>
          !!choices?.length && (
            <MultiSelect
              key={key}
              label={label}
              choices={choices}
              chosen={filter[key]}
              onChange={(values) => change({ [key]: values })}
            />
          ),
      )}
      {isFiltering(filter) && (
        <Button variant="ghost" onClick={clear}>
          Clear filters
        </Button>
      )}
      <span role="status" className="ml-auto text-muted-foreground">
        {shown !== undefined && count(shown, 'match', 'matches')}
      </span>
    </search>
  )
}

function Dates() {
  const { filter, change } = useFilter()
  const { data: years = [] } = useMatchYears()
  const { data: seasons = [] } = useTaxonomy('seasons').rows
  const [own, setOwn] = useState(false)
  const { from, to } = filter

  const ranges = [
    ...seasons.map((s) => ({ key: `s${s.id}`, label: String(s.name), from: String(s.starts_on), to: String(s.ends_on) })),
    ...years.map((y) => ({ key: y, label: y, from: `${y}-01-01`, to: `${y}-12-31` })),
  ]
  const range = ranges.find((r) => r.from === from && r.to === to)
  const value = !from && !to && !own ? '' : range && !own ? range.key : 'own'

  const choose = (key: string) => {
    setOwn(key === 'own')
    if (key === 'own') return
    const chosen = ranges.find((r) => r.key === key)
    change({ from: chosen?.from ?? null, to: chosen?.to ?? null })
  }
  // "Clear filters" also leaves the own dates behind.
  const cleared = !isFiltering(filter)
  useEffect(() => {
    if (cleared) setOwn(false)
  }, [cleared])

  return (
    <>
      <Select aria-label="Dates" className="w-40" value={value} onChange={(e) => choose(e.target.value)}>
        <option value="">All dates</option>
        {ranges.map((r) => (
          <option key={r.key} value={r.key}>
            {r.label}
          </option>
        ))}
        <option value="own">Choose dates</option>
      </Select>
      {value === 'own' && (
        <>
          <Input
            aria-label="From"
            type="date"
            className="w-40"
            value={from ?? ''}
            onChange={(e) => change({ from: e.target.value || null })}
          />
          <Input
            aria-label="To"
            type="date"
            className="w-40"
            value={to ?? ''}
            onChange={(e) => change({ to: e.target.value || null })}
          />
        </>
      )}
    </>
  )
}

function MultiSelect({
  label,
  choices,
  chosen,
  onChange,
}: {
  label: string
  choices: Choice[]
  chosen: (string | number)[]
  onChange: (values: (string | number)[]) => void
}) {
  const names = choices.filter((c) => chosen.includes(c.value)).map((c) => c.label)
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="outline" className={cn('max-w-64 px-3', !names.length && 'text-muted-foreground')}>
          <span className="truncate">
            {label}
            {names.length === 1 && `: ${names[0]}`}
            {names.length > 1 && `: ${names.length}`}
          </span>
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          aria-label={label}
          className="z-10 max-h-80 min-w-44 overflow-y-auto rounded-md border bg-popover p-2"
        >
          {choices.map((c) => (
            <label key={c.value} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={chosen.includes(c.value)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...chosen, c.value] : chosen.filter((v) => v !== c.value))
                }
              />
              {c.label}
            </label>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** Shown in place of results, so that filtered matches never look lost. */
export function NothingFits() {
  const clear = useFilter((s) => s.clear)
  return (
    <div className="flex items-center gap-4">
      <p>No matches fit these filters.</p>
      <Button variant="outline" onClick={clear}>
        Clear filters
      </Button>
    </div>
  )
}

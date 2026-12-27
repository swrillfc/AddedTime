import { useQuery } from '@tanstack/react-query'
import { type SubmitEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { useDb } from '@/app/DbGate'
import { Page } from '@/app/Shell'
import { useDraft } from '@/app/useDraft'
import { useWrite } from '@/app/useWrite'
import { useFocusOnError } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { lastRoleId, matchContext, saveMatch } from '@/db/matches'
import { emptyMatch, type MatchDraft, matchWarnings, nextMatch, usualCrew } from '@/domain/matches/match'
import { toLocal } from '@/domain/time'
import { useTaxonomy } from '@/features/settings/useTaxonomy'
import { MatchForm } from './MatchForm'

export function NewMatchPage() {
  const db = useDb()
  const roles = useTaxonomy('roles', true).rows
  const last = useQuery({ queryKey: ['match', 'last role'], queryFn: () => lastRoleId(db) })
  const error = roles.error ?? last.error
  return (
    <Page title="Add match">
      {error && <ErrorNote what="Your lists could not be read." error={error} />}
      {roles.data && last.data !== undefined && (
        <NewMatch
          starting={() => {
            const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
            const empty = emptyMatch(toLocal(Date.now(), timeZone).date, timeZone)
            return { ...empty, myRoleId: last.data, crew: usualCrew(roles.data, last.data) }
          }}
        />
      )}
    </Page>
  )
}

function NewMatch({ starting }: { starting: () => MatchDraft }) {
  const db = useDb()
  const navigate = useNavigate()
  const { draft, change, reset, changed } = useDraft('match new', starting())
  const save = useWrite((d: MatchDraft) => saveMatch(db, d))
  const form = useFocusOnError(save.data)
  const [notice, setNotice] = useState<string[]>([])
  const errors = save.data && !save.data.ok ? save.data.errors : {}

  const submit = async (another: boolean) => {
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (!result?.ok) return
    if (!another) {
      reset(starting())
      navigate(`/matches/${result.id}`)
      return
    }
    reset(nextMatch(draft))
    const { home_team, away_team } = result.values
    setNotice([
      `Saved ${home_team} vs. ${away_team}.`,
      ...matchWarnings(result.values, await matchContext(db, result.id!)),
    ])
    form.current?.querySelector<HTMLElement>('input[type="time"]')?.focus()
  }

  return (
    <>
      <div role="status">
        {notice.map((line, i) => (
          <p key={line} className={i ? 'mb-4 text-caution' : 'mb-4'}>
            {line}
          </p>
        ))}
      </div>
      <MatchForm
        form={form}
        draft={draft}
        errors={errors}
        onChange={change}
        startFocused
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault()
          submit(false)
        }}
      >
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
          <Button variant="outline" disabled={save.isPending} onClick={() => submit(true)}>
            Save and add another
          </Button>
          {changed && (
            <Button variant="ghost" onClick={() => reset(starting())}>
              Clear
            </Button>
          )}
        </div>
      </MatchForm>
    </>
  )
}

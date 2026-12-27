import { type SubmitEvent, useState } from 'react'
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router'
import { useDb } from '@/app/DbGate'
import { Page } from '@/app/Shell'
import { useDraft } from '@/app/useDraft'
import { useWrite } from '@/app/useWrite'
import { useFocusOnError } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { deleteMatch, saveMatch } from '@/db/matches'
import { type MatchDraft, matchWarnings, validateMatch } from '@/domain/matches/match'
import { MatchMoney } from '@/features/finances/MatchMoney'
import { MatchMovement } from '@/features/pitch/MatchMovement'
import { ReportPanel } from '@/features/reports/ReportPanel'
import { MatchWeather } from '@/features/weather/MatchWeather'
import { count } from '@/lib/format'
import { EventsPanel } from './EventsPanel'
import { MatchForm } from './MatchForm'
import { useMatch, useMatchContents, useMatchContext } from './useMatches'

export function MatchPage() {
  const id = Number(useParams().id)
  const match = useMatch(id)
  if (match.error)
    return (
      <Page title="Match">
        <ErrorNote what="This match could not be read." error={match.error} />
      </Page>
    )
  if (match.data === undefined) return null
  if (match.data === null)
    return (
      <Page title="Match">
        <p>
          This match no longer exists. <Link to="/matches">See all matches</Link>
        </p>
      </Page>
    )
  const { home, away } = match.data
  return (
    <Page title={`${home} vs. ${away}`}>
      <Warnings id={id} match={match.data} />
      <nav aria-label="Match" className="mb-6 flex gap-6 border-b">
        <Tab to={`/matches/${id}`}>Details</Tab>
        <Tab to={`/matches/${id}/events`}>Events</Tab>
        <Tab to={`/matches/${id}/report`}>Report</Tab>
        <Tab to={`/matches/${id}/money`}>Money</Tab>
        <Tab to={`/matches/${id}/movement`}>Movement</Tab>
      </nav>
      <Routes>
        <Route index element={<Details key={id} id={id} saved={match.data} />} />
        <Route path="events" element={<EventsPanel key={id} id={id} match={match.data} />} />
        <Route path="money" element={<MatchMoney key={id} id={id} match={match.data} />} />
        <Route path="movement" element={<MatchMovement key={id} id={id} />} />
        <Route path="report" element={<ReportPanel key={id} matchId={id} />} />
      </Routes>
    </Page>
  )
}

function Tab({ to, children }: { to: string; children: string }) {
  return (
    <NavLink
      to={to}
      end
      className="-mb-px border-b-2 border-transparent pb-2 text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground"
    >
      {children}
    </NavLink>
  )
}

/** Worth a look, but never a reason to refuse. */
function Warnings({ id, match }: { id: number; match: MatchDraft }) {
  const { data } = useMatchContext(id)
  const values = validateMatch(match)
  if (!data || !values.ok) return null
  return matchWarnings(values.values, data).map((text) => (
    <p key={text} role="status" className="mb-4 text-caution">
      {text}
    </p>
  ))
}

function Details({ id, saved }: { id: number; saved: MatchDraft }) {
  const db = useDb()
  const { draft, change, reset, changed, isLatest } = useDraft(`match ${id}`, saved)
  const save = useWrite((d: MatchDraft) => saveMatch(db, d, id))
  const form = useFocusOnError(save.data)
  const [deleting, setDeleting] = useState(false)
  const errors = save.data && !save.data.ok ? save.data.errors : {}

  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (save.isPending) return
    const result = await save.mutateAsync(draft).catch(() => null) // shown below
    if (result?.ok && isLatest(draft)) reset()
  }

  return (
    <>
      <MatchForm
        form={form}
        draft={draft}
        errors={errors}
        onChange={change}
        onSubmit={submit}
        weather={
          <MatchWeather id={id} onUse={(weather, temperatureF) => change((d) => ({ ...d, weather, temperatureF }))} />
        }
      >
        {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={save.isPending || !changed}>
            Save changes
          </Button>
          {changed && (
            <Button variant="outline" onClick={() => reset()}>
              Undo changes
            </Button>
          )}
          <span role="status" className="text-muted-foreground">
            {!changed && save.data?.ok && 'Saved.'}
          </span>
          <Button variant="ghost" className="ml-auto" onClick={() => setDeleting(true)}>
            Delete match
          </Button>
        </div>
      </MatchForm>
      {deleting && <DeleteMatch id={id} name={`${saved.home} vs. ${saved.away}`} onClose={() => setDeleting(false)} />}
    </>
  )
}

function DeleteMatch({ id, name, onClose }: { id: number; name: string; onClose: () => void }) {
  const db = useDb()
  const navigate = useNavigate()
  const { data: contents, error } = useMatchContents(id)
  const remove = useWrite(() => deleteMatch(db, id))
  const goes = [
    contents?.events && count(contents.events, 'event'),
    contents?.reports &&
      `${count(contents.reports, 'report')}${contents.versions ? ` with ${count(contents.versions, 'final version')}` : ''}`,
  ].filter(Boolean)
  const problem = error ?? remove.error

  return (
    <Dialog title={`Delete ${name}?`} onClose={onClose}>
      {contents && (
        <p className="text-muted-foreground">
          {contents.fees
            ? `It has ${count(contents.fees, 'fee')}, so it cannot be deleted. Mark the match Cancelled instead, or delete its fees first.`
            : `${goes.length ? `This also deletes ${goes.join(' and ')}. ` : ''}This cannot be undone.`}
        </p>
      )}
      {problem && <ErrorNote what="This could not be deleted." error={problem} />}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {contents?.fees === 0 && (
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(undefined, { onSuccess: (r) => r.deleted && navigate('/matches') })}
          >
            Delete
          </Button>
        )}
      </div>
    </Dialog>
  )
}

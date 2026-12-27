import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { saveSetting } from '@/db/settings'
import { type Home, type HomeDraft, validateHome } from '@/domain/distance'
import { formatLocation } from '@/domain/weather'
import { FindPlace } from './FindPlace'
import { call, Credit, useHasKey, useHome } from './RoundTrip'

export function HomePage() {
  const home = useHome()
  return (
    <section className="max-w-md">
      <h2 className="mb-4 text-lg font-semibold">Home & Distances</h2>
      <p className="mb-6 text-muted-foreground">
        With both of these, a venue’s round trip can be looked up instead of typed. When you press Look up distance, and
        only then, openrouteservice gets the venue’s location and a point within about 100 yards of your home.
      </p>
      {home.error && <ErrorNote what="Your home could not be read." error={home.error} />}
      {home.isSuccess && <HomeForm saved={home.data} />}
      <KeyForm />
      <p className="mt-8 text-sm text-muted-foreground">
        <Credit />
      </p>
    </section>
  )
}

function HomeForm({ saved }: { saved: Home | null }) {
  const db = useDb()
  const [draft, setDraft] = useState<HomeDraft>({
    address: saved?.address ?? '',
    location: saved ? formatLocation(saved.place) : '',
  })
  const save = useWrite(async (draft: HomeDraft) => {
    const result = validateHome(draft)
    if (result.ok) await saveSetting(db, 'home', result.values)
    return result
  })
  const error = save.data && !save.data.ok ? save.data.errors.location : undefined
  const change = (part: Partial<HomeDraft>) => {
    save.reset()
    setDraft((d) => ({ ...d, ...part }))
  }
  return (
    <form
      noValidate
      className="flex flex-col items-start gap-4"
      onSubmit={(e: SubmitEvent) => {
        e.preventDefault()
        save.mutate(draft)
      }}
    >
      <div className="w-full">
        <Field label="Home address">
          {(a11y) => (
            <Input
              {...a11y}
              value={draft.address}
              onChange={(e) => change({ address: e.target.value })}
              autoComplete="off"
            />
          )}
        </Field>
      </div>
      <div className="w-full">
        <Field label="Location (latitude, longitude)" error={error}>
          {(a11y) => (
            <Input
              {...a11y}
              value={draft.location}
              onChange={(e) => change({ location: e.target.value })}
              autoComplete="off"
            />
          )}
        </Field>
      </div>
      <FindPlace address={draft.address} onFound={(location) => change({ location })} />
      {save.error && <ErrorNote what="This could not be saved." error={save.error} />}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={save.isPending}>
          Save home
        </Button>
        <span role="status" className="text-muted-foreground">
          {save.data?.ok && 'Saved.'}
        </span>
      </div>
    </form>
  )
}

function KeyForm() {
  const has = useHasKey()
  const [key, setKey] = useState('')
  const save = useWrite(async (key: string | null) => {
    await call('set_route_key', { key })
    setKey('')
  })
  return (
    <form
      noValidate
      className="mt-10 flex flex-col items-start gap-4"
      onSubmit={(e: SubmitEvent) => {
        e.preventDefault()
        save.mutate(key.trim())
      }}
    >
      {has.data ? (
        <div className="flex items-center gap-4">
          <p>A key is saved in the Keychain.</p>
          <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate(null)}>
            Remove key
          </Button>
        </div>
      ) : (
        <>
          <div className="w-full">
            <Field label="openrouteservice key">
              {(a11y) => (
                <Input
                  {...a11y}
                  type="password"
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  autoComplete="off"
                />
              )}
            </Field>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Sign up at account.heigit.org, free, and copy the key it gives you. It is kept in this Mac’s Keychain, not
              in backups.
            </p>
          </div>
          <Button type="submit" disabled={!key.trim() || save.isPending}>
            Save key
          </Button>
        </>
      )}
      {(save.error ?? has.error) && (
        <ErrorNote what="The Keychain could not be used." error={(save.error ?? has.error)!} />
      )}
    </form>
  )
}

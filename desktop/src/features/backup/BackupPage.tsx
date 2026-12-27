import { type ReactNode, useId, useState } from 'react'
import { type LastRun, type Place, type PlaceKind, pickFolder } from '@/backup/api'
import { useBackup } from '@/backup/useBackup'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Switch } from '@/components/ui/switch'
import { formatMoment } from '@/lib/format'
import { ImportSection } from './ImportSection'
import { PasswordDialog, SuggestPassword } from './PasswordDialog'

const NAMES: Record<Exclude<PlaceKind, 'folder'>, string> = {
  mac: 'This Mac',
  icloud: 'iCloud Drive',
  google: 'Google Drive',
}
const FOLDER = 'Added Time Backups'

export function BackupPage() {
  const { status, run, savePlaces, savePassword } = useBackup()
  const [asking, setAsking] = useState<'suggest' | 'password' | null>(null)
  /** A cloud place that waits for the password question: nothing readable may go there first. */
  const [waiting, setWaiting] = useState<Place | null>(null)

  if (status.error) return <ErrorNote what="Your backup settings could not be read." error={status.error} />
  if (!status.data) return null
  const { places, found, encrypt, last } = status.data

  const busy = run.isPending || savePlaces.isPending
  const latest = Math.max(0, ...places.map((p) => last[p.id]?.savedAt ?? 0))
  const error = run.error ?? savePlaces.error ?? savePassword.error

  const save = (place: Place) => savePlaces.mutate([...places.filter((p) => p.id !== place.id), place])
  const add = (place: Place) => {
    if (encrypt || place.kind === 'mac' || place.kind === 'folder') return save(place)
    setWaiting(place)
    setAsking('suggest')
  }
  const stopAsking = () => {
    setWaiting(null)
    setAsking(null)
  }
  const saveWaiting = () => {
    if (waiting) save(waiting)
    stopAsking()
  }
  const remove = (id: string) => savePlaces.mutate(places.filter((p) => p.id !== id))
  const choose = async (kind: 'folder' | 'icloud' | 'google') => {
    const path = await pickFolder().catch(() => null)
    if (path) add({ id: kind === 'folder' ? path : kind, kind, path })
  }

  return (
    <div className="flex max-w-3xl flex-col gap-9">
      <section>
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">Backup & Import</h2>
          <Button disabled={busy || places.length === 0} onClick={() => run.mutate('manual')}>
            {run.isPending ? 'Backing up…' : 'Back up now'}
          </Button>
        </div>
        <p className="mt-1 text-muted-foreground">
          {latest ? `Last backup: ${formatMoment(latest)}.` : 'Nothing has been backed up yet.'} The app also backs up on
          its own each day and after changes, and keeps the newest 30 automatic
          backups in each place.
        </p>
        {places.length === 0 && (
          <p role="alert" className="mt-3 rounded-md border border-caution px-3 py-2">
            Backups are off. If this Mac is lost or its drive fails, your records go with it.
          </p>
        )}
        {error && (
          <div className="mt-3">
            <ErrorNote what="That did not work." error={error} />
          </div>
        )}
      </section>

      <section>
        <h3 className="mb-1 font-semibold">Where to keep backups</h3>
        <ul className="divide-y border-y">
          {found.map(({ kind, path }) => {
            if (kind === 'folder') return null
            const place = places.find((p) => p.id === kind)
            const target = place?.path ?? path
            return (
              <PlaceRow
                key={kind}
                name={NAMES[kind]}
                detail={
                  !target
                    ? 'Not found on this Mac'
                    : target !== path
                      ? target // chosen by hand
                      : kind === 'mac'
                        ? `${FOLDER}, in Documents`
                        : FOLDER
                }
                last={place && last[kind]}
                on={!!place}
                disabled={busy || !target}
                onChange={(on) => (on && target ? add({ id: kind, kind, path: target }) : remove(kind))}
              >
                {!target && kind !== 'mac' && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => choose(kind)}>
                    Choose the folder
                  </Button>
                )}
              </PlaceRow>
            )
          })}
          {places
            .filter((p) => p.kind === 'folder')
            .map((p) => (
              <PlaceRow key={p.id} name={p.path} last={last[p.id]} on disabled={busy} onChange={() => remove(p.id)} />
            ))}
        </ul>
        <div className="mt-3 flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            The app saves the file in the folder. Apple or Google uploads it.
          </p>
          <Button variant="outline" disabled={busy} onClick={() => choose('folder')}>
            Add another folder
          </Button>
        </div>
      </section>

      <section className="flex items-start justify-between gap-8">
        <div>
          <h3 className="mb-1 font-semibold">Password</h3>
          <p className="text-muted-foreground">
            {encrypt
              ? 'On. New backups open only with your password, which is kept in this Mac’s Keychain.'
              : 'Off. Anyone who gets a backup file can read it, including player names and card reports.'}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={() => setAsking('password')}>
            {encrypt ? 'Change password' : 'Set password'}
          </Button>
          {encrypt && (
            <Button variant="ghost" disabled={savePassword.isPending} onClick={() => savePassword.mutate(null)}>
              Turn off
            </Button>
          )}
        </div>
      </section>

      <section className="flex items-start justify-between gap-8">
        <div>
          <h3 className="mb-1 font-semibold">Import</h3>
          <p className="text-muted-foreground">
            Replaces what is in the app with a backup, for a new Mac or to go back in time.
          </p>
        </div>
        <div className="shrink-0">
          <ImportSection />
        </div>
      </section>

      {asking === 'suggest' && (
        <SuggestPassword onSet={() => setAsking('password')} onSkip={saveWaiting} onClose={stopAsking} />
      )}
      {asking === 'password' && (
        <PasswordDialog
          changing={encrypt}
          save={(password) => savePassword.mutateAsync(password)}
          onSaved={saveWaiting}
          onClose={stopAsking}
        />
      )}
    </div>
  )
}

function PlaceRow({
  name,
  detail,
  last,
  on,
  disabled,
  onChange,
  children,
}: {
  name: string
  detail?: string
  last?: LastRun
  on: boolean
  disabled: boolean
  onChange: (on: boolean) => void
  children?: ReactNode
}) {
  const id = useId()
  return (
    <li className="flex items-center gap-4 py-3">
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={onChange} />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block truncate font-medium" title={name}>
          {name}
        </label>
        {detail && (
          <p className="truncate text-sm text-muted-foreground" title={detail}>
            {detail}
          </p>
        )}
        {on && last?.error && <p className="text-sm break-words text-caution select-text">{last.error}</p>}
      </div>
      {children || (
        <p className="shrink-0 text-sm text-muted-foreground">
          {!on ? 'Off' : last?.savedAt ? `Saved ${formatMoment(last.savedAt)}` : 'Not saved yet'}
        </p>
      )}
    </li>
  )
}

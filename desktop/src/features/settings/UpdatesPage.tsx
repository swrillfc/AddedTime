import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { hasAnyDraft } from '@/app/useDraft'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { useAbout, useInstallUpdate, useNewVersion } from '@/updates/useUpdates'

export function UpdatesPage() {
  const about = useAbout()
  const { data: found, error, isFetching, refetch } = useNewVersion()
  const [asking, setAsking] = useState(false)

  if (about.error) return <ErrorNote what="The app's version could not be read." error={about.error} />
  if (!about.data) return null

  return (
    <section className="max-w-3xl">
      <h2 className="text-lg font-semibold">Updates</h2>
      <p className="mt-1">Version {about.data.version}</p>
      {!about.data.updates ? (
        <p className="mt-3 text-muted-foreground">
          This copy was built from the source code, so it does not update itself. A copy downloaded from GitHub does.
        </p>
      ) : (
        <>
          {error ? (
            <div className="mt-3">
              <ErrorNote what="The app could not look for a new version." error={error} />
            </div>
          ) : found ? (
            <div className="mt-6">
              <h3 className="font-semibold">Version {found.version} is available</h3>
              {found.notes && <p className="mt-1 whitespace-pre-line text-muted-foreground">{found.notes}</p>}
            </div>
          ) : (
            found === null && <p className="mt-3 text-muted-foreground">This is the newest version.</p>
          )}
          <div className="mt-4 flex gap-2">
            {found && !error && <Button onClick={() => setAsking(true)}>Install update</Button>}
            <Button variant="outline" disabled={isFetching} onClick={() => refetch()}>
              {isFetching ? 'Checking…' : 'Check again'}
            </Button>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            The app asks GitHub for a new version when it opens and once a day. Nothing about you or your matches is sent.
          </p>
        </>
      )}
      {asking && found && <InstallDialog version={found.version} onClose={() => setAsking(false)} />}
    </section>
  )
}

/** Cannot be closed while installing: the app restarts, and would lose whatever was started meanwhile. */
function InstallDialog({ version, onClose }: { version: string; onClose: () => void }) {
  const install = useInstallUpdate()
  const busy = install.isPending || install.isSuccess
  const unsaved = hasAnyDraft(useQueryClient())
  return (
    <Dialog title={`Install version ${version}?`} dirty={busy} onClose={() => !busy && onClose()}>
      <p>The app downloads the new version, backs up your records, then closes and opens again.</p>
      {unsaved && (
        <p className="mt-3 text-caution">A match has changes that are not saved. Save or discard them first.</p>
      )}
      {install.error && (
        <div className="mt-3">
          <ErrorNote what="The update was not installed." error={install.error} />
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || unsaved} onClick={() => install.mutate()}>
          {busy ? 'Installing…' : 'Install and restart'}
        </Button>
      </div>
    </Dialog>
  )
}

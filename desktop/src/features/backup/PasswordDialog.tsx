import { type SubmitEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'

export function SuggestPassword({
  onSet,
  onSkip,
  onClose,
}: {
  onSet: () => void
  onSkip: () => void
  onClose: () => void
}) {
  return (
    <Dialog title="Add a password?" onClose={onClose}>
      <p className="text-muted-foreground">
        These backups will leave your Mac. They hold player names, card reports and tax records, so a password is a good
        idea. You can also set one later.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onSkip}>
          Not now
        </Button>
        <Button onClick={onSet}>Set password</Button>
      </div>
    </Dialog>
  )
}

export function PasswordDialog({
  changing,
  save,
  onSaved,
  onClose,
}: {
  changing: boolean
  save: (password: string) => Promise<unknown>
  onSaved: () => void
  onClose: () => void
}) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [failure, setFailure] = useState<Error | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: SubmitEvent) => {
    e.preventDefault()
    setFailure(null)
    if (!password) return setProblem('Enter a password')
    if (password !== again) return setProblem('The two do not match')
    setSaving(true)
    try {
      await save(password)
      onSaved()
    } catch (e) {
      setFailure(e as Error)
      setSaving(false)
    }
  }

  const field = (id: string, label: string, value: string, change: (value: string) => void) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => {
          change(e.target.value)
          setProblem(null)
        }}
        aria-invalid={problem ? true : undefined}
        aria-describedby="backup-password-problem"
      />
    </div>
  )

  return (
    <Dialog
      title={changing ? 'Change your backup password' : 'Set a backup password'}
      onClose={onClose}
      dirty={!!(password || again)}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-muted-foreground">
          Write this down somewhere safe. A forgotten password cannot be recovered, and its backups cannot be opened.
          {changing
            ? ' Backups you already have keep their old password.'
            : ' Backups you already have stay readable without it.'}
        </p>
        {field('backup-password', 'Password', password, setPassword)}
        {field('backup-password-again', 'Type it again', again, setAgain)}
        <p id="backup-password-problem" role="status" className="min-h-5 text-sm text-caution">
          {problem}
        </p>
        {failure && <ErrorNote what="The password was not saved." error={failure} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {changing ? 'Change password' : 'Set password'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

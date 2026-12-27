import { type SubmitEvent, useState } from 'react'
import { useDb } from '@/app/DbGate'
import { useWrite } from '@/app/useWrite'
import { Field } from '@/components/form/Field'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Version } from '@/db/reportVersions'
import { splitAddresses } from '@/domain/addresses'
import { reportEmail } from '@/domain/reports/email'
import { count } from '@/lib/format'
import { draftEmail, type Email, savePdf } from '@/reports/output'

export function EmailDialog({
  version,
  recipients,
  pending,
  onOpened,
  onClose,
}: {
  version: Version
  recipients: string
  /** How many changes this version does not have. */
  pending: number
  onOpened: () => void
  onClose: () => void
}) {
  const db = useDb()
  const [draft, setDraft] = useState(() => ({ to: recipients, ...reportEmail(version) }))
  const [badAddress, setBadAddress] = useState('')
  const [copied, setCopied] = useState(false)
  const open = useWrite((email: Email) => draftEmail(db, version, email))
  const save = useWrite(() => savePdf(db, version))
  const copy = useWrite(() => navigator.clipboard.writeText(draft.body))

  const submit = (e: SubmitEvent) => {
    e.preventDefault()
    const { good, bad } = splitAddresses(draft.to)
    setBadAddress(bad.length ? `Not an email address: ${bad.join(', ')}` : '')
    if (bad.length || open.isPending) return
    open.mutate({ ...draft, to: good }, { onSuccess: (result) => result === 'opened' && onOpened() })
  }
  const text = (key: keyof typeof draft) => ({
    value: draft[key],
    onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }),
  })

  return (
    <Dialog title="Email report" onClose={onClose} dirty>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {pending > 0 && (
          <p className="text-caution">
            This sends version {version.label}, without your {count(pending, 'newer change')}.
          </p>
        )}
        <Field label="To" error={badAddress}>
          {(a11y) => <Input {...a11y} {...text('to')} autoComplete="off" />}
        </Field>
        <Field label="Subject">{(a11y) => <Input {...a11y} {...text('subject')} />}</Field>
        <Field label="Message">{(a11y) => <Textarea {...a11y} {...text('body')} rows={9} />}</Field>
        <p className="text-sm text-muted-foreground">
          Opens a draft in your mail app with the PDF attached. You look it over and send it there.
        </p>
        {open.data === 'noMailApp' && (
          <div className="rounded-md border border-caution p-3">
            <p>No mail app could open a draft. Save the PDF, then attach it to an email yourself.</p>
            <div className="mt-3 flex items-center gap-2">
              <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(undefined)}>
                Save PDF
              </Button>
              <Button
                variant="outline"
                onClick={() => copy.mutate(undefined, { onSuccess: () => setCopied(true) })}
              >
                Copy email text
              </Button>
              <span role="status" className="text-muted-foreground">
                {copied && 'Copied.'}
              </span>
            </div>
          </div>
        )}
        {open.error && <ErrorNote what="The draft could not be opened." error={open.error} />}
        {save.error && <ErrorNote what="The PDF could not be saved." error={save.error} />}
        {copy.error && <ErrorNote what="The text could not be copied." error={copy.error} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={open.isPending}>
            Open email draft
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

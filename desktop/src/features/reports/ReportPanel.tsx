import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, type SubmitEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useDb } from '@/app/DbGate'
import { hasDraft } from '@/app/useDraft'
import { useWrite } from '@/app/useWrite'
import { Field, useFocusOnError } from '@/components/form/Field'
import { options } from '@/components/form/options'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { applyBestTemplate, recipientsFor, saveReport, startReport } from '@/db/reports'
import { finalise, logActivity, type Version } from '@/db/reportVersions'
import { diffReports } from '@/domain/reports/changes'
import type { ReportField } from '@/domain/reports/definition'
import type { ReportContent } from '@/domain/reports/facts'
import { type Missing, missingItems } from '@/domain/reports/missing'
import { renderText } from '@/domain/reports/render'
import { RefereeDialog } from '@/features/settings/Referee'
import { count } from '@/lib/format'
import { openPdf, savePdf } from '@/reports/output'
import { ChangeTable, Changelog } from './Changelog'
import { EmailDialog } from './EmailDialog'
import { type ReportData, reportKey, useReport } from './useReport'

const SAVE_AFTER = 500
const OPENING = { done: '', failed: 'The PDF could not be opened.' }

export function ReportPanel({ matchId }: { matchId: number }) {
  const db = useDb()
  const report = useReport(matchId)
  const start = useWrite(() => startReport(db, matchId))
  const error = report.error ?? start.error
  if (error) return <ErrorNote what="This report could not be read." error={error} />
  if (report.data === undefined) return null
  if (report.data === null)
    return (
      <div className="flex max-w-prose flex-col items-start gap-4">
        <p className="text-muted-foreground">
          The score, officials, goals and cards you entered become the report. You add comments and check it over.
        </p>
        <Button disabled={start.isPending} onClick={() => start.mutate(undefined)}>
          Start report
        </Button>
      </div>
    )
  // Keyed, so another template starts with its own questions.
  return <ReportEditor key={JSON.stringify(report.data.content.definition)} report={report.data} />
}

/** Answers that save themselves shortly after typing stops, and on leaving. */
function useAnswers(report: ReportData) {
  const db = useDb()
  const client = useQueryClient()
  const [values, setValues] = useState(report.content.values)
  const { mutate, error } = useWrite((v: Record<string, string>) => saveReport(db, report.id, v))
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; values: Record<string, string> } | null>(null)

  const flush = useRef(() => {})
  flush.current = () => {
    if (!waiting.current) return
    clearTimeout(waiting.current.timer)
    const latest = waiting.current.values
    waiting.current = null
    // So that returning at once, before the save is done, shows the latest.
    // A read already under way is stopped first: it has the older answers.
    const queryKey = reportKey(report.matchId)
    client
      .cancelQueries({ queryKey })
      .then(() =>
        client.setQueryData<ReportData>(queryKey, (r) => r && { ...r, content: { ...r.content, values: latest } }),
      )
    mutate(latest)
  }
  useEffect(() => () => flush.current(), [])

  const answer = (id: string, value: string) => {
    const next = { ...values, [id]: value }
    setValues(next)
    if (waiting.current) clearTimeout(waiting.current.timer)
    waiting.current = { values: next, timer: setTimeout(() => flush.current(), SAVE_AFTER) }
  }
  return { values, answer, error, flush: () => flush.current() }
}

type Open = 'email' | 'correct' | 'you' | 'template' | null

const answered = ({ definition, values }: ReportContent) =>
  definition.sections.flatMap((s) => s.fields).filter((f) => values[f.id]?.trim())

function ReportEditor({ report }: { report: ReportData }) {
  const db = useDb()
  const { matchId, versions, status, otherTemplate } = report
  const { values, answer, flush, error: saveError } = useAnswers(report)
  const content: ReportContent = { ...report.content, values }
  const missing = missingItems(content)
  const newest: Version | undefined = versions[0]
  const pending = newest ? diffReports(newest.content, content) : []
  const recipients = useQuery({ queryKey: ['match', matchId, 'recipients'], queryFn: () => recipientsFor(db, matchId) })
  const [open, setOpen] = useState<Open>(null)
  const [notice, setNotice] = useState('')

  const issue = useWrite(async (opts?: Parameters<typeof finalise>[2]) => {
    // What is on the screen is what gets issued.
    await saveReport(db, report.id, values)
    return finalise(db, report.id, opts)
  })
  // The report is made from what is saved, not from what is still being typed under Details.
  const unsaved = hasDraft(useQueryClient(), `match ${matchId}`)
  const leftOut = (otherTemplate ? answered(content) : []).filter(
    ({ id }) => !otherTemplate?.definition.sections.some((s) => s.fields.some((f) => f.id === id)),
  )
  const act = useWrite(async ({ run, done }: { run: () => Promise<unknown>; done: string; failed: string }) => {
    setNotice('')
    if ((await run()) !== false) setNotice(done)
  })
  const template = useWrite(async () => {
    await saveReport(db, report.id, values)
    await applyBestTemplate(db, report)
  })
  const copy = () => {
    const text = renderText(newest?.content ?? content)
    const done = pending.length
      ? `Copied version ${newest.label}, without your ${count(pending.length, 'newer change')}.`
      : 'Copied.'
    act.mutate({ run: () => navigator.clipboard.writeText(text), done, failed: 'The text could not be copied.' })
  }
  const problems: [string, Error | null][] = [
    ['Your answers could not be saved.', saveError],
    [act.variables?.failed ?? '', act.error],
    ['The template could not be changed.', template.error],
    ['The report could not be made final.', open === 'correct' ? null : issue.error],
  ]

  return (
    <section>
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">{newest ? `Final, version ${newest.label}` : 'Draft'}</h2>
        <span role="status" className="mr-2 text-muted-foreground">
          {notice}
        </span>
        {newest ? (
          <>
            <Button onClick={() => setOpen('email')} disabled={recipients.data === undefined}>
              Email report
            </Button>
            <Button variant="outline" disabled={act.isPending} onClick={() => act.mutate({ run: () => openPdf(newest), ...OPENING })}>
              Open PDF
            </Button>
            <Button
              variant="outline"
              disabled={act.isPending}
              onClick={() => act.mutate({ run: () => savePdf(db, newest), done: 'PDF saved.', failed: 'The PDF could not be saved.' })}
            >
              Save PDF
            </Button>
          </>
        ) : null}
        <Button variant="outline" onClick={copy}>
          Copy text
        </Button>
        {newest && status !== 'submitted' && (
          <Button
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate({ run: () => logActivity(db, newest.id, 'submitted'), done: '', failed: 'This could not be saved.' })}
          >
            Mark as submitted
          </Button>
        )}
        {!newest && (
          <Button
            disabled={missing.length > 0 || unsaved || issue.isPending}
            onClick={() => {
              flush()
              issue.mutate(undefined)
            }}
          >
            Mark final
          </Button>
        )}
      </header>
      {problems.map(([what, error]) => error && <ErrorNote key={what} what={what} error={error} />)}

      {unsaved && (
        <p className="mb-6 text-caution">
          This match has changes to the details that are not saved, so they are not in the report.{' '}
          <Link className="underline underline-offset-2" to={`/matches/${matchId}`}>
            Go to Details
          </Link>
        </p>
      )}
      {pending.length > 0 && (
        <div className="mb-6 rounded-md border border-caution p-4">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h3 className="font-semibold">{`${count(pending.length, 'change')} since version ${newest.label}`}</h3>
            <Button disabled={missing.length > 0 || unsaved} onClick={() => setOpen('correct')}>
              Issue corrected version
            </Button>
          </div>
          <ChangeTable changes={pending} />
        </div>
      )}
      {missing.length > 0 && <MissingList missing={missing} matchId={matchId} onYou={() => setOpen('you')} />}
      {otherTemplate && (
        <p className="mb-6 text-muted-foreground">
          This report was started from a different template.{' '}
          <Button size="sm" variant="outline" disabled={template.isPending} onClick={() => (leftOut.length ? setOpen('template') : template.mutate(undefined))}>
            Use “{otherTemplate.name}”
          </Button>
        </p>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          {content.definition.sections.map((s) => (
            <Questions key={s.id} title={s.title} fields={s.fields} values={values} onAnswer={answer} />
          ))}
          <p className="text-sm text-muted-foreground">
            Everything else comes from the Details and Events tabs. Your answers save as you type.
          </p>
        </div>
        <pre
          data-testid="report-text"
          className="self-start rounded-md border p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap select-text"
        >
          {renderText(content)}
        </pre>
      </div>

      {versions.length > 0 && (
        <Changelog versions={versions} onOpen={(v) => act.mutate({ run: () => openPdf(v), ...OPENING })} />
      )}
      {open === 'template' && otherTemplate && (
        <Dialog title={`Use “${otherTemplate.name}”?`} onClose={() => setOpen(null)}>
          <p>It does not ask for these, so your answers would be left out of the report:</p>
          <ul className="mt-2 list-disc pl-5">
            {leftOut.map((f) => (
              <li key={f.id}>{f.label}</li>
            ))}
          </ul>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(null)}>
              Cancel
            </Button>
            <Button disabled={template.isPending} onClick={() => template.mutate(undefined)}>
              Switch template
            </Button>
          </div>
        </Dialog>
      )}
      {open === 'you' && <RefereeDialog onClose={() => setOpen(null)} />}
      {open === 'email' && newest && (
        <EmailDialog
          version={newest}
          recipients={recipients.data ?? ''}
          pending={pending.length}
          onOpened={() => {
            setOpen(null)
            setNotice('Email draft opened.')
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'correct' && newest && (
        <CorrectionDialog
          newest={newest}
          busy={issue.isPending}
          error={issue.error}
          onIssue={(opts) => {
            flush()
            issue.mutate(opts, { onSuccess: () => setOpen(null) })
          }}
          onClose={() => {
            issue.reset()
            setOpen(null)
          }}
        />
      )}
    </section>
  )
}

function MissingList({ missing, matchId, onYou }: { missing: Missing[]; matchId: number; onYou: () => void }) {
  const link = 'text-left underline underline-offset-2 hover:text-foreground'
  const fix = ({ where, text, eventId }: Missing): ReactNode => {
    if (where === 'you')
      return (
        <button type="button" className={link} onClick={onYou}>
          {text}
        </button>
      )
    if (where === 'report') return text
    const to = where === 'match' ? `/matches/${matchId}` : `/matches/${matchId}/events?event=${eventId}`
    return (
      <Link className={link} to={to}>
        {text}
      </Link>
    )
  }
  return (
    <div className="mb-6">
      <h3 className="font-semibold text-caution">
        {missing.length === 1 ? '1 thing is missing' : `${missing.length} things are missing`}
      </h3>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">
        {missing.map((m, i) => (
          <li key={i}>{fix(m)}</li>
        ))}
      </ul>
    </div>
  )
}

function Questions({
  title,
  fields,
  values,
  onAnswer,
}: {
  title: string
  fields: ReportField[]
  values: Record<string, string>
  onAnswer: (id: string, value: string) => void
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="mb-2 font-semibold">{title}</legend>
      {fields.map((field) => (
        <Field key={field.id} label={field.label} required={field.required}>
          {(a11y) => {
            const props = {
              ...a11y,
              value: values[field.id] ?? '',
              onChange: (e: { target: { value: string } }) => onAnswer(field.id, e.target.value),
            }
            if (field.kind === 'long_text') return <Textarea {...props} rows={7} />
            if (field.kind === 'yes_no' || field.kind === 'choice')
              return (
                <Select {...props}>
                  <option value="">Choose</option>
                  {field.kind === 'choice'
                    ? options(Object.fromEntries(field.options.map((o) => [o, o])))
                    : options({ yes: 'Yes', no: 'No' })}
                </Select>
              )
            return <Input {...props} inputMode={field.kind === 'number' ? 'decimal' : undefined} autoComplete="off" />
          }}
        </Field>
      ))}
    </fieldset>
  )
}

function CorrectionDialog({
  newest,
  busy,
  error,
  onIssue,
  onClose,
}: {
  newest: Version
  busy: boolean
  error: Error | null
  onIssue: (opts: { reason: string; showChanges: boolean }) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [showChanges, setShowChanges] = useState(true)
  const [tried, setTried] = useState(0)
  const form = useFocusOnError(tried)
  const label = `1.${Number(newest.label.split('.')[1]) + 1}`
  return (
    <Dialog title="Issue corrected version" onClose={onClose} dirty={reason !== ''}>
      <form
        ref={form}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault()
          setTried(tried + 1)
          if (reason.trim() && !busy) onIssue({ reason, showChanges })
        }}
      >
        <Field label="Reason" required error={tried && !reason.trim() ? 'Say why this version was issued' : undefined}>
          {(a11y) => (
            <Input
              {...a11y}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="I recorded the wrong code on the card."
            />
          )}
        </Field>
        <Field label="Show changes in the PDF" inline>
          {(a11y) => <Switch {...a11y} checked={showChanges} onCheckedChange={setShowChanges} />}
        </Field>
        <p className="text-sm text-muted-foreground">
          The report will say that it replaces version {newest.label}. That version stays in the changelog.
        </p>
        {error && <ErrorNote what="This could not be issued." error={error} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Issue version {label}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

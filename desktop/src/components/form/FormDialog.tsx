import { type HTMLInputTypeAttribute, type ReactNode, type SubmitEvent, useState } from 'react'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { Input, Select } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import type { Checked } from '@/domain/checked'
import { Field, useFocusOnError } from './Field'

type KeysOf<D, T> = { [K in keyof D]: D[K] extends T ? K : never }[keyof D] & string

export type Form<D> = {
  draft: D
  errors: Record<string, string>
  change: (part: Partial<D>) => void
  input: (
    label: string,
    key: KeysOf<D, string>,
    props?: { type?: HTMLInputTypeAttribute; required?: boolean; placeholder?: string },
  ) => ReactNode
  select: (label: string, key: KeysOf<D, string>, options: ReactNode, required?: boolean) => ReactNode
  toggle: (label: string, key: KeysOf<D, boolean>) => ReactNode
}

/** A dialog that saves one thing: it keeps the draft, shows what to fix, and closes once saved. */
export function FormDialog<D extends object, R extends Checked<unknown>>({
  title,
  start,
  save,
  submit = 'Save',
  onClose,
  onSaved,
  children,
}: {
  title: string
  start: D
  save: (draft: D) => Promise<R>
  submit?: string
  onClose: () => void
  onSaved?: (result: R) => void
  children: (form: Form<D>) => ReactNode
}) {
  const write = useWrite(save)
  const [draft, setDraft] = useState(start)
  const [dirty, setDirty] = useState(false)
  const form = useFocusOnError(write.data)
  const errors: Record<string, string> = write.data && !write.data.ok ? write.data.errors : {}

  const change = (part: Partial<D>) => {
    setDirty(true)
    setDraft((d) => ({ ...d, ...part }))
  }
  const onSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (write.isPending) return
    const result = await write.mutateAsync(draft).catch(() => null) // shown below
    if (!result?.ok) return
    onSaved?.(result)
    onClose()
  }
  const set = (key: string, value: unknown) => change({ [key]: value } as Partial<D>)

  const tools: Form<D> = {
    draft,
    errors,
    change,
    input: (label, key, { type = 'text', required, placeholder } = {}) => (
      <Field label={label} error={errors[key]} required={required}>
        {(a11y) => (
          <Input
            {...a11y}
            type={type}
            value={draft[key] as string}
            placeholder={placeholder}
            onChange={(e) => set(key, e.target.value)}
            autoComplete="off"
          />
        )}
      </Field>
    ),
    select: (label, key, options, required) => (
      <Field label={label} error={errors[key]} required={required}>
        {(a11y) => (
          <Select {...a11y} value={draft[key] as string} onChange={(e) => set(key, e.target.value)}>
            {options}
          </Select>
        )}
      </Field>
    ),
    toggle: (label, key) => (
      <Field label={label} inline>
        {(a11y) => <Switch {...a11y} checked={draft[key] as boolean} onCheckedChange={(on) => set(key, on)} />}
      </Field>
    ),
  }

  return (
    <Dialog title={title} onClose={onClose} dirty={dirty}>
      <form ref={form} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {children(tools)}
        {write.error && <ErrorNote what="This could not be saved." error={write.error} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={write.isPending}>
            {submit}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export const Pair = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-4">{children}</div>

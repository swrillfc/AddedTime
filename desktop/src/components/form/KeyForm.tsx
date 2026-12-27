import type { UseQueryResult } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { type SubmitEvent, useState } from 'react'
import { useWrite } from '@/app/useWrite'
import { Button } from '@/components/ui/button'
import { ErrorNote } from '@/components/ui/error-note'
import { Input } from '@/components/ui/input'
import { Field } from './Field'

/** A key for a service. It is saved in the Keychain, and never shown again. */
export function KeyForm({
  name,
  has,
  command,
  help,
}: {
  name: string
  has: UseQueryResult<boolean>
  command: string
  help: string
}) {
  const [key, setKey] = useState('')
  const save = useWrite(async (key: string | null) => {
    await invoke(command, { key }).catch((e) => {
      throw new Error(String(e))
    })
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
            <Field label={name}>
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
              {help} It is kept in this Mac’s Keychain, not in backups.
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

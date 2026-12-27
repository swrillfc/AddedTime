import { type ReactNode, type RefObject, useEffect, useId, useRef } from 'react'
import { cn } from '@/lib/utils'

export type A11y = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; 'aria-required'?: true }

/** A labelled control with room for the message that says what to fix. */
export function Field({
  label,
  error,
  required,
  inline = false,
  className,
  children,
}: {
  label: string
  error?: string
  required?: boolean
  /** Label and control on one line, for switches. */
  inline?: boolean
  className?: string
  children: (a11y: A11y) => ReactNode
}) {
  const id = useId()
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <div className={inline ? 'flex items-center justify-between' : 'flex flex-col gap-1.5'}>
        <label htmlFor={id}>{label}</label>
        {children({
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': error ? `${id}-error` : undefined,
          'aria-required': required ? true : undefined,
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className="text-sm text-caution">
          {error}
        </p>
      )}
    </div>
  )
}

export function focusFirstError(form: HTMLFormElement): void {
  form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
}

/** Moves to the first field to fix each time `result` changes, which a save does. */
export function useFocusOnError(result: unknown): RefObject<HTMLFormElement | null> {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (form.current) focusFirstError(form.current)
  }, [result])
  return form
}

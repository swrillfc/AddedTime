import { Dialog as DialogPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'

/**
 * A modal that is open for as long as it is rendered. While `dirty`, a stray
 * click outside, or Escape, does not close it and lose what was typed.
 */
export function Dialog({
  title,
  onClose,
  dirty = false,
  children,
}: {
  title: string
  onClose: () => void
  dirty?: boolean
  children: ReactNode
}) {
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay data-testid="dialog-backdrop" className="fixed inset-0 bg-black/60" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onInteractOutside={(e) => dirty && e.preventDefault()}
          onEscapeKeyDown={(e) => dirty && e.preventDefault()}
          className="fixed top-1/2 left-1/2 max-h-[90vh] w-full max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-md border bg-popover p-6"
        >
          <DialogPrimitive.Title className="mb-5 text-lg font-semibold">{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const control =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-foreground aria-invalid:border-caution'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(control, className)} {...props} />
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(control, className)} {...props} />
}

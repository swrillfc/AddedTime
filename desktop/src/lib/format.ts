const longDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' })
const shortTime = new Intl.DateTimeFormat('en-US', { timeStyle: 'short' })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** "today at 2:30 PM", or "September 12, 2026 at 2:30 PM" */
export function formatMoment(at: number): string {
  const date = new Date(at)
  const day = date.toDateString() === new Date().toDateString() ? 'today' : longDate.format(date)
  // Newer engines put a narrow space before AM and PM.
  return `${day} at ${shortTime.format(date).replace(/\s/g, ' ')}`
}

export const formatCents = (cents: number) => dollars.format(cents / 100)

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

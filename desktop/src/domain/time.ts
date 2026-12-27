const formatters = new Map<string, Intl.DateTimeFormat>()

function partsIn(instant: number, timeZone: string): Record<string, string> {
  let format = formatters.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    formatters.set(timeZone, format)
  }
  return Object.fromEntries(format.formatToParts(instant).map((p) => [p.type, p.value]))
}

/** An instant as a clock in that time zone shows it: date YYYY-MM-DD, time HH:MM. */
export function toLocal(instant: number, timeZone: string): { date: string; time: string } {
  const { year, month, day, hour, minute } = partsIn(instant, timeZone)
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` }
}

/** The instant (Unix ms) at which a clock in that time zone shows this date and time. */
export function toInstant(date: string, time: string, timeZone: string): number {
  const wanted = Date.parse(`${date}T${time}:00Z`)
  const offsetAt = (instant: number) => {
    const local = toLocal(instant, timeZone)
    return Date.parse(`${local.date}T${local.time}:00Z`) - instant
  }
  // The offset that counts is the one at the answer, which the second pass has.
  return wanted - offsetAt(wanted - offsetAt(wanted))
}

/** "09/12/2026" */
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-')
  return `${month}/${day}/${year}`
}

const long = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })
/** "September 12, 2026" */
export const formatDateLong = (date: string) => long.format(Date.parse(`${date}T00:00:00Z`))

/** "2:30 PM", where the match was played. */
export function formatTime(instant: number, timeZone: string): string {
  const [hour, minute] = toLocal(instant, timeZone).time.split(':')
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? 'AM' : 'PM'}`
}

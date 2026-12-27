/** What a form gives: values ready to store, or a message for each field that needs fixing. */
export type Checked<T> = { ok: true; values: T } | { ok: false; errors: Record<string, string> }

export const checked = <T>(values: T, errors: Record<string, string>): Checked<T> =>
  Object.keys(errors).length ? { ok: false, errors } : { ok: true, values }

export const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

export const blankToNull = (text: string) => text.trim() || null

/** Splits "a@x.com, b@y.org" and sets aside what is not an address. */
export function splitAddresses(text: string): { good: string[]; bad: string[] } {
  const all = text.split(/[,;\s]+/).filter(Boolean)
  const isAddress = (a: string) => /^[^@<>"]+@[^@<>".]+(\.[^@<>".]+)+$/.test(a)
  return { good: all.filter(isAddress), bad: all.filter((a) => !isAddress(a)) }
}

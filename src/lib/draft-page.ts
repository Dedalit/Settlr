// Pages that still have a [BRACKETED] placeholder must not be public. In development they're shown, so
// they can be worked on.
export function isUnfinished(...values: string[]): boolean {
  return import.meta.env.PROD && values.some((value) => /^\[.*\]$/.test(value.trim()));
}

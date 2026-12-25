// Saving money (an expense, a payment) when the connection drops before the answer arrives: the
// request may or may not have been saved. Trying again sends the same `clientId`, and the API then
//   - answers as the first time when nothing was changed (nothing is saved twice),
//   - saves the changed version when the first one never arrived,
//   - refuses a changed version with `client_id_conflict` when the first one was saved. The person
//     has to hear that and decide: their changes aren't saved, and saving them too counts twice.
// Same rules as the app (apps/mobile/src/features/query/save-attempt.ts): change them in both places.

/** One thing the person saves, whatever they change in the form before it's saved. */
export interface SaveAttempt {
  clientId: string
  /** What was sent in the tries whose answer never came, in words. */
  unconfirmed: string[]
}

/** Make a new one each time the form is opened. */
export const createSaveAttempt = (): SaveAttempt => ({ clientId: crypto.randomUUID(), unconfirmed: [] })

interface SaveTexts {
  /** What is being saved, in words: `“Dinner” for €12.00`. */
  version: string
  /** The kind of thing: "expense". */
  noun: string
  /** "added", "recorded". */
  done: string
}

/**
 * Sends a create request. `success` also when the person keeps the version that turned out to be saved
 * already: either way it's saved, and the form can close.
 */
export async function saveOnce(
  attempt: SaveAttempt,
  url: string,
  body: object,
  { version, noun, done }: SaveTexts
): Promise<{ success: boolean; message?: string }> {
  const startOver = () => Object.assign(attempt, createSaveAttempt())
  let status: number | null = null
  let data: { success?: boolean; code?: string; message?: string } | null = null
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, clientId: attempt.clientId }),
    })
    status = res.status
    data = await res.json()
  } catch {
    // No answer, or one that was cut off: `data` stays null.
  }

  if (data?.success) {
    startOver()
    return { success: true }
  }
  if (data?.code === "client_id_conflict") {
    const saved = new Set(attempt.unconfirmed).size === 1 ? attempt.unconfirmed[0] : `An earlier version of this ${noun}`
    const saveThisToo = window.confirm(
      `${saved} was already ${done}, without your latest changes.\n\n` +
        `OK: this version is ${done} too, and both count.\nCancel: keep only the first one.`
    )
    startOver()
    return saveThisToo ? saveOnce(attempt, url, body, { version, noun, done }) : { success: true }
  }
  if (status === null || status >= 500 || (status < 300 && !data)) {
    attempt.unconfirmed.push(version)
    const problem = status !== null && status >= 500 ? "Something went wrong on our side." : "The connection dropped."
    return { success: false, message: `${problem} Try again in a moment: it won't be ${done} twice.` }
  }
  return { success: false, message: data?.message }
}

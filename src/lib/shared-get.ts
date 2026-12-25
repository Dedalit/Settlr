/** GETs JSON; rejects on an error status. Always a new request: use it to reload after a change. */
export async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`GET ${url} failed (${response.status})`)
  return response.json()
}

const inFlight = new Map<string, Promise<unknown>>()

/**
 * getJson() for a component's first load. The sidebar and the page are separate islands that need the
 * same lists, so a call made while a request for that URL is running gets that request's result.
 * Nothing is kept once it finishes or fails. Don't use it to reload after a change: a request that was
 * already running may have been answered before it.
 * The result is shared, so don't modify it. A caller that unmounts must ignore it.
 */
export function sharedGet<T>(url: string): Promise<T> {
  let request = inFlight.get(url) as Promise<T> | undefined
  if (!request) {
    request = getJson<T>(url).finally(() => inFlight.delete(url))
    inFlight.set(url, request)
  }
  return request
}

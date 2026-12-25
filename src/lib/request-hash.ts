// Tells a retry from a changed request when a create request comes back with a clientId that was
// already used. The hash of the original request is stored next to its client_id (request_hash, see
// supabase/migrations/20261214133019_expenses_atomic.sql):
//   same request    -> the first result again, nothing is written
//   another request -> 409 client_id_conflict: the first version was saved, this one wasn't
//
// The request is compared, not what was saved from it: a payment can be capped or divided over several
// settlements, and a retry must get its answer whatever became of the original.
//
// What goes into a hash is normalised (trimmed, whole cents, numbers), so only a difference that would be
// saved differently counts. Changing that makes retries that are under way during a deploy conflict.

type Hashable = string | number | null | Hashable[];

export async function requestHash(fields: Hashable[]): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(fields)));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// A row without a hash was written without one (not by these handlers): taken as the same request.
export function isSameRequest(stored: string | null | undefined, hash: string): boolean {
  return !stored || stored === hash;
}

export const hashText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
export const hashId = (value: unknown) => (value ? Number(value) : null);
export const hashCents = (value: unknown) => Math.round(Number(value) * 100);

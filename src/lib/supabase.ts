import { createServerClient } from "@supabase/ssr";
import {
    createClient as createSupabaseClient,
    isAuthRetryableFetchError,
    type JwtPayload,
    type SupabaseClient,
} from "@supabase/supabase-js";
import type { AstroCookies } from "astro";

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// How long everything one request asks of Supabase may take together, counted from the start of the
// request. The app gives up after 15 s, so this answers just before that, with an error it understands.
// It's one limit for the whole request rather than one per call, because a single query on a large
// account can take seconds and still succeed. Changes get longer: they make up to seven calls in a row,
// and one that is cut off may have been saved.
const READ_LIMIT_MS = 12_000;
const WRITE_LIMIT_MS = 14_000;
// Wait before the one retry of a read whose connection failed.
const RETRY_DELAY_MS = 100;

const isRead = (method: string) => method === "GET" || method === "HEAD";

// Aborts when the time for a request with this HTTP method is up. Create it when the request starts.
export function supabaseDeadline(method: string): AbortSignal {
    return AbortSignal.timeout(isRead(method.toUpperCase()) ? READ_LIMIT_MS : WRITE_LIMIT_MS);
}

// fetch for the clients below. The deadline also covers reading the body (the library's own `timeout`
// stops at the headers). Reads are tried once more when the connection fails or Supabase says it's
// temporarily unavailable (the statuses supabase-js retries); this replaces the library's retries,
// which wait 1 + 2 + 4 s. Anything else is never repeated: it may have been saved.
function boundedFetch(deadline: AbortSignal): typeof fetch {
    return async (input, init) => {
        const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
        const send = () => fetch(input, { ...init, signal });
        if (!isRead((init?.method ?? "GET").toUpperCase())) return send();
        try {
            const response = await send();
            if (response.status !== 503 && response.status !== 520) return response;
            await response.body?.cancel();
        } catch (error) {
            if (signal.aborted) throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        return send();
    };
}

// The signed-in user, read from the verified access token (not fetched from Supabase Auth).
// `amr` lists how and when the user signed in (seconds since the epoch); use it to require a recent sign-in.
export interface AuthUser {
    id: string;
    email: string | null;
    user_metadata: Record<string, unknown>;
    amr: { method: string; timestamp: number }[];
}

// Server client for the web: the session lives in cookies and is refreshed through them.
export function createClient({
    request,
    cookies,
    deadline = supabaseDeadline(request.method),
}: {
    request: Request;
    cookies: AstroCookies;
    deadline?: AbortSignal;
}) {
    return createServerClient(
        supabaseUrl,
        supabasePublishableKey,
        {
            global: { fetch: boundedFetch(deadline) },
            db: { retry: false },
            // Merged over the library defaults (path, sameSite, maxAge).
            cookieOptions: {
                httpOnly: true,
                secure: new URL(request.url).protocol === "https:",
            },
            cookies: {
                getAll() {
                    const cookieHeader = request.headers.get("Cookie") ?? "";
                    return cookieHeader.split(";").map(cookie => {
                        const [name, ...rest] = cookie.trim().split("=");
                        return { name, value: rest.join("=") };
                    }).filter(c => c.name);
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) => {
                        cookies.set(name, value, options);
                    });
                },
            },
        }
    );
}

// Client for one request from the app, which sends its own access token. Every database request
// runs as that user. No session is stored or refreshed here: the app refreshes its own token.
// `auth.getClaims(token)` and `auth.getUser()` work; methods that need a stored session don't:
// `auth.updateUser` returns AuthSessionMissingError and `auth.signOut` does nothing.
export function createTokenClient(accessToken: string, deadline: AbortSignal): SupabaseClient {
    return createSupabaseClient(supabaseUrl, supabasePublishableKey, {
        global: { headers: { Authorization: `Bearer ${accessToken}` }, fetch: boundedFetch(deadline) },
        db: { retry: false },
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
        },
    });
}

export type VerifyResult =
    | { ok: true; user: AuthUser }
    // "unavailable": Supabase Auth couldn't be reached, so the token wasn't checked (not the same as invalid).
    | { ok: false; reason: "invalid" | "unavailable" };

// Verifies the token passed in, or (for the cookie client) the session in the cookies, refreshing it
// first if it has expired. The project signs tokens with ES256, so this checks the signature locally
// with the project's public keys (cached for 10 minutes per Worker instance).
// Stops at the deadline: refreshing a session keeps retrying for up to 30 s when Supabase is down.
export async function verifyUser(
    supabase: SupabaseClient,
    deadline: AbortSignal,
    accessToken?: string,
): Promise<VerifyResult> {
    const timeUp = new Promise<null>((resolve) => {
        if (deadline.aborted) resolve(null);
        deadline.addEventListener("abort", () => resolve(null), { once: true });
    });
    try {
        const result = await Promise.race([supabase.auth.getClaims(accessToken), timeUp]);
        if (!result) return { ok: false, reason: "unavailable" };
        const { data, error } = result;
        if (error) return { ok: false, reason: isAuthRetryableFetchError(error) ? "unavailable" : "invalid" };
        const user = data ? claimsToUser(data.claims) : null;
        return user ? { ok: true, user } : { ok: false, reason: "invalid" };
    } catch {
        // A malformed token can make getClaims throw instead of returning an error.
        return { ok: false, reason: "invalid" };
    }
}

function claimsToUser(claims: JwtPayload): AuthUser | null {
    if (claims.role !== "authenticated" || typeof claims.sub !== "string" || !claims.sub) return null;
    const metadata = claims.user_metadata;
    return {
        id: claims.sub,
        email: typeof claims.email === "string" && claims.email ? claims.email : null,
        user_metadata: metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {},
        amr: (Array.isArray(claims.amr) ? claims.amr : []).flatMap((entry: unknown) => {
            // Supabase sends { method, timestamp }; a bare string has no time, so it never counts as recent.
            if (typeof entry === "string") return [{ method: entry, timestamp: 0 }];
            if (entry && typeof entry === "object") {
                const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
                if (typeof method === "string") {
                    return [{ method, timestamp: typeof timestamp === "number" ? timestamp : 0 }];
                }
            }
            return [];
        }),
    };
}

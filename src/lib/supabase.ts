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
}: {
    request: Request;
    cookies: AstroCookies;
}) {
    return createServerClient(
        supabaseUrl,
        supabasePublishableKey,
        {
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
export function createTokenClient(accessToken: string): SupabaseClient {
    return createSupabaseClient(supabaseUrl, supabasePublishableKey, {
        global: { headers: { Authorization: `Bearer ${accessToken}` } },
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
export async function verifyUser(supabase: SupabaseClient, accessToken?: string): Promise<VerifyResult> {
    try {
        const { data, error } = await supabase.auth.getClaims(accessToken);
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

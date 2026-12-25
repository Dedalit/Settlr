// src/middleware.ts
import { defineMiddleware } from "astro:middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient, createTokenClient, supabaseDeadline, verifyUser, type AuthUser, type VerifyResult } from "./lib/supabase";
import { MINIMUM_APP_VERSION } from "./lib/app-version";
import { jsonError as apiError, type ApiErrorCode } from "./lib/http";

const PUBLIC_ROUTES = new Set([
  "/",
  "/about",
  "/privacy",
  "/support",
  "/delete-account",
  "/auth/signin",
  "/auth/signup",
  "/auth/callback",
  "/auth/forgot-password",
  "/auth/update-password",
  "/favicon.ico",
  "/robots.txt",
  "/api/app/config",
]);

// Prefixes end with "/" so that e.g. "/api/authX" is not public.
const PUBLIC_PREFIXES = ["/api/auth/", "/_astro/"];

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

function jsonError(status: number, code: ApiErrorCode, message: string, headers: Record<string, string> = {}) {
  return apiError(status, code, message, { ...NO_STORE_HEADERS, ...headers });
}

// "1.2.3" -> [1, 2, 3]; missing parts count as 0 and anything after the numbers ("-beta", "+42") is ignored.
// Returns null when the value doesn't start with a number.
function parseVersion(value: string): number[] | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(value.trim());
  if (!match) return null;
  return [match[1], match[2], match[3]].map((part) => Number(part ?? 0));
}

function isBelow(version: number[], minimum: number[]) {
  for (let i = 0; i < 3; i++) {
    if (version[i] !== minimum[i]) return version[i] < minimum[i];
  }
  return false;
}

// Only the app sends these headers, so the web is never checked. An unknown platform or an
// unreadable version is let through rather than locking anyone out.
function requiresUpdate(request: Request) {
  const platform = request.headers.get("X-Settlr-Platform")?.trim().toLowerCase();
  const versionHeader = request.headers.get("X-Settlr-App-Version");
  if (!versionHeader || (platform !== "ios" && platform !== "android")) return false;
  const version = parseVersion(versionHeader);
  const minimum = parseVersion(MINIMUM_APP_VERSION[platform]);
  return !!version && !!minimum && isBelow(version, minimum);
}

// "Bearer <token>" -> token; any other value -> "" (present but unusable).
function bearerToken(header: string) {
  const match = /^Bearer[ ]+(\S+)\s*$/i.exec(header.trim());
  return match ? match[1] : "";
}

type AuthResult =
  | { ok: true; user: AuthUser; supabase: SupabaseClient }
  | Extract<VerifyResult, { ok: false }>;

// authorization: the Authorization header (null = use the cookies).
async function authenticate(
  authorization: string | null,
  deadline: AbortSignal,
  cookieClient: () => SupabaseClient
): Promise<AuthResult> {
  let supabase: SupabaseClient;
  let token: string | undefined;
  if (authorization !== null) {
    token = bearerToken(authorization);
    if (!token) return { ok: false, reason: "invalid" };
    supabase = createTokenClient(token, deadline);
  } else {
    supabase = cookieClient();
  }
  const result = await verifyUser(supabase, deadline, token);
  return result.ok ? { ...result, supabase } : result;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, request, redirect } = context;
  const pathname = url.pathname;
  const cleanPathname = pathname !== "/" ? pathname.replace(/\/$/, "") : pathname;
  const isApi = pathname.startsWith("/api/");

  // The config route stays reachable so an outdated app can still read the minimum version.
  if (isApi && cleanPathname !== "/api/app/config" && requiresUpdate(request)) {
    return jsonError(426, "update_required", "This version of Settlr is no longer supported. Update the app to continue.");
  }

  if (PUBLIC_ROUTES.has(cleanPathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return next();
  }

  // The app sends its access token; the web uses the session cookies. A request with an
  // Authorization header is judged on that header alone, never on cookies.
  // Never log the header or the token.
  const authorization = isApi ? request.headers.get("Authorization") : null;
  const deadline = supabaseDeadline(request.method);
  const result = await authenticate(authorization, deadline, () =>
    createClient({ request, cookies: context.cookies, deadline })
  );

  if (!result.ok) {
    if (isApi) {
      if (result.reason === "unavailable") {
        return jsonError(503, "auth_unavailable", "Couldn't check your sign-in. Try again in a moment.", { "Retry-After": "5" });
      }
      return jsonError(
        401,
        "unauthorized",
        "You're signed out or your session has expired. Sign in again.",
        authorization !== null ? { "WWW-Authenticate": 'Bearer error="invalid_token"' } : {}
      );
    }
    return redirect(`/auth/signin?redirect=${encodeURIComponent(pathname)}`);
  }

  context.locals.user = result.user;
  context.locals.supabase = result.supabase;

  let response: Response;
  try {
    response = await next();
  } catch (error) {
    // The helpers in lib/database.ts throw when a query fails; the API answers that with JSON too.
    if (!isApi) throw error;
    console.error(`${request.method} ${pathname}:`, error);
    response = apiError(500, "server_error", "Something went wrong on our side. Try again in a moment.");
  }
  for (const [name, value] of Object.entries(NO_STORE_HEADERS)) response.headers.set(name, value);
  return response;
});

// A small stand-in for the hosted Supabase project: the Auth endpoints the website and the app use,
// and /rest/v1 forwarded to the local PostgREST. It is not GoTrue: no email sending (every code is
// EMAIL_CODE), no email links, no OAuth, MFA, phone sign-in, Storage or Realtime.
//
// Passwords: every account's password is PASSWORD until it signs up with or changes to another one;
// those, like refresh tokens, live in memory and are forgotten when the process stops.
//
// `createSupabase()` returns `handle(request) => Promise<Response>` using the Fetch API, so the same
// code serves the app over HTTP (serve.js) and answers the Worker's outbound requests (worker.js).
import crypto from "node:crypto";
import { EMAIL_CODE, PASSWORD, WORKER_SECRETS, urls } from "./config.js";
import { isJwt, jwksJson, signToken, verifyToken } from "./jwt.js";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, range, accept-profile, content-profile",
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "access-control-expose-headers": "content-range, x-supabase-api-version",
};

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...CORS } });

// Legacy GoTrue error shape (supabase-js reads `error_code` and `msg`).
const authError = (status, code, message) => json(status, { code: status, error_code: code, msg: message, message });

const REQUEST_HEADERS_NOT_FORWARDED = new Set(["host", "apikey", "content-length", "connection", "accept-encoding"]);
const RESPONSE_HEADERS_FORWARDED = ["content-type", "content-range", "location", "preference-applied"];

/**
 * @param {object} o
 * @param {import('pg').Pool} o.db superuser pool (reads and writes auth.users)
 * @param {(line: string) => void} [o.log]
 * @param {(error: string) => void} [o.onRestError] PostgREST answers with status >= 400 (except 406)
 */
export function createSupabase({ db, log = () => {}, onRestError = () => {} }) {
  /** auth user id -> password set by sign-up or a password change */
  const passwords = new Map();
  /** refresh token -> { userId, sessionId, method, signedInAt } */
  const refreshTokens = new Map();

  const query = async (sql, params) => (await db.query(sql, params)).rows;
  const userBy = async (column, value) =>
    (await query(`select id, email, email_confirmed_at, raw_user_meta_data from auth.users where ${column} = $1`, [value]))[0];
  const userByEmail = (value) => userBy("lower(email)", String(value ?? "").trim().toLowerCase());

  const userObject = (u) => ({
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    confirmed_at: u.email_confirmed_at,
    phone: "",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: u.raw_user_meta_data ?? {},
    identities: [{ id: u.id, user_id: u.id, provider: "email", identity_data: { email: u.email, sub: u.id } }],
    is_anonymous: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: new Date().toISOString(),
  });

  function session(u, { method = "password", signedInAt = Math.floor(Date.now() / 1000), sessionId = crypto.randomUUID() } = {}) {
    const accessToken = signToken(u.id, { email: u.email, userMetadata: u.raw_user_meta_data ?? {}, method, signedInAt, sessionId });
    const refreshToken = crypto.randomBytes(16).toString("hex");
    refreshTokens.set(refreshToken, { userId: u.id, sessionId, method, signedInAt });
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refreshToken,
      user: userObject(u),
    };
  }

  /** The signed-in user of a request (valid, unexpired token whose account still exists). */
  async function caller(request) {
    const claims = verifyToken((request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
    if (!claims || claims.role !== "authenticated") return { error: authError(403, "bad_jwt", "invalid JWT: unable to parse or verify signature") };
    const user = await userBy("id", claims.sub);
    if (!user) return { error: authError(403, "user_not_found", "User from sub claim in JWT does not exist") };
    return { user, claims };
  }

  async function proxyRest(request, url) {
    const headers = new Headers();
    for (const [key, value] of request.headers) if (!REQUEST_HEADERS_NOT_FORWARDED.has(key)) headers.set(key, value);
    const bearer = (headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const apikey = request.headers.get("apikey") ?? "";
    if (bearer === WORKER_SECRETS.SUPABASE_SECRET_KEY || (!bearer && apikey === WORKER_SECRETS.SUPABASE_SECRET_KEY)) {
      // The secret key acts as service_role, like on the hosted project.
      headers.set("authorization", `Bearer ${signToken("service", { role: "service_role" })}`);
    } else if (bearer && !isJwt(bearer)) {
      // A publishable key as bearer: an anonymous request.
      headers.delete("authorization");
    }
    const hasBody = !["GET", "HEAD"].includes(request.method);
    const response = await fetch(urls.rest + url.pathname.replace(/^\/rest\/v1/, "") + url.search, {
      method: request.method,
      headers,
      body: hasBody ? await request.text() : undefined,
    });
    const text = await response.text();
    if (response.status >= 400 && response.status !== 406) {
      onRestError(`${response.status} ${request.method} ${url.pathname} ${text.slice(0, 200)}`);
    }
    const out = { ...CORS };
    for (const name of RESPONSE_HEADERS_FORWARDED) {
      const value = response.headers.get(name);
      if (value) out[name] = value;
    }
    const noBody = response.status === 204 || response.status === 304 || request.method === "HEAD";
    return new Response(noBody ? null : text, { status: response.status, headers: out });
  }

  async function readJson(request) {
    if (["GET", "HEAD"].includes(request.method)) return {};
    const text = await request.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch {
      return {};
    }
  }

  async function handleAuth(request, url) {
    const path = url.pathname.replace(/^\/auth\/v1/, "");
    const grant = url.searchParams.get("grant_type");
    log(`${request.method} /auth/v1${path}${grant ? `?grant_type=${grant}` : ""}`);

    if (path === "/health") return json(200, { name: "GoTrue", version: "local-stand-in", description: "Settlr local backend" });
    if (path === "/.well-known/jwks.json") return new Response(jwksJson(), { headers: { "content-type": "application/json", ...CORS } });

    const body = await readJson(request);

    if (path === "/token" && grant === "password") {
      const user = await userByEmail(body.email);
      if (!user || (passwords.get(user.id) ?? PASSWORD) !== body.password) return authError(400, "invalid_credentials", "Invalid login credentials");
      if (!user.email_confirmed_at) return authError(400, "email_not_confirmed", "Email not confirmed");
      return json(200, session(user));
    }

    if (path === "/token" && grant === "refresh_token") {
      const previous = refreshTokens.get(body.refresh_token);
      if (!previous) return authError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
      refreshTokens.delete(body.refresh_token);
      const user = await userBy("id", previous.userId);
      if (!user) return authError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
      // A refresh keeps the time of the original sign-in (the `amr` claim), like Supabase Auth.
      return json(200, session(user, previous));
    }

    if (path === "/signup") {
      const existing = await userByEmail(body.email);
      // Supabase Auth answers like a new sign-up for a known address, with no identities.
      if (existing) return json(200, { ...userObject({ id: crypto.randomUUID(), email: body.email }), identities: [] });
      const [created] = await query(
        "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, $2) returning id, email, email_confirmed_at, raw_user_meta_data",
        [String(body.email).trim(), body.data ?? {}],
      );
      if (body.password) passwords.set(created.id, body.password);
      log(`  sign-up code for ${created.email}: ${EMAIL_CODE}`);
      return json(200, userObject(created));
    }

    if (path === "/verify" && request.method === "POST") {
      if (body.token_hash) return authError(403, "otp_expired", "Email links are not emulated by the local backend; use the 6-digit code");
      const user = await userByEmail(body.email);
      if (body.token !== EMAIL_CODE || !user) return authError(403, "otp_expired", "Token has expired or is invalid");
      if (["signup", "email"].includes(body.type) && !user.email_confirmed_at) {
        await query("update auth.users set email_confirmed_at = now() where id = $1", [user.id]);
      }
      const method = body.type === "recovery" ? "recovery" : "otp";
      return json(200, session(await userBy("id", user.id), { method }));
    }

    if (["/recover", "/otp", "/resend"].includes(path)) {
      log(`  code for ${body.email}: ${EMAIL_CODE}`);
      return json(200, {});
    }

    if (path === "/user" && request.method === "GET") {
      const { user, error } = await caller(request);
      return error ?? json(200, userObject(user));
    }

    if (path === "/user" && request.method === "PUT") {
      const { user, error } = await caller(request);
      if (error) return error;
      if (body.password) passwords.set(user.id, body.password);
      if (body.data && typeof body.data === "object") {
        await query("update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || $2::jsonb where id = $1", [user.id, body.data]);
      }
      if (body.email) log(`  email changes are not emulated (asked: ${body.email})`);
      return json(200, userObject(await userBy("id", user.id)));
    }

    if (path === "/logout") {
      const claims = verifyToken((request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
      if (claims) {
        const scope = url.searchParams.get("scope") ?? "global";
        for (const [token, s] of refreshTokens) {
          const sameSession = s.sessionId === claims.session_id;
          if ((scope === "local" && sameSession) || (scope === "others" && s.userId === claims.sub && !sameSession) || (scope === "global" && s.userId === claims.sub)) {
            refreshTokens.delete(token);
          }
        }
      }
      return new Response(null, { status: 204, headers: CORS });
    }

    return authError(404, "not_found", `Not emulated by the local backend: ${request.method} /auth/v1${path}`);
  }

  return async function handle(request) {
    const url = new URL(request.url);
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (url.pathname.startsWith("/rest/v1")) return await proxyRest(request, url);
      if (url.pathname.startsWith("/auth/v1")) return await handleAuth(request, url);
      return authError(404, "not_found", `Not emulated by the local backend: ${request.method} ${url.pathname}`);
    } catch (error) {
      log(`  error: ${error.stack ?? error}`);
      return authError(500, "unexpected_failure", String(error.message ?? error));
    }
  };
}

// ES256 access tokens shaped like Supabase Auth's. The Worker checks them against keys/jwks.json (served
// as the project's JWKS by the fake Auth), and PostgREST is configured with the same key set.
import crypto from "node:crypto";
import fs from "node:fs";
import { paths } from "./config.js";

export const KEY_ID = "local-test-key";

const b64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

/** Creates keys/ (once). Existing keys are kept so tokens stay valid across restarts. */
export function ensureKeys() {
  if (fs.existsSync(paths.privateKey) && fs.existsSync(paths.jwks)) return false;
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...publicKey.export({ format: "jwk" }), alg: "ES256", use: "sig", kid: KEY_ID };
  fs.mkdirSync(paths.keys, { recursive: true });
  fs.writeFileSync(paths.privateKey, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  fs.writeFileSync(paths.jwks, JSON.stringify({ keys: [jwk] }));
  return true;
}

let cached;
function keys() {
  if (!cached) {
    if (!fs.existsSync(paths.privateKey)) throw new Error("No signing keys. Run `pnpm bootstrap` first.");
    const privateKey = crypto.createPrivateKey(fs.readFileSync(paths.privateKey));
    cached = { privateKey, publicKey: crypto.createPublicKey(privateKey), jwks: fs.readFileSync(paths.jwks, "utf8") };
  }
  return cached;
}

export const jwksJson = () => keys().jwks;

/** Seeded users have fixed auth ids: user 1 is 00000000-0000-4000-8000-000000000001. */
export const uid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

/**
 * Signs an access token.
 * @param {string} sub auth user id
 * @param {object} [o]
 * @param {number} [o.exp] seconds until it expires (negative: already expired)
 * @param {number} [o.amrAge] seconds since the sign-in it records (`amr`)
 * @param {number} [o.signedInAt] unix time of that sign-in (wins over amrAge)
 * @param {string} [o.method] sign-in method recorded in `amr`
 * @param {string} [o.role] `authenticated`, `anon` or `service_role`
 * @param {string} [o.email]
 * @param {object} [o.userMetadata]
 * @param {string} [o.sessionId]
 */
export function signToken(sub, o = {}) {
  const { exp = 3600, amrAge = 0, method = "password", role = "authenticated", userMetadata = {} } = o;
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub,
    role,
    aud: "authenticated",
    email: o.email ?? `${sub.slice(-4)}@example.test`,
    iat: now,
    exp: now + exp,
    session_id: o.sessionId ?? crypto.randomUUID(),
    aal: "aal1",
    amr: [{ method, timestamp: o.signedInAt ?? now - amrAge }],
    user_metadata: userMetadata,
    app_metadata: { provider: "email", providers: ["email"] },
    is_anonymous: false,
  };
  const unsigned = `${b64url({ alg: "ES256", typ: "JWT", kid: KEY_ID })}.${b64url(payload)}`;
  const signature = crypto.sign("sha256", Buffer.from(unsigned), { key: keys().privateKey, dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${signature.toString("base64url")}`;
}

/** Returns the payload of a token this backend signed and that hasn't expired, or null. */
export function verifyToken(token) {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 3) return null;
  try {
    const ok = crypto.verify(
      "sha256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      { key: keys().publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(parts[2], "base64url"),
    );
    if (!ok) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    return payload.exp > Date.now() / 1000 ? payload : null;
  } catch {
    return null;
  }
}

export const isJwt = (value) => String(value ?? "").split(".").length === 3;

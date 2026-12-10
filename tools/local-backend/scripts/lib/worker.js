// Runs the built Worker (dist/) in Miniflare, the local Workers runtime that `wrangler dev` uses, taken
// from the repository root's wrangler so it matches the build. Every request the Worker makes goes to
// `outbound` below, never to the internet:
//   Supabase (/auth/v1, /rest/v1 on any host)  -> the local stand-in (supabase.js)
//   Expo push (exp.host)                        -> recorded and answered "ok"; nothing is delivered
//   Anthropic (api.anthropic.com)               -> a fixed receipt ("Trattoria Roma", 42.50 EUR)
//   anything else                               -> 502, and logged
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { HOST, REPO_DIR, WORKER_SECRETS, paths } from "./config.js";

function loadMiniflare() {
  const fromRoot = createRequire(path.join(REPO_DIR, "package.json"));
  let wrangler;
  try {
    wrangler = fromRoot.resolve("wrangler");
  } catch {
    throw new Error("wrangler isn't installed at the repository root. Run `pnpm install` in the repository root first.");
  }
  return createRequire(wrangler)("miniflare");
}

function fakeReceipt() {
  const receipt = {
    readable: true,
    description: "Trattoria Roma",
    total: 42.5,
    currency: "EUR",
    date: new Date().toISOString().slice(0, 10),
    category: "food",
  };
  return {
    id: "msg_local",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(receipt) }],
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

/**
 * @param {object} o
 * @param {(request: Request) => Promise<Response>} o.supabase handler from createSupabase()
 * @param {number} [o.port] 0 picks a free port
 * @param {string} [o.dist]
 * @param {(line: string) => void} [o.log]
 */
export async function startWorker({ supabase, port = 0, dist = paths.dist, log = () => {} }) {
  const { Miniflare, Response: MiniflareResponse, convertV4MiniflareOptions } = loadMiniflare();
  const server = path.join(dist, "server");
  if (!fs.existsSync(path.join(server, "entry.mjs")) || !fs.existsSync(path.join(server, "wrangler.json"))) {
    throw new Error(`No built Worker in ${server}. Run \`pnpm build\` in the repository root first.`);
  }
  // The adapter writes the resolved wrangler config next to the bundle.
  const config = JSON.parse(fs.readFileSync(path.join(server, "wrangler.json"), "utf8"));

  /** What the Worker sent out, for tests. */
  const state = { calls: [], expo: [], anthropic: [], unexpected: [] };

  async function answer(request, url) {
    if (url.host === "exp.host") {
      const body = await request.json();
      const messages = Array.isArray(body) ? body : [body];
      state.expo.push({ headers: Object.fromEntries(request.headers), body: messages });
      for (const m of messages) log(`push to ${m.to}: ${m.title ?? ""} | ${m.body ?? ""}`);
      return Response.json({ data: messages.map(() => ({ status: "ok", id: crypto.randomUUID() })) });
    }
    if (url.host === "api.anthropic.com") {
      state.anthropic.push(await request.json());
      log("receipt scan answered with the fixed local receipt");
      return Response.json(fakeReceipt());
    }
    if (url.pathname.startsWith("/auth/v1") || url.pathname.startsWith("/rest/v1")) return supabase(request);
    state.unexpected.push(`${request.method} ${request.url}`);
    log(`blocked unexpected outbound request: ${request.method} ${request.url}`);
    return Response.json({ error: "The local backend does not forward this request" }, { status: 502 });
  }

  async function outbound(request) {
    const url = new URL(request.url);
    state.calls.push(`${request.method} ${url.host}${url.pathname}`);
    const response = await answer(request, url);
    const noBody = response.status === 204 || response.status === 304 || request.method === "HEAD";
    return new MiniflareResponse(noBody ? null : await response.arrayBuffer(), { status: response.status, headers: [...response.headers] });
  }

  const files = fs
    .readdirSync(server, { recursive: true })
    .filter((f) => /\.m?js$/.test(f) && f !== "entry.mjs");
  const ratelimits = Object.fromEntries(
    (config.ratelimits ?? []).map((r) => [r.name, { namespace_id: r.namespace_id, simple: r.simple }]),
  );
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      name: config.name ?? "settlr",
      modulesRoot: server,
      modules: ["entry.mjs", ...files].map((f) => ({ type: "ESModule", path: path.join(server, f) })),
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags ?? [],
      bindings: { ...(config.vars ?? {}), ...WORKER_SECRETS },
      ratelimits,
      assets: {
        binding: config.assets?.binding ?? "ASSETS",
        directory: path.resolve(server, config.assets?.directory ?? "../client"),
        routerConfig: { has_user_worker: true },
      },
      outboundService: outbound,
      host: HOST,
      port,
      cf: false,
    }),
  );
  const origin = (await mf.ready).origin;

  /** Runs the Worker's cron handler once (the push sweeper). */
  const scheduled = async (cron = config.triggers?.crons?.[0] ?? "*/5 * * * *") => (await mf.getWorker()).scheduled({ cron });

  return { mf, origin, state, scheduled, crons: config.triggers?.crons ?? [] };
}

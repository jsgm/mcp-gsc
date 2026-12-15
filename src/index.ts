import * as oauthProvider from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { accessHandler } from "./auth/access-handler";
import type { Env } from "./env";
import { createServer } from "./mcp/server";

// The library has exported OAuthProvider both as default and as a named export
// across versions; accept either.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const OAuthProvider = ((oauthProvider as any).OAuthProvider ?? (oauthProvider as any).default) as new (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any,
) => Required<Pick<ExportedHandler<Env>, "fetch">>;

const MCP_PATH = "/mcp";
const REGISTER_PATH = "/register";

/** Protected MCP endpoint (Streamable HTTP). Only reached with a valid OAuth token. */
const mcpHandler = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return createMcpHandler(() => createServer(env))(request, env, ctx);
  },
};

/**
 * workers-oauth-provider >= 1.0 requires the canonical HTTPS URI of the protected
 * resource (it becomes the token audience). It is derived from the request origin,
 * so the same code works on workers.dev or a custom domain without extra config.
 * One provider is built per origin and reused for the isolate's lifetime.
 */
const providers = new Map<string, InstanceType<typeof OAuthProvider>>();

function providerFor(origin: string): InstanceType<typeof OAuthProvider> {
  let provider = providers.get(origin);
  if (!provider) {
    provider = new OAuthProvider({
      apiRoute: MCP_PATH,
      apiHandler: mcpHandler,
      defaultHandler: accessHandler,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/token",
      clientRegistrationEndpoint: REGISTER_PATH,
      resourceMetadata: {
        resource: `${origin}${MCP_PATH}`,
        authorization_servers: [origin],
        resource_name: "Google Search Console (mcp-gsc)",
      },
    });
    providers.set(origin, provider);
  }
  return provider;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Client registration is open (MCP requires it) and each one writes to KV, so a single
 * IP could burn the KV free-plan write quota. Returns a 429 response when the caller
 * is over the limit, or null to continue. Without the binding, nothing is limited.
 */
async function registerRateLimit(request: Request, env: Env): Promise<Response | null> {
  if (!env.REGISTER_LIMITER) return null;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const { success } = await env.REGISTER_LIMITER.limit({ key: `register:${ip}` });
  if (success) return null;
  return new Response(
    JSON.stringify({ error: "too_many_requests", error_description: "Too many client registrations. Try again in a minute." }),
    { status: 429, headers: { "content-type": "application/json", "retry-after": "60" } },
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // OAuth requires HTTPS (and the provider rejects http resources outside loopback).
    if (url.protocol === "http:" && !LOOPBACK.has(url.hostname) && !url.hostname.endsWith(".localhost")) {
      url.protocol = "https:";
      return Response.redirect(url.href, 308);
    }
    if (request.method === "POST" && url.pathname === REGISTER_PATH) {
      const limited = await registerRateLimit(request, env);
      if (limited) return limited;
    }
    // URL.origin is already lowercased (scheme + host), as the library requires.
    return providerFor(url.origin).fetch(request, env, ctx);
  },
};

import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

/** Workers rate limiting binding (declared here so it doesn't depend on the workers-types version). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  OAUTH_KV: KVNamespace;

  // Rate limit for POST /register (see wrangler.jsonc). Optional: if missing, no limit is applied.
  REGISTER_LIMITER?: RateLimiter;

  // Google
  GSC_SERVICE_ACCOUNT_JSON: string;

  // Cloudflare Access for SaaS (OIDC)
  CF_ACCESS_CLIENT_ID: string;
  CF_ACCESS_CLIENT_SECRET: string;
  CF_ACCESS_AUTHORIZATION_ENDPOINT: string;
  CF_ACCESS_TOKEN_ENDPOINT: string;
  CF_ACCESS_KEY_ENDPOINT: string;

  // Optional comma-separated hostnames allowed as OAuth redirect targets.
  // Unset = DEFAULT_REDIRECT_HOSTS (Claude, ChatGPT/OpenAI, Grok/xAI, Perplexity, loopback).
  // "*" = allow any registered redirect.
  ALLOWED_REDIRECT_HOSTS?: string;
}

/** Env as seen by the default (non-API) handler: the OAuth provider injects its helpers. */
export type HandlerEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

/** Identity of the authenticated user, stored with the OAuth grant and available to tools via getMcpAuthContext(). */
export type Props = {
  sub: string;
  email: string;
  name?: string;
};

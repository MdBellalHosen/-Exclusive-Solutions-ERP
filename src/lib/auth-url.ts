/**
 * Works out the app's public URL for login cookies and origin checks.
 *
 * - Locally and on the VPS: BETTER_AUTH_URL.
 * - On Vercel production: the project's production domain, unless BETTER_AUTH_URL is set.
 * - On Vercel previews: that deployment's own URL.
 */
export type AuthUrls = { baseURL?: string; trustedOrigins: string[] };

type Env = Record<string, string | undefined>;

function https(host: string | undefined): string | undefined {
  return host ? `https://${host}` : undefined;
}

export function resolveAuthUrls(env: Env): AuthUrls {
  const explicit = env.BETTER_AUTH_URL?.trim().replace(/\/+$/, "") || undefined;
  const production =
    env.VERCEL_ENV === "production" ? https(env.VERCEL_PROJECT_PRODUCTION_URL) : undefined;
  const deployment = https(env.VERCEL_URL);
  const branch = https(env.VERCEL_BRANCH_URL);

  const origins = [explicit, production, deployment, branch].filter(
    (origin): origin is string => Boolean(origin),
  );

  return {
    baseURL: explicit ?? production ?? deployment,
    trustedOrigins: [...new Set(origins)],
  };
}

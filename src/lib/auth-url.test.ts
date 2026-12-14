import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAuthUrls } from "./auth-url.ts";

test("local development and the VPS use BETTER_AUTH_URL", () => {
  assert.deepEqual(resolveAuthUrls({ BETTER_AUTH_URL: "http://localhost:3000/" }), {
    baseURL: "http://localhost:3000",
    trustedOrigins: ["http://localhost:3000"],
  });
});

test("Vercel production uses the production domain and trusts the deployment URL", () => {
  assert.deepEqual(
    resolveAuthUrls({
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "exclusive-erp.vercel.app",
      VERCEL_URL: "exclusive-erp-abc123.vercel.app",
    }),
    {
      baseURL: "https://exclusive-erp.vercel.app",
      trustedOrigins: ["https://exclusive-erp.vercel.app", "https://exclusive-erp-abc123.vercel.app"],
    },
  );
});

test("an explicit BETTER_AUTH_URL wins on Vercel, e.g. a custom domain", () => {
  const urls = resolveAuthUrls({
    BETTER_AUTH_URL: "https://erp.exclusivesolutionsltd.com",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "exclusive-erp.vercel.app",
  });
  assert.equal(urls.baseURL, "https://erp.exclusivesolutionsltd.com");
  assert.ok(urls.trustedOrigins.includes("https://exclusive-erp.vercel.app"));
});

test("Vercel previews use their own URL and branch URL", () => {
  assert.deepEqual(
    resolveAuthUrls({
      VERCEL_ENV: "preview",
      VERCEL_PROJECT_PRODUCTION_URL: "exclusive-erp.vercel.app",
      VERCEL_URL: "exclusive-erp-git-feat-x-abc.vercel.app",
      VERCEL_BRANCH_URL: "exclusive-erp-git-feat-x.vercel.app",
    }),
    {
      baseURL: "https://exclusive-erp-git-feat-x-abc.vercel.app",
      trustedOrigins: [
        "https://exclusive-erp-git-feat-x-abc.vercel.app",
        "https://exclusive-erp-git-feat-x.vercel.app",
      ],
    },
  );
});

test("with nothing set, Better Auth falls back to the request's own URL", () => {
  assert.deepEqual(resolveAuthUrls({}), { baseURL: undefined, trustedOrigins: [] });
});

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { resolveAuthUrls } from "@/lib/auth-url";
import { prisma } from "@/lib/db";

const APP_NAME = "Exclusive Solutions ERP";
const { baseURL, trustedOrigins } = resolveAuthUrls(process.env);

/**
 * Server-side auth (Better Auth). Users sign in with email and password, plus an
 * authenticator-app code once 2FA is on. There is no public sign-up: an Admin
 * creates users (for now with `npm run create-user`).
 */
export const auth = betterAuth({
  appName: APP_NAME,
  baseURL,
  trustedOrigins,
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // "Account" is the chart of accounts, so login accounts live in AuthAccount.
  account: { modelName: "authAccount" },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 10,
  },
  // Login rate limiting (PRD "Security"), kept in the database so it holds across server instances.
  rateLimit: {
    enabled: process.env.NODE_ENV === "production",
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/two-factor/*": { window: 60, max: 5 },
    },
  },
  session: {
    // Sliding 30-minute idle timeout (PRD): each request after 5 minutes extends it.
    expiresIn: 60 * 30,
    updateAge: 60 * 5,
  },
  databaseHooks: {
    session: {
      create: {
        // Deactivated users cannot start a session.
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { active: true },
          });
          if (!user?.active) return false;
          return { data: session };
        },
      },
    },
  },
  // nextCookies() must stay last so cookies set by server actions reach the browser.
  plugins: [twoFactor({ issuer: APP_NAME }), nextCookies()],
});

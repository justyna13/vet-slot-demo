import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { twoFactor } from "better-auth/plugins";

import { getServerEnv } from "../../lib/env";
import { writeAudit } from "../audit";
import { prisma } from "../db/prisma";
import { logger, serializeError } from "../logger";
import { createAuthEmail, sendEmail } from "../email/sender";
import { isBanActive } from "./ban";
import { DEMO_LOCKED_AUTH_PATHS, isDemoMode, isDemoUser } from "./demo";
import { claimUnverifiedAccount, ensureClientProfile } from "./profiles";

const env = getServerEnv();
const baseURL = env.BETTER_AUTH_URL ?? "http://localhost:3000";
const trustedOrigins = [new URL(baseURL).origin];
const hasGoogleCredentials =
  Boolean(env.GOOGLE_CLIENT_ID) && Boolean(env.GOOGLE_CLIENT_SECRET);

/**
 * Endpoints that create a session only after a second factor was proven.
 * Sessions created anywhere else (password sign-in without 2FA, Google
 * callback, 2FA disable) are marked as not two-factor verified, so
 * `requireStaff()` can deny them even though Better Auth does not ask for
 * a second factor on social sign-in.
 */
const TWO_FACTOR_VERIFIED_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/two-factor/verify-otp",
]);

/**
 * Better Auth's internal errors go to pino instead of the console (NFR-8):
 * its arguments include raw Prisma errors, whose messages quote the query
 * (session tokens, e-mails). Errors keep only their codes; other objects
 * are left out.
 */
const authLogger = {
  level: "warn",
  log: (
    level: "debug" | "info" | "warn" | "error",
    message: string,
    ...args: unknown[]
  ) => {
    const details = args.map((arg) =>
      arg instanceof Error
        ? serializeError(arg)
        : typeof arg === "object" && arg !== null
          ? "[object]"
          : arg,
    );
    logger[level]({ source: "better-auth", details }, message);
  },
} as const;

export const authOptions = {
  appName: "VetSlot",
  logger: authLogger,
  baseURL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "client",
        input: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 5,
    additionalFields: {
      twoFactorVerified: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        ...createAuthEmail("resetPassword", url),
      });
    },
    // Receiving the reset link proves ownership of the mailbox, which also
    // activates accounts created by reception without a password (plan 7.9).
    onPasswordReset: async ({ user }) => {
      if (!user.emailVerified) {
        await prisma.user.update({
          where: { id: user.id },
          data: { emailVerified: true },
        });
      }
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendEmail({
        to: user.email,
        ...createAuthEmail("verifyEmail", url),
      });
    },
  },
  ...(hasGoogleCredentials
    ? {
        socialProviders: {
          google: {
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
          },
        },
      }
    : {}),
  account: {
    accountLinking: {
      enabled: true,
      // No trusted providers: Google is linked only when it reports the
      // e-mail as verified (plan 9.1). Local verification is not required,
      // so a staff-created, not yet activated account can be claimed with
      // Google (plan 7.9); see `claimUnverifiedAccount` for the safeguard.
      requireLocalEmailVerified: false,
    },
  },
  databaseHooks: {
    account: {
      create: {
        after: async (account) => {
          await claimUnverifiedAccount(account.userId, account.providerId);
        },
      },
    },
    user: {
      create: {
        // Every self-registered (email or Google) account is a client.
        before: async (user) => ({ data: { ...user, role: "client" } }),
        after: async (user) => {
          await ensureClientProfile(user.id);
        },
      },
    },
    session: {
      create: {
        before: async (session, context) => {
          // A banned account gets no session on any path (password, Google,
          // two-factor verification), like the Better Auth admin plugin.
          if (await isBanActive(session.userId)) {
            throw APIError.from("FORBIDDEN", {
              message: "This account is blocked.",
              code: "BANNED_USER",
            });
          }
          return {
            data: {
              ...session,
              twoFactorVerified: TWO_FACTOR_VERIFIED_PATHS.has(
                context?.path ?? "",
              ),
            },
          };
        },
        after: async (session, context) => {
          await writeAudit(prisma, {
            actorId: session.userId,
            action: "auth.session_created",
            entity: "session",
            entityId: session.id,
            ip: session.ipAddress ?? null,
            userAgent: session.userAgent ?? null,
            metadata: { via: context?.path ?? "server" },
          });
        },
      },
    },
  },
  hooks: {
    // Demo accounts are shared by every visitor (see DEMO_LOCKED_AUTH_PATHS).
    before: createAuthMiddleware(async (ctx) => {
      if (!isDemoMode() || !DEMO_LOCKED_AUTH_PATHS.has(ctx.path)) return;
      const session = await getSessionFromCtx(ctx);
      if (session && isDemoUser(session.user.id)) {
        throw APIError.from("FORBIDDEN", {
          message: "Not available in the demo.",
          code: "DEMO_RESTRICTED",
        });
      }
    }),
  },
  rateLimit: {
    enabled: env.NODE_ENV !== "development",
    storage: "database",
    window: 60,
    max: 30,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 5 },
      "/request-password-reset": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
      "/send-verification-email": { window: 60, max: 3 },
      "/two-factor/verify-totp": { window: 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 60, max: 5 },
    },
  },
  advanced: {
    useSecureCookies: env.NODE_ENV === "production",
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
    },
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for"],
    },
  },
  plugins: [
    twoFactor({
      issuer: "VetSlot",
      // Only skips the password prompt for accounts that have no password
      // (Google-only staff); password accounts must still confirm it.
      allowPasswordless: true,
    }),
    nextCookies(),
  ],
} satisfies BetterAuthOptions;

export const auth = betterAuth(authOptions);

export type Auth = typeof auth;

import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    DATABASE_URL: optionalUrl,
    DIRECT_URL: optionalUrl,
    BETTER_AUTH_SECRET: z.preprocess(
      emptyToUndefined,
      z.string().min(32).optional(),
    ),
    BETTER_AUTH_URL: optionalUrl,
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    EMAIL_FROM: z.preprocess(emptyToUndefined, z.string().email().optional()),
    SMTP_URL: optionalUrl,
    EMAIL_PROVIDER_API_KEY: optionalString,
    CRON_SECRET: optionalString,
    DEMO_MODE: z.enum(["true", "false"]).default("false"),
    DEMO_RESET_SECRET: optionalString,
    NEXT_PUBLIC_DEFAULT_LOCALE: z.enum(["pl", "en"]).default("pl"),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== "test" && !env.BETTER_AUTH_SECRET) {
      context.addIssue({
        code: "custom",
        path: ["BETTER_AUTH_SECRET"],
        message: "Required outside test environments.",
      });
    }
  });

export function getServerEnv(
  source: Record<string, string | undefined> = process.env,
) {
  const result = serverEnvSchema.safeParse(source);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  return result.data;
}

export { serverEnvSchema };

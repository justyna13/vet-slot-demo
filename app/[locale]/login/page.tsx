import { getTranslations } from "next-intl/server";

import { AuthForm } from "@/components/auth/auth-form";
import { isDemoMode } from "@/server/auth/demo";

import { signInAsDemo } from "./actions";

type LoginPageProps = {
  searchParams: Promise<{ next?: string }>;
};

function safeNext(value: string | undefined) {
  return value && value.startsWith("/") && !value.startsWith("//")
    ? value
    : undefined;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { next } = await searchParams;
  const t = await getTranslations("auth");
  const demo = isDemoMode();

  return (
    <AuthForm
      googleEnabled={Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      )}
      mode="login"
      next={safeNext(next)}
    >
      {demo && (
        <section
          aria-labelledby="demo-title"
          className="space-y-3 border-t pt-4"
        >
          <h2 className="text-sm font-semibold" id="demo-title">
            {t("demoTitle")}
          </h2>
          <form action={signInAsDemo} className="grid gap-2 sm:grid-cols-3">
            {(["client", "reception", "admin"] as const).map((role) => (
              <button
                className="hover:bg-accent rounded-md border px-3 py-2 text-sm font-medium"
                key={role}
                name="role"
                type="submit"
                value={role}
              >
                {t(
                  role === "client"
                    ? "demoClient"
                    : role === "reception"
                      ? "demoReception"
                      : "demoAdmin",
                )}
              </button>
            ))}
          </form>
        </section>
      )}
    </AuthForm>
  );
}

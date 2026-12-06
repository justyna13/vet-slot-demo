import { AuthForm } from "@/components/auth/auth-form";
import { DemoSignIn } from "@/components/auth/demo-sign-in";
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
  const demo = isDemoMode();

  return (
    <AuthForm
      googleEnabled={Boolean(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
      )}
      mode="login"
      next={safeNext(next)}
    >
      {demo && <DemoSignIn next={safeNext(next)} signIn={signInAsDemo} />}
    </AuthForm>
  );
}

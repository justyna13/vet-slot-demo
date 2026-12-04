import { AuthForm } from "@/components/auth/auth-form";

type ResetPasswordPageProps = {
  searchParams: Promise<{ token?: string; error?: string }>;
};

// Better Auth redirects here with `?token=` (or `?error=INVALID_TOKEN`).
export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const { token, error } = await searchParams;

  return (
    <AuthForm
      mode="reset"
      token={token}
      tokenError={Boolean(error) || !token}
    />
  );
}

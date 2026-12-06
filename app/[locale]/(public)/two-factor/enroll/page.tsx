import { AuthForm } from "@/components/auth/auth-form";
import { getLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { getRequestSession } from "@/lib/auth-server";

export default async function EnrollTwoFactorPage() {
  const session = await getRequestSession();

  if (!session) {
    redirect({ href: "/login", locale: await getLocale() });
  }

  return <AuthForm mode="enroll" />;
}

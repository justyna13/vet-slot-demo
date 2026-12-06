"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";

import { Link, useRouter } from "@/i18n/navigation";
import { authClient } from "@/lib/auth-client";

type AuthMode =
  "login" | "register" | "forgot" | "reset" | "verify" | "twoFactor" | "enroll";

type AuthFormProps = {
  mode: AuthMode;
  token?: string;
  tokenError?: boolean;
  googleEnabled?: boolean;
  next?: string;
  children?: ReactNode;
};

const inputClassName =
  "w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

export function AuthForm({
  mode,
  token,
  tokenError,
  googleEnabled,
  next,
  children,
}: AuthFormProps) {
  const t = useTranslations("auth");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(tokenError ? t("invalidToken") : "");
  const [totpURI, setTotpURI] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [useBackupCode, setUseBackupCode] = useState(false);

  // Better Auth messages are English; show the translated text for known codes.
  const errorMessage = (authError: { code?: string; status?: number }) => {
    const code = authError.status === 429 ? "RATE_LIMITED" : authError.code;
    return code && tErrors.has(code) ? tErrors(code) : t("errorGeneric");
  };

  const clearFeedback = () => {
    setMessage("");
    setError("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();
    setBusy(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");

    try {
      if (mode === "login") {
        const result = await authClient.signIn.email({ email, password });

        if (result.error) {
          setError(errorMessage(result.error));
        } else if ("twoFactorRedirect" in result.data) {
          router.push("/two-factor");
        } else if (
          result.data.user.role === "reception" ||
          result.data.user.role === "admin"
        ) {
          router.push(
            result.data.user.twoFactorEnabled
              ? (next ?? "/staff")
              : "/two-factor/enroll",
          );
        } else {
          router.push(next ?? "/");
        }
      } else if (mode === "register") {
        const result = await authClient.signUp.email({
          name: String(formData.get("name") ?? ""),
          email,
          password,
          callbackURL: "/",
        });

        if (result.error) {
          setError(errorMessage(result.error));
        } else {
          setMessage(t("registrationSent"));
        }
      } else if (mode === "forgot") {
        const result = await authClient.requestPasswordReset({
          email,
          redirectTo: "/reset-password",
        });

        if (result.error) {
          setError(errorMessage(result.error));
        } else {
          setMessage(t("resetLinkSent"));
        }
      } else if (mode === "reset") {
        const result = await authClient.resetPassword({
          newPassword: password,
          token: token ?? "",
        });

        if (result.error) {
          setError(errorMessage(result.error));
        } else {
          setMessage(t("passwordUpdated"));
        }
      } else if (mode === "verify") {
        const result = await authClient.sendVerificationEmail({
          email,
          callbackURL: "/",
        });

        if (result.error) {
          setError(errorMessage(result.error));
        } else {
          setMessage(t("verificationSent"));
        }
      } else if (mode === "twoFactor") {
        const code = String(formData.get("code") ?? "");
        const result = useBackupCode
          ? await authClient.twoFactor.verifyBackupCode({ code })
          : await authClient.twoFactor.verifyTotp({ code });

        if (result.error) {
          setError(errorMessage(result.error));
        } else {
          // Two-factor sign-in is required for staff only.
          const role = result.data?.user?.role;
          router.push(role === "client" ? "/account" : "/staff");
        }
      } else if (mode === "enroll") {
        if (!totpURI) {
          const result = await authClient.twoFactor.enable({
            issuer: "VetSlot",
            method: "totp",
            ...(password ? { password } : {}),
          });

          if (result.error) {
            setError(errorMessage(result.error));
          } else if (result.data.method === "totp") {
            setTotpURI(result.data.totpURI);
            setBackupCodes(result.data.backupCodes);
          } else {
            setError(t("errorGeneric"));
          }
        } else {
          const code = String(formData.get("code") ?? "");
          const result = await authClient.twoFactor.verifyTotp({ code });

          if (result.error) {
            setError(errorMessage(result.error));
          } else {
            setMessage(t("twoFactorEnabled"));
            router.push("/staff");
          }
        }
      }
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<AuthMode, string> = {
    login: t("loginTitle"),
    register: t("registerTitle"),
    forgot: t("forgotTitle"),
    reset: t("resetTitle"),
    verify: t("verifyTitle"),
    twoFactor: t("twoFactorTitle"),
    enroll: t("enrollTitle"),
  };

  const renderEmail = () => (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{t("emailLabel")}</span>
      <input
        autoComplete="email"
        className={inputClassName}
        name="email"
        required
        type="email"
      />
    </label>
  );

  const renderPassword = (confirmation = false) => (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">
        {confirmation ? t("newPasswordLabel") : t("passwordLabel")}
      </span>
      <input
        autoComplete={mode === "login" ? "current-password" : "new-password"}
        className={inputClassName}
        minLength={10}
        name="password"
        required
        type="password"
      />
      {confirmation && (
        <span className="text-muted-foreground text-xs">
          {t("passwordHint")}
        </span>
      )}
    </label>
  );

  let fields: ReactNode;

  if (mode === "login") {
    fields = (
      <>
        {renderEmail()}
        {renderPassword()}
      </>
    );
  } else if (mode === "register") {
    fields = (
      <>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{t("nameLabel")}</span>
          <input
            autoComplete="name"
            className={inputClassName}
            name="name"
            required
          />
        </label>
        {renderEmail()}
        {renderPassword(true)}
        <label className="flex items-start gap-2 text-sm">
          <input
            className="mt-1"
            name="privacyConsent"
            required
            type="checkbox"
          />
          <span>
            {t.rich("privacyConsent", {
              link: (chunks) => (
                <Link className="text-primary underline" href="/privacy">
                  {chunks}
                </Link>
              ),
            })}
          </span>
        </label>
      </>
    );
  } else if (mode === "forgot" || mode === "verify") {
    fields = renderEmail();
  } else if (mode === "reset") {
    fields = renderPassword(true);
  } else if (mode === "twoFactor" || (mode === "enroll" && totpURI)) {
    fields = (
      <>
        {mode === "enroll" && (
          <div className="bg-muted space-y-3 rounded-md border p-3 text-sm">
            <p>{t("authenticatorInstructions")}</p>
            <p>
              {t("manualSecretLabel")}{" "}
              <code className="font-mono break-all select-all">
                {new URL(totpURI).searchParams.get("secret")}
              </code>
            </p>
            <a className="break-all underline" href={totpURI}>
              {t("openInAuthenticator")}
            </a>
            {backupCodes.length > 0 && (
              <div>
                <p className="font-medium">{t("backupCodesLabel")}</p>
                <ul className="mt-1 grid grid-cols-2 gap-1 font-mono">
                  {backupCodes.map((code) => (
                    <li key={code}>{code}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {useBackupCode ? (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{t("backupCodeLabel")}</span>
            <input
              autoComplete="off"
              className={inputClassName}
              name="code"
              required
            />
          </label>
        ) : (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{t("codeLabel")}</span>
            <input
              autoComplete="one-time-code"
              className={inputClassName}
              inputMode="numeric"
              maxLength={6}
              minLength={6}
              name="code"
              pattern="[0-9]{6}"
              required
            />
          </label>
        )}
        {mode === "twoFactor" && (
          <button
            className="text-primary text-sm underline"
            onClick={() => setUseBackupCode((value) => !value)}
            type="button"
          >
            {useBackupCode ? t("useAuthenticatorCode") : t("useBackupCode")}
          </button>
        )}
      </>
    );
  } else if (mode === "enroll") {
    fields = (
      <>
        <p className="text-muted-foreground text-sm">{t("enrollHelp")}</p>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{t("passwordLabel")}</span>
          <input
            autoComplete="current-password"
            className={inputClassName}
            name="password"
            type="password"
          />
          <span className="text-muted-foreground text-xs">
            {t("enrollPasswordHint")}
          </span>
        </label>
      </>
    );
  } else {
    fields = null;
  }

  const submitLabels: Record<AuthMode, string> = {
    login: t("signIn"),
    register: t("createAccount"),
    forgot: t("sendResetLink"),
    reset: t("savePassword"),
    verify: t("sendVerification"),
    twoFactor: t("verifyCode"),
    enroll: totpURI ? t("verifyCode") : t("setupTwoFactor"),
  };

  const onGoogleSignIn = async () => {
    clearFeedback();
    setBusy(true);

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: "/",
      });

      if (result.error) {
        setError(errorMessage(result.error));
      }
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-lg items-center px-6 py-12 sm:py-16">
      <section className="bg-card w-full space-y-6 rounded-xl border p-6 shadow-sm sm:p-8">
        <div className="space-y-2">
          <p className="text-primary text-sm font-semibold">VetSlot</p>
          <h1 className="text-2xl font-semibold tracking-tight">
            {titles[mode]}
          </h1>
        </div>

        {message && (
          <p
            className="border-primary/30 bg-secondary rounded-md border p-3 text-sm"
            role="status"
          >
            {message}
          </p>
        )}
        {error && (
          <p
            className="border-destructive/40 bg-destructive/10 text-destructive rounded-md border p-3 text-sm"
            role="alert"
          >
            {error}
          </p>
        )}

        <form className="space-y-4" onSubmit={submit}>
          {fields}
          <button
            className="bg-primary text-primary-foreground w-full rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
            disabled={busy}
            type="submit"
          >
            {busy ? t("working") : submitLabels[mode]}
          </button>
        </form>

        {mode === "login" && googleEnabled && (
          <button
            className="hover:bg-accent w-full rounded-md border px-4 py-2 text-sm font-medium disabled:opacity-50"
            disabled={busy}
            onClick={onGoogleSignIn}
            type="button"
          >
            {t("continueWithGoogle")}
          </button>
        )}

        {children}

        <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {mode === "login" && (
            <>
              <Link className="text-primary underline" href="/register">
                {t("registerLink")}
              </Link>
              <Link className="text-primary underline" href="/forgot-password">
                {t("forgotLink")}
              </Link>
            </>
          )}
          {(mode === "register" ||
            mode === "forgot" ||
            mode === "reset" ||
            mode === "verify" ||
            mode === "twoFactor") && (
            <Link className="text-primary underline" href="/login">
              {t("loginLink")}
            </Link>
          )}
        </nav>
      </section>
    </div>
  );
}

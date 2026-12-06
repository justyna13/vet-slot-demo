import { useTranslations } from "next-intl";
import { useCallback } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import { ApiClientError } from "./api-client";

/** The parts of a Zod 4 issue the messages need. */
export type ValidationIssue = {
  code: string;
  input?: unknown;
  origin?: string;
  format?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
};

type Translate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** Maps a Zod issue to a `validation.*` message (plan section 10). */
export function validationMessage(
  tValidation: Translate,
  issue: ValidationIssue,
) {
  const min = Number(issue.minimum);
  const max = Number(issue.maximum);

  switch (issue.code) {
    case "invalid_type":
      return issue.input === undefined || issue.input === null
        ? tValidation("required")
        : tValidation("invalid");
    case "too_small":
      if (issue.origin === "string") {
        return min <= 1
          ? tValidation("required")
          : tValidation("tooShort", { min });
      }
      if (issue.origin === "array" || issue.origin === "set") {
        return tValidation("required");
      }
      return Number.isFinite(min)
        ? tValidation("tooSmall", { min })
        : tValidation("invalid");
    case "too_big":
      if (issue.origin === "string") return tValidation("tooLong", { max });
      return Number.isFinite(max)
        ? tValidation("tooBig", { max })
        : tValidation("invalid");
    case "invalid_value":
      return issue.input === "" || issue.input === undefined
        ? tValidation("required")
        : tValidation("invalid");
    case "invalid_format":
      return issue.format === "email"
        ? tValidation("email")
        : tValidation("invalid");
    default:
      return tValidation("invalid");
  }
}

/** Zod `error` option for forms: every message comes from `validation.*`. */
export function useZodErrorMap() {
  const tValidation = useTranslations("validation") as unknown as Translate;
  return useCallback(
    (issue: ValidationIssue) => validationMessage(tValidation, issue),
    [tValidation],
  );
}

/**
 * Message for any error thrown by `api.*`: `errors.<reason>` when the
 * response names an actionable reason, otherwise `errors.<CODE>`.
 */
export function useApiErrorMessage() {
  const tErrors = useTranslations("errors") as unknown as Translate & {
    has: (key: string) => boolean;
  };

  return useCallback(
    (error: unknown) => {
      if (!(error instanceof ApiClientError)) return tErrors("UNKNOWN");
      if (error.reason && tErrors.has(error.reason))
        return tErrors(error.reason);
      return tErrors(error.code);
    },
    [tErrors],
  );
}

/**
 * Puts the field issues of a `400 VALIDATION_ERROR` on the form fields.
 * Returns true when at least one issue matched a field, so the caller can
 * skip the general error message.
 */
export function useApplyApiValidationErrors() {
  const tValidation = useTranslations("validation") as unknown as Translate;

  return useCallback(
    <T extends FieldValues>(
      error: unknown,
      setError: UseFormSetError<T>,
      fields: readonly Path<T>[],
    ) => {
      if (!(error instanceof ApiClientError)) return false;
      let matched = false;
      for (const issue of error.issues) {
        if ((fields as readonly string[]).includes(issue.path)) {
          setError(issue.path as Path<T>, {
            type: "server",
            message: validationMessage(tValidation, { code: issue.code }),
          });
          matched = true;
        }
      }
      return matched;
    },
    [tValidation],
  );
}

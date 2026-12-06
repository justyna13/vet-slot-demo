"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldValues, type UseFormProps } from "react-hook-form";
import type { z } from "zod";

import { useZodErrorMap } from "./i18n-errors";

/**
 * react-hook-form with a shared Zod schema (plan section 2) and messages
 * translated from `validation.*`, so client checks match the API's.
 */
export function useZodForm<TSchema extends z.ZodType<FieldValues, FieldValues>>(
  schema: TSchema,
  props?: Omit<
    UseFormProps<z.input<TSchema>, unknown, z.output<TSchema>>,
    "resolver"
  >,
) {
  const errorMap = useZodErrorMap();

  return useForm<z.input<TSchema>, unknown, z.output<TSchema>>({
    mode: "onTouched",
    ...props,
    resolver: zodResolver(schema, { error: errorMap }),
  });
}

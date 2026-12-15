import { ApiClientError, toClientError } from "./api-client";

/**
 * Orval mutator: every generated function in `lib/api/client.ts` calls this.
 * Lives outside `lib/api/`, which `pnpm codegen` wipes (`clean: true`).
 * Same contract as `api` in `lib/api-client.ts`: resolves with the parsed
 * body, throws `ApiClientError` on a non-2xx response or a network failure,
 * and rethrows aborts untouched.
 */
export async function customFetch<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");

  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiClientError(0, "NETWORK_ERROR", "Network request failed.");
  }

  if (!response.ok) {
    throw await toClientError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

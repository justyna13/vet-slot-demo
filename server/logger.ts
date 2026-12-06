import { randomUUID } from "node:crypto";
import pino from "pino";

/** Personal data keys, removed at the top level and one level down. */
const PERSONAL_KEYS = [
  "email",
  "firstName",
  "lastName",
  "name",
  "password",
  "phone",
  "reason",
  "staffNote",
  "token",
];

const MAX_CAUSE_DEPTH = 5;

function isPrismaError(error: Error) {
  return (
    error.name.startsWith("PrismaClient") || error.name === "DriverAdapterError"
  );
}

/**
 * Error serializer for `{ err }` (NFR-8: no personal data in logs). Prisma
 * error messages and stacks quote the query arguments (e-mails, names) even
 * with `errorFormat: "minimal"`, and `redact` only matches object keys, so
 * for Prisma errors only the codes are kept. Causes are serialized the same
 * way (Better Auth wraps database errors in its own).
 */
export function serializeError(error: unknown, depth = 0): unknown {
  if (!(error instanceof Error)) return error;

  const { code, meta } = error as Error & {
    code?: unknown;
    meta?: {
      driverAdapterError?: { cause?: { kind?: unknown; code?: unknown } };
    };
  };
  if (isPrismaError(error)) {
    const adapterCause = meta?.driverAdapterError?.cause;
    return {
      type: error.name,
      code,
      kind: adapterCause?.kind,
      sqlState: adapterCause?.code,
    };
  }

  return {
    type: error.name,
    message: error.message,
    stack: error.stack,
    ...(code === undefined ? {} : { code }),
    ...(error.cause !== undefined && depth < MAX_CAUSE_DEPTH
      ? { cause: serializeError(error.cause, depth + 1) }
      : {}),
  };
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "vet-slot" },
  timestamp: pino.stdTimeFunctions.isoTime,
  serializers: { err: (error: unknown) => serializeError(error) },
  redact: {
    paths: [
      "authorization",
      "cookie",
      ...PERSONAL_KEYS,
      ...PERSONAL_KEYS.map((key) => `*.${key}`),
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    remove: true,
  },
});

const REQUEST_ID = /^[\w-]{1,64}$/;

/**
 * The request id for logs and the `x-request-id` response header: the
 * incoming header when it is a plain token (set by a proxy or the client),
 * otherwise a new UUID. Anything else is ignored, so it cannot inject text
 * into logs.
 */
export function requestIdFrom(headers: Headers) {
  const incoming = headers.get("x-request-id");
  return incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

export function createRequestLogger(requestId: string = randomUUID()) {
  return logger.child({ requestId });
}

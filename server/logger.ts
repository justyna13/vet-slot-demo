import { randomUUID } from "node:crypto";
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: "vet-slot" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "authorization",
      "cookie",
      "email",
      "firstName",
      "lastName",
      "name",
      "password",
      "phone",
      "reason",
      "staffNote",
      "token",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    remove: true,
  },
});

export function createRequestLogger(requestId = randomUUID()) {
  return logger.child({ requestId });
}

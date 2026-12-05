import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { GET as docsRoute } from "../../app/api/docs/route";
import { endpoint } from "../../server/api/endpoint";
import { getClinic, listVisitTypes } from "../../server/api/endpoints/public";
import { errorCodesOf } from "../../server/api/openapi";
import { allEndpoints } from "../../server/api/registry";
import { prisma } from "../../server/db/prisma";
import { call, signedInAs } from "./api-client";

afterAll(async () => {
  await prisma.$disconnect();
});

async function routeFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return routeFiles(full);
      return Promise.resolve(entry.name === "route.ts" ? [full] : []);
    }),
  );
  return nested.flat();
}

describe("endpoint registry and OpenAPI", () => {
  it("documents exactly the route handlers that exist", async () => {
    const root = path.join(process.cwd(), "app/api/v1");
    const fromFiles: string[] = [];
    for (const file of await routeFiles(root)) {
      const source = await readFile(file, "utf8");
      const routePath = path
        .relative(root, path.dirname(file))
        .split(path.sep)
        .map((segment) => segment.replace(/^\[(\w+)\]$/, "{$1}"))
        .join("/");
      for (const [, method] of source.matchAll(
        /export const (GET|POST|PATCH|DELETE|PUT)\b/g,
      )) {
        fromFiles.push(`${method} /${routePath}`);
      }
    }
    const fromRegistry = allEndpoints.map(
      (e) => `${e.definition.method} ${e.definition.path}`,
    );

    expect(new Set(fromRegistry).size).toBe(fromRegistry.length);
    expect(fromFiles.sort()).toEqual(fromRegistry.sort());
  });

  it("serves an OpenAPI 3.1 document with every endpoint and its errors", async () => {
    const response = docsRoute();
    expect(response.status).toBe(200);
    const doc = await response.json();
    expect(doc.openapi).toBe("3.1.0");

    for (const e of allEndpoints) {
      const operation =
        doc.paths[`/api/v1${e.definition.path}`]?.[
          e.definition.method.toLowerCase()
        ];
      expect(
        operation,
        `${e.definition.method} ${e.definition.path}`,
      ).toBeDefined();
      expect(operation.summary).toBeTruthy();
      const documented = Object.values(operation.responses)
        .map((r) => (r as { description: string }).description)
        .join(" | ");
      for (const code of errorCodesOf(e)) expect(documented).toContain(code);
    }
  });
});

describe("response schemas", () => {
  const leaky = endpoint({
    method: "GET",
    path: "/test/leaky",
    summary: "test",
    tag: "Test",
    auth: "public",
    response: z.object({ id: z.string() }),
    handler: async () => ({ id: "x", secret: "staff only" }),
  });
  const broken = endpoint({
    method: "GET",
    path: "/test/broken",
    summary: "test",
    tag: "Test",
    auth: "public",
    response: z.object({ id: z.string() }),
    handler: async () => ({ id: 42 }),
  });

  it("strips fields that are not in the response schema", async () => {
    expect(await call(leaky)).toMatchObject({ status: 200, body: { id: "x" } });
    expect((await call(leaky)).body).not.toHaveProperty("secret");
  });

  it("reports a response that breaks its schema as a server error", async () => {
    expect(await call(broken)).toMatchObject({
      status: 500,
      body: { error: { code: "INTERNAL" } },
    });
  });
});

describe("public endpoints", () => {
  it("GET /clinic returns the name, zone and opening hours", async () => {
    const { status, body } = await call(getClinic);
    expect(status).toBe(200);
    expect(body).toEqual({
      name: "VetSlot Demo Clinic",
      timezone: "Europe/Warsaw",
      openingHours: [1, 2, 3, 4, 5]
        .map((weekday) => ({ weekday, opensAt: "08:00", closesAt: "18:00" }))
        .concat([{ weekday: 6, opensAt: "09:00", closesAt: "14:00" }]),
    });
  });

  it("GET /visit-types lists active visit types without internal fields", async () => {
    const { status, body } = await call(listVisitTypes);
    expect(status).toBe(200);
    expect(body).toHaveLength(8);
    expect(body[0]).toEqual({
      id: expect.any(String),
      code: expect.any(String),
      durationMin: expect.any(Number),
      priceCents: expect.any(Number),
    });
  });

  it("works for signed-in users too", async () => {
    const client = await signedInAs("client");
    expect((await call(getClinic, { as: client })).status).toBe(200);
  });
});

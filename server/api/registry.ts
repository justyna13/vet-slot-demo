/**
 * Every `/api/v1` endpoint, grouped by the file under `server/api/endpoints/`
 * that defines it. The OpenAPI document and the route files
 * (`pnpm api:routes`) are generated from this; a test checks they match.
 */
import type { Endpoint } from "./endpoint";
import * as adminCatalog from "./endpoints/admin-catalog";
import * as adminReports from "./endpoints/admin-reports";
import * as adminUsers from "./endpoints/admin-users";
import * as client from "./endpoints/client";
import * as internal from "./endpoints/internal";
import * as publicEndpoints from "./endpoints/public";
import * as staff from "./endpoints/staff";

export const endpointGroups = {
  public: publicEndpoints,
  client,
  staff,
  "admin-catalog": adminCatalog,
  "admin-users": adminUsers,
  "admin-reports": adminReports,
  internal,
} satisfies Record<string, Record<string, unknown>>;

const isEndpoint = (value: unknown): value is Endpoint =>
  typeof value === "object" &&
  value !== null &&
  "definition" in value &&
  "handle" in value;

export const allEndpoints: Endpoint[] = Object.values(endpointGroups).flatMap(
  (group) =>
    Object.entries(group)
      .filter((entry): entry is [string, Endpoint] => isEndpoint(entry[1]))
      .map(([name, endpoint]) => {
        endpoint.definition.operationId ??= name;
        return endpoint;
      }),
);

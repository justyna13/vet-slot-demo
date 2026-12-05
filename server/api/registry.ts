/**
 * Every `/api/v1` endpoint. The OpenAPI document is generated from this
 * list, and a test checks that it matches the route files exactly.
 */
import type { Endpoint } from "./endpoint";
import * as adminUsers from "./endpoints/admin-users";
import * as publicEndpoints from "./endpoints/public";

export const endpointGroups = {
  public: publicEndpoints,
  adminUsers,
} satisfies Record<string, Record<string, Endpoint>>;

export const allEndpoints: Endpoint[] = Object.values(endpointGroups).flatMap(
  (group) => Object.values(group),
);

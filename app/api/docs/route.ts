import { buildOpenApiDocument } from "@/server/api/openapi";
import { allEndpoints } from "@/server/api/registry";

/** OpenAPI 3.1 document of `/api/v1`, generated from the endpoint registry. */
export function GET() {
  return Response.json(buildOpenApiDocument(allEndpoints));
}

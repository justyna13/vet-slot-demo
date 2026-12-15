import { defineConfig } from "orval";

export default defineConfig({
  api: {
    input: "http://localhost:3000/api/docs",
    output: {
      target: "./lib/api/client.ts",
      schemas: "./lib/api/model",
      client: "fetch",
      override: {
        mutator: { path: "./lib/api-fetcher.ts", name: "customFetch" },
        fetch: { includeHttpResponseReturnType: false },
      },
      clean: true,
    },
    hooks: {
      afterAllFilesWrite: ["prettier --write"],
    },
  },
  apiZod: {
    input: "http://localhost:3000/api/docs",
    output: {
      target: "./lib/api-zod/schemas.ts",
      client: "zod",
      override: {
        zod: {
          generate: {
            param: true,
            query: true,
            header: false,
            body: true,
            response: true,
          },
        },
      },
    },
    hooks: {
      afterAllFilesWrite: ["prettier --write"],
    },
  },
});

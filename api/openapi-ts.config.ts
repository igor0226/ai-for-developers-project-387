import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "generated/@typespec/openapi3/openapi.yaml",
  output: "../frontend/src/generated/api",
});

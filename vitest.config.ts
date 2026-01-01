import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  root: path.resolve(__dirname),
  test: {
    include: ["../../tests/client-codegen/typescript/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: {
      "@m14/ai-client": path.resolve(__dirname, "src"),
    },
  },
});

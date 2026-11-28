import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["bench/acceptance/**/*.acceptance.test.ts"],
    environment: "node",
  },
});

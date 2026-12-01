import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["bench/acceptance/track-d-*.acceptance.test.ts"],
    environment: "node",
  },
});

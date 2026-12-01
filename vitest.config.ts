import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@mundonettech/config/store": path.resolve("config/store.config.ts"),
      "@/components/ui": path.resolve("apps/web/components/ui"),
      "@/lib/utils": path.resolve("apps/web/lib/utils.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/vitest/**/*.test.ts"],
    reporters: ["default"],
    retry: 0,
    setupFiles: ["./tests/vitest/setup.ts"],
    testTimeout: 10_000,
  },
});

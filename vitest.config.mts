import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The shared components' tests (test/*.test.tsx) render them to HTML: they need JSX and the `@/` alias.
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});

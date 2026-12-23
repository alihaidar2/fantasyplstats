import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The FPL data layer, the recap tools, the page calculations and the creator calls are shared
    // with build scripts, the recap workflow, the tests and the Azure
    // Functions in api/, so they must not depend on Next.js, React or the `@/` alias.
    files: ["src/lib/fpl/**", "src/lib/recap/**", "src/lib/stats/**", "src/lib/creators/**", "api/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["next", "next/*", "@next/*", "react", "react/*", "react-dom", "react-dom/*", "server-only"],
              message: "src/lib/fpl, src/lib/recap, src/lib/stats and src/lib/creators must stay framework-free.",
            },
            {
              group: ["@/*"],
              message: "Use relative imports in src/lib/fpl, src/lib/recap, src/lib/stats and src/lib/creators so they work without the Next.js path alias.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", ".data/**", "api/dist/**", "test-results/**", "playwright-report/**", "next-env.d.ts"]),
]);

export default eslintConfig;

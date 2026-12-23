// Bundles the rival analysis API (api/src/) into api/dist/, a complete Azure
// Functions app the deploy workflow hands to Azure:
//
//   index.js      the functions with the parts of src/lib/ they use, as plain JavaScript
//   package.json  points at it and lists @azure/functions, which the deploy
//                 action installs (its own build step has nothing else to do)
//   host.json     copied from api/
//
// Run with `npm run build:api`.

import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = path.join(__dirname, "..");
const out = path.join(root, "api", "dist");

async function main() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  await build({
    entryPoints: [path.join(root, "api", "src", "index.ts")],
    outfile: path.join(out, "index.js"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    external: ["@azure/functions"],
    logLevel: "warning",
  });
  // The version the lockfile installed here, so Azure runs what was tested.
  const functions = JSON.parse(readFileSync(path.join(root, "node_modules/@azure/functions/package.json"), "utf8")) as { version: string };
  const manifest = {
    name: "fantasyplstats-api",
    version: "1.0.0",
    private: true,
    main: "index.js",
    dependencies: { "@azure/functions": functions.version },
  };
  writeFileSync(path.join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  copyFileSync(path.join(root, "api", "host.json"), path.join(out, "host.json"));
  console.log(`Wrote api/dist/ (index.js ${Math.round(statSync(path.join(out, "index.js")).size / 1024)} KB).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

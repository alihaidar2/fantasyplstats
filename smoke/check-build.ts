import { existsSync } from "node:fs";
import { join } from "node:path";
import { managerPath, recapPath } from "../src/lib/site";
import { managerId, OUT, recap } from "./site";

/** Stops with one clear message, rather than a failure per test, when out/ isn't the build from the sample data. */
export default function checkBuild() {
  for (const page of ["/", recapPath(recap.season, recap.gameweek), managerPath(managerId)]) {
    if (!existsSync(join(OUT, page, "index.html"))) {
      throw new Error(`out${page}index.html is missing. Build the site from the sample data first: see smoke/README.md.`);
    }
  }
}

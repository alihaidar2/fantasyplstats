// axe-core (https://github.com/dequelabs/axe-core) on the page as it is now.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import type { AxeResults, RunOptions } from "axe-core";

const source = readFileSync(createRequire(__filename).resolve("axe-core/axe.min.js"), "utf8");

/** WCAG 2.2 A and AA, and axe's own good practice (landmarks, heading order). No rule is switched off; one is narrowed below. */
const OPTIONS: RunOptions = {
  runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
  resultTypes: ["violations"],
};

/**
 * axe wants every visible letter of a control in its name, hidden from screen
 * readers or not. A shirt on the planner's pitch is a button that also draws
 * fixtures, marks and figures (aria-hidden: its name says them in words), and
 * only the player's name is its label. So for this rule alone, the text to
 * find in the name is the text that isn't aria-hidden.
 */
const namedByItsLabel = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const control = document.querySelector(target)!;
    const label = control.cloneNode(true) as Element;
    for (const hidden of label.querySelectorAll("[aria-hidden=true]")) hidden.remove();
    const plain = (text: string | null) => (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    return plain(label.textContent) !== "" && plain(control.getAttribute("aria-label")).includes(plain(label.textContent));
  }, selector);

/** What axe finds wrong, one line for each element: the rule, the element and why. */
export async function axe(page: Page): Promise<string[]> {
  if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(source);
  const { violations } = await page.evaluate(
    (options) => (window as unknown as { axe: { run(root: Document, options: RunOptions): Promise<AxeResults> } }).axe.run(document, options),
    OPTIONS,
  );
  const found = [];
  for (const rule of violations) {
    const nodes = [];
    for (const node of rule.nodes) {
      if (rule.id !== "label-content-name-mismatch" || !(await namedByItsLabel(page, String(node.target[0])))) nodes.push(node);
    }
    found.push({ ...rule, nodes });
  }
  return found.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.target.join(" ")}: ${node.failureSummary?.split("\n").slice(1).join("; ").trim()} ${node.html.slice(0, 160)}`),
  );
}

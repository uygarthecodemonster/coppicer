/*
 * Takes the review screenshots of the static mockups with Playwright.
 *
 * It is a documentation tool, not part of the app, so it does not add a dependency to the workspace.
 * Run it with playwright-core available on NODE_PATH, for example from a scratch folder:
 *
 *   npm install --prefix <scratch> playwright-core
 *   NODE_PATH=<scratch>/node_modules node docs/command-center/mockups/screenshot.cjs
 *
 * Arguments (all optional):
 *   --out <dir>      where the PNG files go (default: screenshots/ beside this file)
 *   --only <prefix>  only directions whose folder name starts with this (for example "b-")
 *   --full           capture the full page height instead of the 1440x900 viewport
 * Environment:
 *   PW_CHROMIUM      path to a Chromium executable, when Playwright's own download is absent
 */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("playwright-core");

const VIEWS = ["overview", "project", "agent"];
// Views that only some directions have. They are captured where the page exists and are not a problem where it does not.
const OPTIONAL_VIEWS = ["queue"];
const THEMES = ["light", "dark"];
const VIEWPORT = { width: 1440, height: 900 };

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] ?? "";
}

async function main() {
  const root = __dirname;
  const out = path.resolve(arg("--out") || path.join(root, "screenshots"));
  const only = arg("--only");
  const fullPage = process.argv.includes("--full");
  const directions = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^[a-z]-/.test(entry.name) && (!only || entry.name.startsWith(only)))
    .map((entry) => entry.name)
    .sort();
  if (directions.length === 0) throw new Error(`No direction folders found in ${root}`);
  fs.mkdirSync(out, { recursive: true });

  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const problems = [];
  try {
    for (const direction of directions) {
      for (const view of [...VIEWS, ...OPTIONAL_VIEWS]) {
        const file = path.join(root, direction, `${view}.html`);
        if (!fs.existsSync(file)) {
          if (!OPTIONAL_VIEWS.includes(view)) problems.push(`${direction}/${view}.html is missing`);
          continue;
        }
        for (const theme of THEMES) {
          const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: theme });
          const page = await context.newPage();
          const label = `${direction}/${view} (${theme})`;
          page.on("pageerror", (error) => problems.push(`${label}: page error: ${error.message}`));
          page.on("console", (message) => { if (message.type() === "error") problems.push(`${label}: console error: ${message.text()}`); });
          page.on("requestfailed", (request) => problems.push(`${label}: request failed: ${request.url()}`));
          page.on("request", (request) => { if (!request.url().startsWith("file:")) problems.push(`${label}: network request: ${request.url()}`); });
          await page.goto(`${pathToFileURL(file).href}?theme=${theme}`);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(150);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          if (overflow > 0) problems.push(`${label}: content is ${overflow}px wider than the viewport`);
          const target = path.join(out, `${direction}-${view}-${theme}.png`);
          await page.screenshot({ path: target, fullPage });
          console.log(`wrote ${path.relative(process.cwd(), target)}`);
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
  }
}

main().catch((error) => { console.error(error); process.exit(1); });

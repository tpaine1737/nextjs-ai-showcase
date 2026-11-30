/**
 * Captures the README screenshots from a running production build using the
 * local Chrome install (playwright-core, no browser download).
 *
 *   PGLITE_DIR=.data/shots npm run seed -- 2000
 *   npm run build && PGLITE_DIR=.data/shots MOCK_LATENCY_MS=1500 npx next start -p 3100
 *   BASE_URL=http://localhost:3100 npx tsx scripts/screenshots.mts
 */
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const OUT = "docs/screenshots";

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2, colorScheme: "light" });
const page = await context.newPage();

// Inbox
await page.goto(`${BASE}/`);
await page.getByRole("link", { name: "Older →" }).waitFor();
await page.screenshot({ path: `${OUT}/inbox.png` });

// Single triage: pending state, then the saved structured result
await page.goto(`${BASE}/new`);
await page.getByRole("button", { name: "Double charge" }).click();
await page.getByRole("button", { name: "Analyze and save" }).click();
await page.getByText("Analyzing message…").waitFor();
await page.screenshot({ path: `${OUT}/triage-pending.png` });
await page.waitForURL(/\/m\/\d+$/);
await page.getByLabel("AI triage result").waitFor();
await page.screenshot({ path: `${OUT}/triage-result.png` });

// Batch: mid-run and finished
await page.goto(`${BASE}/batch`);
await page.getByRole("button", { name: /Load \d+ sample messages/ }).click();
await page.getByRole("button", { name: /Triage \d+ messages/ }).click();
await page.waitForFunction(() => document.querySelectorAll('[aria-label="done"]').length >= 3);
await page.screenshot({ path: `${OUT}/batch-running.png`, fullPage: true });
await page.getByText(/saved, \d+ failed/).waitFor({ timeout: 30_000 });
await page.screenshot({ path: `${OUT}/batch-done.png`, fullPage: true });

await browser.close();
console.log("Screenshots written to", OUT);

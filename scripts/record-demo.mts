// Captures every storyboard shot from the running demo app, hands-free.
//
//   DEMO_BASE_URL=http://localhost:3000 npx tsx scripts/record-demo.mts [outDir]
//
// For each shot it saves a full-page plate (JPEG, 1920px wide at 2× = 3840px) plus the
// positions of the sections the editor zooms into, so the video's camera moves are done in
// post on sharp stills. Recording styles (no scrollbars, no caret) are added from here; the
// app's pages are not changed.
import { chromium, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SHOTS } from "../lib/demo";

const base = process.env.DEMO_BASE_URL ?? "http://localhost:3000";
const out = process.argv[2] ?? "demo-capture";
mkdirSync(out, { recursive: true });

const REC_CSS = `
  ::-webkit-scrollbar { display: none; }
  * { caret-color: transparent !important; scroll-behavior: auto !important; }
  nextjs-portal { display: none !important; }
`;

async function plate(page: Page, name: string, marks: string[]) {
  await page.addStyleTag({ content: REC_CSS });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600); // let charts settle
  const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
  for (const sel of marks) {
    const el = page.locator(sel).first();
    if (await el.count()) { const b = await el.boundingBox(); const sy = await page.evaluate(() => window.scrollY); if (b) boxes[sel] = { x: b.x, y: b.y + sy, w: b.width, h: b.height }; }
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, `${name}.jpg`), fullPage: true, type: "jpeg", quality: 92 });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(boxes, null, 1));
  console.log("captured", name, Object.keys(boxes).length, "marks");
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome" });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();

await page.goto(`${base}/demo`);
const signIn = page.getByRole("button", { name: /Sign in as the demo producer/ });
if (await signIn.count()) { await signIn.click(); await page.waitForURL(/\/demo$/); }

// Resolve each shot's link from the console, so film ids come from the seeded database.
const links = await page.locator("table a").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!));
const MARKS: Record<string, string[]> = {
  A: ["#slate-h", "#profit-h"],
  B: ["#buzz-h", "#lang-h", "#trailer-h"],
  C: ["#cos-h"], D: ["#gap-h"], E: ["#opt-h", "#nr-h"], F: ["#t-h"],
  G: ["#v-h", "#s-h", "#c-h"], H: ["#pick-h"],
};
for (const [i, shot] of SHOTS.entries()) {
  await page.goto(base + links[i].split("#")[0]);
  await plate(page, `shot-${shot.id}`, ["section", ...MARKS[shot.id]].filter((m) => m !== "section"));
  if (shot.id === "G") {
    // The producer confirms the top cause: capture the state after the click too.
    const yes = page.getByRole("button", { name: "Yes" }).first();
    if (await yes.count()) { await yes.click(); await page.waitForLoadState("networkidle"); await plate(page, "shot-G-confirmed", MARKS.G); }
  }
}
await browser.close();

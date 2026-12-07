/**
 * Real-browser E2E on DEVNET: Playwright drives the deployed UI with the app's own burner wallet (generated and kept
 * in the browser's localStorage, as for any visitor; this script never reads or prints its secret key).
 *
 *   npx tsx scripts/e2e-browser.ts [--base https://exitra-lahds-projects.vercel.app] [--headed]
 *
 * Flow: connect burner → "Get devnet SOL + mUSDC" → /plan ($50 at ≤10% until 6 h before close, 24 h market, P 0.5)
 * → "Create market with this seed" → Exit Clock page of the new market → trade panel, "Guard this trade on chain",
 * 10% for the next 1 h: buy $300 (expect refusal by the guard) → buy $50 (expect it lands) → Exit Clock re-renders
 * for the position held. Prints only public data (addresses, signatures, page text). Screenshots go to --shots.
 */
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const base = arg("--base", "https://exitra-lahds-projects.vercel.app").replace(/\/$/, "");
const shots = arg("--shots", "./e2e-shots");
const headed = argv.includes("--headed");
mkdirSync(shots, { recursive: true });

const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sigFrom = (href: string | null) => href?.match(/\/tx\/([1-9A-HJ-NP-Za-km-z]{64,90})/)?.[1] ?? null;

async function balances(wallet: string, market?: string) {
  const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "balances", network: "devnet", wallet, market }) });
  return r.json();
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

async function main() {
  const browser = await chromium.launch({ headless: !headed });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.on("pageerror", (e) => log("PAGE ERROR:", e.message.slice(0, 200)));

  // 1. planner + burner
  await page.goto(`${base}/plan?network=devnet`);
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Devnet burner wallet" }).click();
  await page.locator(".wallet button").first().click(); // open the popover to read the public address
  const wallet = (await page.locator(".wallet-pop .mono").innerText()).trim();
  log("burner (public key):", wallet);
  await page.getByRole("button", { name: "Get devnet SOL + mUSDC" }).click();
  const fundMsg = page.locator(".wallet-pop p.muted").filter({ hasText: /SOL|faucet|mUSDC/ }).last();
  await fundMsg.waitFor({ timeout: 60_000 });
  log("fund:", await fundMsg.innerText());
  let b: any;
  for (let i = 0; i < 40; i++) {
    b = await balances(wallet);
    if (b.sol > 0 && Number(b.usdcRaw) >= 500e6) break;
    await sleep(3000);
  }
  log(`balances: ${b.sol} SOL · ${Number(b.usdcRaw) / 1e6} mUSDC`);
  if (!(Number(b.usdcRaw) >= 500e6)) throw new Error("burner not funded with mUSDC");
  await page.keyboard.press("Escape");
  await page.locator(".wallet button").first().click(); // close the popover

  const fill = async (label: string, v: string) => page.getByLabel(label, { exact: false }).fill(v);
  await fill("Target position (USD)", "50");
  await fill("Max exit loss (%)", "10");
  await fill("Stay exitable until (h before close)", "6");
  await fill("Market length (h)", "24");
  await fill("Seed price (YES)", "0.5");
  await sleep(500);
  const seedLine = (await page.locator("text=Minimum seed").locator("xpath=..").innerText()).replace(/\s+/g, " ");
  log("planner:", seedLine);
  await shot(page, "1-planner");

  const name = `EXITRA browser E2E ${new Date().toISOString().slice(0, 16)}Z`;
  await page.getByLabel("Market question").fill(name);
  await page.getByRole("button", { name: "Create market with this seed" }).click();
  const created = page.locator("p.met, p.unmet").filter({ hasText: /Created and seeded|Failed|rror/ });
  await created.waitFor({ timeout: 120_000 });
  const createdText = await created.innerText();
  log("create:", createdText.replace(/\s+/g, " "));
  if (!/Created and seeded/.test(createdText)) throw new Error("create-market failed");
  const createSig = sigFrom(await created.locator("a", { hasText: "transaction" }).getAttribute("href"));
  const reportHref = await created.locator("a", { hasText: "its risk report" }).getAttribute("href");
  const market = reportHref!.match(/\/m\/([1-9A-HJ-NP-Za-km-z]{32,44})/)![1];
  log("create signature:", createSig, "· market:", market);
  await shot(page, "2-created");

  // 2. Exit Clock page of the new market, trade panel
  await page.goto(`${base}/m/${market}/position?network=devnet&usd=50&limit=0.1`);
  await page.getByRole("heading", { name: /Exit Clock/ }).waitFor();
  await page.getByRole("button", { name: "Preview" }).waitFor({ timeout: 30_000 });
  const panel = page.locator(".card").filter({ has: page.getByRole("button", { name: "Preview" }) });
  await panel.getByLabel("Exitable for at least the next (h)").fill("1");
  await panel.getByRole("checkbox").check();

  async function guardedBuy(usd: string) {
    await panel.getByLabel("mUSDC to spend").fill(usd);
    await panel.getByRole("button", { name: "Preview" }).click();
    const check = panel.locator("p.met, p.unmet").filter({ hasText: "the same check the guard enforces" });
    await check.waitFor({ timeout: 60_000 });
    const checkText = (await check.innerText()).replace(/\s+/g, " ");
    const before = await balances(wallet, market);
    await panel.getByRole("button", { name: /Sign anyway|Sign and send/ }).click();
    const status = panel.locator("p.met, p.unmet").filter({ hasText: /Refused by the guard|Confirmed on devnet|Failed|rror|reject/ }).last();
    await status.waitFor({ timeout: 120_000 });
    await sleep(2500);
    const statusText = (await status.innerText()).replace(/\s+/g, " ");
    const sig = sigFrom(await status.locator("a").first().getAttribute("href").catch(() => null));
    const after = await balances(wallet, market);
    return { checkText, statusText, sig, before, after };
  }

  const refused = await guardedBuy("300");
  log("$300 preview:", refused.checkText);
  log("$300 result:", refused.statusText, "· signature:", refused.sig ?? "none (rejected before landing)");
  log(`$300 balances: mUSDC ${Number(refused.before.usdcRaw) / 1e6} → ${Number(refused.after.usdcRaw) / 1e6} · YES ${Number(refused.before.yesRaw ?? 0) / 1e6} → ${Number(refused.after.yesRaw ?? 0) / 1e6}`);
  await shot(page, "3-refused");

  const accepted = await guardedBuy("50");
  log("$50 preview:", accepted.checkText);
  log("$50 result:", accepted.statusText, "· signature:", accepted.sig);
  log(`$50 balances: mUSDC ${Number(accepted.before.usdcRaw) / 1e6} → ${Number(accepted.after.usdcRaw) / 1e6} · YES ${Number(accepted.before.yesRaw ?? 0) / 1e6} → ${Number(accepted.after.yesRaw ?? 0) / 1e6}`);

  // 3. the Exit Clock re-renders for the position held
  await page.waitForURL(/tokens=/, { timeout: 30_000 });
  await page.getByRole("img", { name: "Exit loss over the time left, per scenario" }).waitFor({ timeout: 30_000 });
  const h1 = await page.getByRole("heading", { name: /Exit Clock/ }).innerText();
  const crossing = (await page.locator("main").innerText()).split("\n").find((l) => /crosses|stops being exitable|exitable at ≤/.test(l)) ?? "";
  log("Exit Clock:", h1, "·", page.url().replace(base, ""));
  log("Exit Clock line:", crossing.slice(0, 220));
  await shot(page, "4-exit-clock");
  await browser.close();

  const ok = /Created and seeded/.test(createdText) && /Refused by the guard/.test(refused.statusText) && refused.after.usdcRaw === refused.before.usdcRaw && /Confirmed on devnet/.test(accepted.statusText) && !!accepted.sig;
  log(ok ? "E2E PASS" : "E2E FAIL");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error("E2E ERROR:", String(e?.message ?? e).slice(0, 400));
  process.exit(1);
});

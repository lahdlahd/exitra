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
const planPosition = arg("--plan-position", "50");
const planHours = arg("--plan-hours", "24");
const refuseUsd = arg("--refuse-usd", "300");
const acceptUsd = arg("--accept-usd", "50");
/** --fund-from-dev <usd>: devnet's faucet can hit a global daily cap; send the burner mUSDC from the devnet dev wallet
 *  instead (scripts/lib/devnet.ts loads that key itself; it is never printed). */
const fundFromDev = argv.includes("--fund-from-dev") ? Number(arg("--fund-from-dev", "0")) : 0;
const needUsdc = Number(arg("--need-usdc", fundFromDev ? String(fundFromDev) : "500"));
/** --fund-sol-from-dev <sol>: SOL for fees from the dev wallet, when the app's sponsor is not available (local server). */
const fundSolFromDev = Number(arg("--fund-sol-from-dev", "0"));
/** --market <addr>: skip the planner and create steps, trade on an existing market. */
const existingMarket = arg("--market", "");
/** --limit: the page's loss limit (fraction); --refuse-hours / --accept-hours: the guard window per buy. */
const limitArg = arg("--limit", "0.1");
const refuseHours = arg("--refuse-hours", "1");
const acceptHours = arg("--accept-hours", "1");
/** --sign-delay <s>: wait this long between Preview and Sign, like a slow user (the blockhash from Preview expires ~60-90 s). */
const signDelay = Number(arg("--sign-delay", "0"));
mkdirSync(shots, { recursive: true });

const t0 = Date.now();
const log = (...a: unknown[]) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sigFrom = (href: string | null) => href?.match(/\/tx\/([1-9A-HJ-NP-Za-km-z]{64,90})/)?.[1] ?? null;

async function balances(wallet: string, market?: string) {
  const r = await fetch(`${base}/api/tx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "balances", network: "devnet", wallet, market }) });
  return r.json();
}

let fundSig: string | null = null;
async function sendUsdcFromDev(to: string, usd: number) {
  const { devnet, COLLATERAL_MINT } = await import("./lib/devnet.ts");
  const { PublicKey, Transaction, sendAndConfirmTransaction } = await import("@solana/web3.js");
  const spl = await import("@solana/spl-token");
  const { connection, payer } = await devnet();
  const owner = new PublicKey(to);
  const dst = spl.getAssociatedTokenAddressSync(COLLATERAL_MINT, owner, true);
  const src = spl.getAssociatedTokenAddressSync(COLLATERAL_MINT, payer.publicKey, true);
  const tx = new Transaction().add(
    spl.createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, dst, owner, COLLATERAL_MINT),
    spl.createTransferInstruction(src, dst, payer.publicKey, BigInt(Math.round(usd * 1e6))),
  );
  return sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
}

async function sendSolFromDev(to: string, sol: number) {
  const { devnet } = await import("./lib/devnet.ts");
  const { PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = await import("@solana/web3.js");
  const { connection, payer } = await devnet();
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new PublicKey(to), lamports: Math.round(sol * 1e9) }));
  return sendAndConfirmTransaction(connection, tx, [payer], { commitment: "confirmed" });
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

async function main() {
  // a saved profile keeps the burner (localStorage) across runs, so a failed run does not strand its funds
  const profile = arg("--profile", "");
  const ctx = profile
    ? await chromium.launchPersistentContext(profile, { headless: !headed, viewport: { width: 1280, height: 900 } })
    : await (await chromium.launch({ headless: !headed })).newContext({ viewport: { width: 1280, height: 900 } });
  const browser = { close: () => ctx.close() };
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on("pageerror", (e) => log("PAGE ERROR:", e.message.slice(0, 200)));

  // 1. planner + burner
  await page.goto(`${base}/plan?network=devnet`);
  const walletBtn = page.locator(".wallet button").first();
  await page.waitForFunction(() => /burner|phantom|Connect wallet/.test(document.querySelector(".wallet button")?.textContent ?? ""));
  await page.waitForTimeout(500); // let a stored wallet restore (saved profile)
  if (/Connect wallet/.test(await walletBtn.innerText())) {
    await walletBtn.click();
    await page.locator(".wallet-pop").getByRole("button", { name: "Devnet burner wallet" }).click(); // the page's own connect panels have the same button
  }
  await walletBtn.click(); // open the popover to read the public address
  const wallet = (await page.locator(".wallet-pop .mono").innerText()).trim();
  log("burner (public key):", wallet);
  await page.getByRole("button", { name: "Get devnet SOL + mUSDC" }).click();
  const fundMsg = page.locator(".wallet-pop p.muted").filter({ hasText: /SOL|faucet|mUSDC/ }).last();
  await fundMsg.waitFor({ timeout: 60_000 });
  log("fund:", await fundMsg.innerText());
  if (fundFromDev > 0) {
    const sig = await sendUsdcFromDev(wallet, fundFromDev);
    log(`dev wallet → burner: ${fundFromDev} mUSDC · signature: ${sig}`);
    fundSig = sig;
  }
  if (fundSolFromDev > 0) log(`dev wallet → burner: ${fundSolFromDev} SOL · signature: ${await sendSolFromDev(wallet, fundSolFromDev)}`);
  let b: any;
  for (let i = 0; i < 40; i++) {
    b = await balances(wallet);
    if (b.sol > 0 && Number(b.usdcRaw) >= needUsdc * 1e6) break;
    await sleep(3000);
  }
  log(`balances: ${b.sol} SOL · ${Number(b.usdcRaw) / 1e6} mUSDC`);
  if (!(Number(b.usdcRaw) >= needUsdc * 1e6)) throw new Error("burner not funded with mUSDC");
  await page.keyboard.press("Escape");
  await page.locator(".wallet button").first().click(); // close the popover

  let market = existingMarket;
  let createdText = "(existing market, not created in this run)";
  if (!market) {
    const fill = async (label: string, v: string) => page.getByLabel(label, { exact: false }).fill(v);
    await fill("Target position (USD)", planPosition);
    await fill("Max exit loss (%)", "10");
    await fill("Stay exitable until (h before close)", "6");
    await fill("Market length (h)", planHours);
    await fill("Seed price (YES)", "0.5");
    await sleep(500);
    const seedLine = (await page.locator("text=Minimum seed").locator("xpath=..").innerText()).replace(/\s+/g, " ");
    log("planner:", seedLine);
    await shot(page, "1-planner");

    const name = `EXITRA browser E2E ${new Date().toISOString().slice(0, 16)}Z`;
    await page.getByLabel("Market question").fill(name);
    await page.locator("button", { hasText: "Create market with this seed" }).click();
    const created = page.locator("p.met, p.unmet").filter({ hasText: /Created and seeded|Failed|rror|not enough|Not enough|Nothing was sent|nothing moved|expired|cancel/ });
    await created.waitFor({ timeout: 120_000 });
    createdText = await created.innerText();
    log("create:", createdText.replace(/\s+/g, " "));
    if (!/Created and seeded/.test(createdText)) throw new Error("create-market failed");
    const createSig = sigFrom(await created.locator("a", { hasText: "transaction" }).getAttribute("href"));
    const reportHref = await created.locator("a", { hasText: "its risk report" }).getAttribute("href");
    market = reportHref!.match(/\/m\/([1-9A-HJ-NP-Za-km-z]{32,44})/)![1];
    log("create signature:", createSig, "· market:", market);
    await shot(page, "2-created");
  }

  // 2. Exit Clock page of the new market, trade panel. After a create, follow the success message's "Trade on it →"
  //    link (it must land on the panel, #trade); otherwise open the page directly.
  const tradeLink = page.locator("p.met a", { hasText: "Trade on it" });
  if (!existingMarket && (await tradeLink.count())) {
    const href = (await tradeLink.getAttribute("href")) ?? "";
    if (!href.includes(`/m/${market}/position`) || !href.endsWith("#trade")) throw new Error(`"Trade on it" link is wrong: ${href}`);
    await tradeLink.click();
    await page.waitForURL(/#trade$/);
    log('"Trade on it →" link:', href);
    if (!/limit=/.test(href) || limitArg !== "0.1") await page.goto(`${base}/m/${market}/position?network=devnet&usd=50&limit=${limitArg}#trade`);
  } else {
    await page.goto(`${base}/m/${market}/position?network=devnet&usd=50&limit=${limitArg}#trade`);
  }
  await page.getByRole("heading", { name: /Exit Clock/ }).waitFor();
  await page.locator("button", { hasText: "Preview" }).waitFor({ timeout: 30_000 });
  const panel = page.locator(".card").filter({ has: page.locator("button", { hasText: "Preview" }) });
  await panel.getByRole("checkbox").check();

  async function guardedBuy(usd: string, hours: string) {
    await panel.getByLabel("Exitable for at least the next (h)").fill(hours);
    await panel.getByLabel("mUSDC to spend").fill(usd);
    await panel.locator("button", { hasText: "Preview" }).click();
    const check = panel.locator("p.met, p.unmet").filter({ hasText: "the same check the guard enforces" });
    await check.waitFor({ timeout: 60_000 });
    const checkText = (await check.innerText()).replace(/\s+/g, " ");
    const before = await balances(wallet, market);
    if (signDelay > 0) {
      log(`  waiting ${signDelay} s between Preview and Sign (slow signer)`);
      await sleep(signDelay * 1000);
    }
    await panel.locator("button", { hasText: /Sign anyway|Sign and send/ }).click();
    const status = panel.locator("p.met, p.unmet").filter({ hasText: /Refused by the guard|Confirmed on devnet|Failed|rror|reject|expired|Nothing moved|nothing moved/ }).last();
    await status.waitFor({ timeout: 120_000 });
    await sleep(2500);
    const statusText = (await status.innerText()).replace(/\s+/g, " ");
    const sig = (await status.locator("a").count()) ? sigFrom(await status.locator("a").first().getAttribute("href")) : null; // a refusal has no link
    const after = await balances(wallet, market);
    return { checkText, statusText, sig, before, after };
  }

  const refused = await guardedBuy(refuseUsd, refuseHours);
  log(`$${refuseUsd}, next ${refuseHours} h, preview:`, refused.checkText);
  log(`$${refuseUsd} result:`, refused.statusText, "· signature:", refused.sig ?? "none (rejected before landing)");
  log(`$${refuseUsd} balances: mUSDC ${Number(refused.before.usdcRaw) / 1e6} → ${Number(refused.after.usdcRaw) / 1e6} · YES ${Number(refused.before.yesRaw ?? 0) / 1e6} → ${Number(refused.after.yesRaw ?? 0) / 1e6}`);
  await shot(page, "3-refused");

  const accepted = await guardedBuy(acceptUsd, acceptHours);
  log(`$${acceptUsd}, next ${acceptHours} h, preview:`, accepted.checkText);
  log(`$${acceptUsd} result:`, accepted.statusText, "· signature:", accepted.sig);
  log(`$${acceptUsd} balances: mUSDC ${Number(accepted.before.usdcRaw) / 1e6} → ${Number(accepted.after.usdcRaw) / 1e6} · YES ${Number(accepted.before.yesRaw ?? 0) / 1e6} → ${Number(accepted.after.yesRaw ?? 0) / 1e6}`);

  // 3. the Exit Clock re-renders for the position held
  await page.waitForURL(/tokens=/, { timeout: 30_000 });
  await page.getByRole("img", { name: "Exit loss over the time left, per scenario" }).waitFor({ timeout: 30_000 });
  const h1 = await page.getByRole("heading", { name: /Exit Clock/ }).innerText();
  const crossing = (await page.locator("main").innerText()).split("\n").find((l) => /crosses|stops being exitable|exitable at ≤/.test(l)) ?? "";
  log("Exit Clock:", h1, "·", page.url().replace(base, ""));
  log("Exit Clock line:", crossing.slice(0, 220));
  await shot(page, "4-exit-clock");
  await browser.close();

  const raw = /Simulation failed|getLogs|SendTransactionError|custom program error|Blockhash not found/i;
  if (raw.test(refused.statusText) || raw.test(accepted.statusText)) log("RAW SDK TEXT SHOWN TO THE USER");
  const ok = (existingMarket ? true : /Created and seeded/.test(createdText)) && !raw.test(refused.statusText + accepted.statusText) && /Refused by the guard/.test(refused.statusText) && refused.after.usdcRaw === refused.before.usdcRaw && /Confirmed on devnet/.test(accepted.statusText) && !!accepted.sig;
  log(ok ? "E2E PASS" : "E2E FAIL");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => {
  console.error("E2E ERROR:", String(e?.message ?? e).slice(0, 400));
  process.exit(1);
});

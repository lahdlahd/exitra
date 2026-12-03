/**
 * M1 gate: EXITRA's chain-exact sell quote vs a real devnet simulateTransaction of the same sell.
 *
 * For each live PREDICT market it:
 *   1. reads the Market account and your USDC account (pre-state),
 *   2. simulates a real `swap` sell from your devnet wallet, asking the simulation to return the
 *      post-state of your USDC account, the market, and the Clock sysvar (so we quote at the
 *      validator's exact unix time),
 *   3. re-reads the pre-state accounts; if anything moved in between, the case is discarded,
 *   4. compares EXITRA's quote (userReceives) with the USDC the simulation actually paid.
 * PASS = |difference| ≤ 1 raw unit in every sell case, on at least --min-markets markets.
 *
 * Real transactions are sent ONLY when you pass --buy: small buys of YES/NO so the wallet
 * has tokens to sell (devnet mUSDC, no real value). Everything else is simulation.
 *
 * Usage (from the repo root):
 *   npx tsx scripts/verify-quotes.ts                       # list live markets + verify where tokens are held
 *   npx tsx scripts/verify-quotes.ts --buy 5               # buy 5 mUSDC of YES and of NO where missing, then verify
 *   npx tsx scripts/verify-quotes.ts --market <PUBKEY>     # restrict to given market(s); repeatable
 *   options: --min-markets 3  --max-markets 5
 */
import { mkdirSync, writeFileSync } from "node:fs";
import {
  ComputeBudgetProgram,
  PublicKey,
  SYSVAR_CLOCK_PUBKEY,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  MARKET_SIZE,
  chain,
  curveState,
  decodeClockUnixTimestamp,
  decodeMarket,
  decodeTokenAmount,
  i80f48,
  type MarketAccount,
} from "@exitra/engine";
import { COLLATERAL_MINT, PM_AMM_PROGRAM_ID, devnet, sdk } from "./lib/devnet.js";

const { PROTOCOL_DAO } = sdk;

// ---------- args ----------
const argv = process.argv.slice(2);
const opt = (name: string, dflt?: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : dflt;
};
const forced = argv.flatMap((a, i) => (a === "--market" ? [argv[i + 1]] : []));
const buyUsdc = Number(opt("buy", "0"));
const minMarkets = Number(opt("min-markets", "3"));
const maxMarkets = Number(opt("max-markets", "5"));
const MIN_SECS_LEFT = 900; // skip markets closing within 15 min

type Case = {
  market: string;
  name: string;
  direction: chain.Direction;
  amountIn: string;
  slot: number;
  clockUnix: number;
  price: number;
  quoteUserReceives: string;
  simUserReceives: string;
  diffRaw: string;
  reserveDiffRaw: number;
  pass: boolean;
  note?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { connection, payer, client, rpc } = await devnet();
  const me = payer.publicKey;
  console.log(`EXITRA verify-quotes · devnet (${rpc}) · wallet ${me.toBase58()}`);

  // ---------- 1. live markets ----------
  const raw = await connection.getProgramAccounts(PM_AMM_PROGRAM_ID, { filters: [{ dataSize: MARKET_SIZE }] });
  const nowWall = Math.floor(Date.now() / 1000);
  const all: { pk: PublicKey; m: MarketAccount }[] = [];
  for (const a of raw) {
    try {
      all.push({ pk: a.pubkey, m: decodeMarket(new Uint8Array(a.account.data)) });
    } catch {
      /* not a Market */
    }
  }
  const live = all
    .filter(({ m }) => !m.resolved && m.lZeroBits > 0n && m.totalLpSharesBits > 0n && m.endTs - nowWall > MIN_SECS_LEFT)
    .filter(({ m }) => m.collateralMint === COLLATERAL_MINT.toBase58())
    .sort((a, b) => Number(b.m.lZeroBits - a.m.lZeroBits));
  console.log(`Markets: ${all.length} decoded, ${live.length} live (unresolved, liquid, >15 min left, mUSDC).`);
  for (const { pk, m } of live.slice(0, 12)) {
    const c = curveState(m);
    console.log(
      `  ${pk.toBase58()}  "${m.name}"  P=${chain.spotPrice(c).toFixed(4)}  L0=${c.lZero.toFixed(2)}  closes in ${((m.endTs - nowWall) / 3600).toFixed(1)} h`,
    );
  }

  const targets = forced.length
    ? live.filter(({ pk }) => forced.includes(pk.toBase58()))
    : live.slice(0, maxMarkets);
  if (targets.length < minMarkets) {
    console.log(`\nOnly ${targets.length} usable market(s); the gate needs ${minMarkets}. Stopping before any transaction.`);
    process.exit(2);
  }

  const usdcAta = getAssociatedTokenAddressSync(COLLATERAL_MINT, me);
  const cases: Case[] = [];
  const buys: { market: string; direction: string; signature: string }[] = [];

  for (const { pk, m } of targets) {
    const yesMint = new PublicKey(m.yesMint);
    const noMint = new PublicKey(m.noMint);
    const yesAta = getAssociatedTokenAddressSync(yesMint, me);
    const noAta = getAssociatedTokenAddressSync(noMint, me);
    const bal = async (ata: PublicKey) => {
      const i = await connection.getAccountInfo(ata);
      return i ? decodeTokenAmount(new Uint8Array(i.data)) : 0n;
    };

    // ---------- 2. optional real buys so we hold tokens ----------
    for (const [dir, ata] of [["usdcToYes", yesAta], ["usdcToNo", noAta]] as const) {
      if ((await bal(ata)) === 0n && buyUsdc > 0) {
        const sig = await client.send.swap(pk, dir, Math.round(buyUsdc * 1e6), 0);
        buys.push({ market: pk.toBase58(), direction: dir, signature: String(sig) });
        console.log(`  bought (${dir}, ${buyUsdc} mUSDC) on ${pk.toBase58()}: ${sig}`);
        await sleep(1500);
      }
    }
    const holdings = { yesToUsdc: await bal(yesAta), noToUsdc: await bal(noAta) };

    // ---------- 3. simulate sells and compare ----------
    const authority = new PublicKey(m.authority);
    const pre: TransactionInstruction[] = [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      createAssociatedTokenAccountIdempotentInstruction(me, usdcAta, me, COLLATERAL_MINT),
      createAssociatedTokenAccountIdempotentInstruction(me, yesAta, me, yesMint),
      createAssociatedTokenAccountIdempotentInstruction(me, noAta, me, noMint),
      createAssociatedTokenAccountIdempotentInstruction(
        me,
        getAssociatedTokenAddressSync(COLLATERAL_MINT, PROTOCOL_DAO, true),
        PROTOCOL_DAO,
        COLLATERAL_MINT,
      ),
    ];
    if (!authority.equals(me)) {
      pre.push(
        createAssociatedTokenAccountIdempotentInstruction(
          me,
          getAssociatedTokenAddressSync(COLLATERAL_MINT, authority, true),
          authority,
          COLLATERAL_MINT,
        ),
      );
    }

    for (const direction of ["yesToUsdc", "noToUsdc"] as const) {
      const held = holdings[direction];
      if (held === 0n) {
        console.log(`  ${pk.toBase58()} ${direction}: no tokens held — skipped (run with --buy 5)`);
        continue;
      }
      const sizes = [...new Set([held / 100n, held / 4n, held].filter((s) => s >= 1000n))];
      for (const amountIn of sizes) {
        cases.push(await simulateCase(pk, m, direction, amountIn, pre));
      }
    }
  }

  async function simulateCase(
    pk: PublicKey,
    m: MarketAccount,
    direction: chain.Direction,
    amountIn: bigint,
    pre: TransactionInstruction[],
  ): Promise<Case> {
    const base = { market: pk.toBase58(), name: m.name, direction, amountIn: amountIn.toString() };
    for (let attempt = 1; attempt <= 3; attempt++) {
      const before = await connection.getMultipleAccountsInfo([pk, usdcAta], "confirmed");
      const swapIx = await client.ix.swap({
        signer: me,
        market: pk,
        direction,
        amountIn: Number(amountIn),
        minOutput: 0,
        creatorAuthority: new PublicKey(m.authority),
        collateralMint: COLLATERAL_MINT,
      });
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({ payerKey: me, recentBlockhash: blockhash, instructions: [...pre, swapIx] }).compileToV0Message();
      const tx = new VersionedTransaction(msg);
      const sim = await connection.simulateTransaction(tx, {
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: "confirmed",
        accounts: { encoding: "base64", addresses: [pk.toBase58(), usdcAta.toBase58(), SYSVAR_CLOCK_PUBKEY.toBase58()] },
      });
      const after = await connection.getMultipleAccountsInfo([pk, usdcAta], "confirmed");

      const same = (a: any, b: any) => (!a && !b) || (a && b && Buffer.from(a.data).equals(Buffer.from(b.data)));
      if (!same(before[0], after[0]) || !same(before[1], after[1])) {
        console.log(`  ${base.market} ${direction} ${amountIn}: state moved during check, retry ${attempt}`);
        await sleep(2000);
        continue;
      }
      const mkt = decodeMarket(new Uint8Array(before[0]!.data));
      const c = curveState(mkt);
      if (sim.value.err) {
        const note = `simulation error ${JSON.stringify(sim.value.err)}: ${(sim.value.logs ?? []).slice(-3).join(" | ")}`;
        let quoteErr = "";
        try {
          chain.quoteSwap(c, direction, amountIn, Math.floor(Date.now() / 1000));
        } catch (e) {
          quoteErr = String(e);
        }
        return { ...base, slot: sim.context.slot, clockUnix: 0, price: chain.spotPrice(c), quoteUserReceives: quoteErr || "?", simUserReceives: "error", diffRaw: "n/a", reserveDiffRaw: NaN, pass: false, note };
      }
      const [simMarket, simUsdc, simClock] = sim.value.accounts!;
      const clockUnix = decodeClockUnixTimestamp(Buffer.from(simClock!.data[0], "base64"));
      const preUsdc = before[1] ? decodeTokenAmount(new Uint8Array(before[1].data)) : 0n;
      const postUsdc = decodeTokenAmount(Buffer.from(simUsdc!.data[0], "base64"));
      const simReceives = postUsdc - preUsdc;

      const q = chain.quoteSwap(c, direction, amountIn, clockUnix);
      const post = decodeMarket(Buffer.from(simMarket!.data[0], "base64"));
      const reserveDiffRaw = Math.max(
        Math.abs(q.xNew - i80f48(post.reserveYesBits)),
        Math.abs(q.yNew - i80f48(post.reserveNoBits)),
      );
      const diff = q.userReceives - simReceives;
      const pass = (diff < 0n ? -diff : diff) <= 1n;
      const row: Case = {
        ...base,
        slot: sim.context.slot,
        clockUnix,
        price: chain.spotPrice(c),
        quoteUserReceives: q.userReceives.toString(),
        simUserReceives: simReceives.toString(),
        diffRaw: diff.toString(),
        reserveDiffRaw,
        pass,
      };
      console.log(
        `  ${pass ? "PASS" : "FAIL"} ${base.market.slice(0, 8)}… ${direction} in=${amountIn} quote=${q.userReceives} sim=${simReceives} diff=${diff} reserveΔ=${reserveDiffRaw.toExponential(2)} slot=${sim.context.slot}`,
      );
      return row;
    }
    return { ...base, slot: 0, clockUnix: 0, price: NaN, quoteUserReceives: "?", simUserReceives: "?", diffRaw: "n/a", reserveDiffRaw: NaN, pass: false, note: "state kept moving; not compared" };
  }

  // ---------- 4. verdict ----------
  const byMarket = new Map<string, Case[]>();
  for (const c of cases) byMarket.set(c.market, [...(byMarket.get(c.market) ?? []), c]);
  const passedMarkets = [...byMarket.entries()].filter(([, cs]) => cs.length > 0 && cs.every((c) => c.pass)).map(([k]) => k);
  const failed = cases.filter((c) => !c.pass);
  const gate = passedMarkets.length >= minMarkets && failed.length === 0;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  mkdirSync("docs/verify-runs", { recursive: true });
  const file = `docs/verify-runs/verify-quotes-${stamp}.json`;
  writeFileSync(
    file,
    JSON.stringify({ rpc, wallet: me.toBase58(), program: PM_AMM_PROGRAM_ID.toBase58(), buys, cases, passedMarkets, gate }, null, 2),
  );

  console.log(`\nCases: ${cases.length}, failed: ${failed.length}. Markets with every case within 1 raw unit: ${passedMarkets.length}.`);
  console.log(`M1 gate (≥${minMarkets} markets, no failures): ${gate ? "PASSED" : "NOT PASSED"}`);
  console.log(`Evidence: ${file}`);
  process.exit(gate ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

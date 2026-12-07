/**
 * Plain-language messages for transaction failures. Raw RPC/SDK text ("Simulation failed… call getLogs()",
 * program error codes, stack traces) is never shown to the user: every failure maps to one of these codes.
 * Pure (no imports), so it is unit-tested in apps/web/test/tx-errors.test.ts.
 */
export type TxFailureCode =
  | "expired"
  | "guard-refused"
  | "guard-window"
  | "slippage"
  | "insufficient-funds"
  | "market-closed"
  | "too-large"
  | "too-small"
  | "cancelled"
  | "not-confirmed"
  | "rejected";

export interface TxFailure {
  code: TxFailureCode;
  message: string;
  haircutBps?: number;
  limitBps?: number;
}

const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/** `text`: the error message; `logs`: program logs from preflight simulation, when there are any. */
export function classifyTxFailure(text: string, logs: string[] = []): TxFailure {
  const all = `${text}\n${logs.join("\n")}`;
  const refused = /ExitUnsafe\s*\{\s*haircut_bps:\s*(\d+),\s*limit_bps:\s*(\d+)\s*\}/.exec(all);
  if (refused) {
    const haircutBps = Number(refused[1]);
    const limitBps = Number(refused[2]);
    return {
      code: "guard-refused",
      haircutBps,
      limitBps,
      message: `Refused by the guard: after this trade your position would lose ${pct(haircutBps)} to exit within the window (limit ${pct(limitBps)}). The transaction was rejected before it landed; nothing moved.`,
    };
  }
  if (/ExitUnsafe/.test(all))
    return { code: "guard-refused", message: "Refused by the guard: after this trade your position would lose more than your limit to exit within the window. The transaction was rejected before it landed; nothing moved." };
  if (/WindowPastExpiry/.test(all)) return { code: "guard-window", message: "Refused by the guard: the window reaches past the market's close. Nothing moved." };
  if (/Blockhash not found|block height exceeded|BlockheightExceeded|blockhash.*(expired|not valid)/i.test(all))
    return { code: "expired", message: "This quote expired, please preview again. Nothing was sent." };
  if (/SlippageExceeded/.test(all))
    return { code: "slippage", message: "The price moved more than your 0.5% tolerance before the trade landed, so the program refused it. Nothing moved; preview again." };
  if (/MarketExpired|MarketAlreadyResolved/.test(all)) return { code: "market-closed", message: "This market has closed; swaps are refused. Nothing moved." };
  if (/InsufficientLiquidity/.test(all))
    return { code: "too-large", message: "The pool cannot fill a trade this size. Try a smaller amount. Nothing moved." };
  if (/InsufficientOutput/.test(all))
    return { code: "too-small", message: "This trade is too small: after the 2% fee you would receive nothing. Try a larger amount. Nothing moved." };
  if (/insufficient (funds|lamports)|custom program error: 0x1\b|Attempt to debit an account but found no record of a prior credit/i.test(all))
    return { code: "insufficient-funds", message: "Not enough balance for this trade (mUSDC, tokens or SOL for fees). Nothing moved." };
  if (/User rejected|rejected the request|user denied|Transaction cancelled/i.test(all))
    return { code: "cancelled", message: "You cancelled the signature in your wallet. Nothing was sent." };
  if (/was not confirmed in|confirmation timed out|TransactionExpiredTimeoutError/i.test(all))
    return { code: "not-confirmed", message: "Sent, but not confirmed yet. Check the transaction link before trying again." };
  return { code: "rejected", message: "The network rejected this transaction; nothing moved. Please preview again." };
}

/** An error whose message is already plain language (from classifyTxFailure on the server, or our own checks). */
export class PlainTxError extends Error {
  constructor(public failure: TxFailure) {
    super(failure.message);
  }
}

/** What the UI shows for any thrown error: plain errors as they are, anything else classified (never raw). */
export function userMessage(e: unknown): string {
  if (e instanceof PlainTxError) return e.message;
  return classifyTxFailure(e instanceof Error ? e.message : String(e)).message;
}

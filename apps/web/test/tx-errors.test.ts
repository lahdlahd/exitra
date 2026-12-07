import { describe, expect, it } from "vitest";
import { PlainTxError, classifyTxFailure, userMessage } from "../lib/tx-errors";

// Error text as web3.js 1.x and the wallets produce it (copied from real failures, incl. the Phantom test of 7 Dec).
const SIM_BLOCKHASH =
  "Simulation failed. \nMessage: Transaction simulation failed: Blockhash not found. \nLogs: \n[]. \nCatch the `SendTransactionError` and call `getLogs()` on it for full details.";
const GUARD_LOGS = [
  "Program 5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ invoke [1]",
  "Program log: AnchorError thrown in programs/exitra_guard/src/lib.rs:180. Error Code: ExitUnsafe. Error Number: 6005. Error Message: Position would lose more than the limit to exit at the window.",
  "Program log: ExitUnsafe { haircut_bps: 1568, limit_bps: 1000 }",
  "Program 5TipuxpNdbmferHszrntuunrHfrmCWR22j4m3TU6JviJ failed: custom program error: 0x1775",
];
const SIM_GUARD = "Simulation failed. \nMessage: Transaction simulation failed: Error processing Instruction 3: custom program error: 0x1775. \nLogs: \n[...]. \nCatch the `SendTransactionError` and call `getLogs()` on it for full details.";

const RAW = /Simulation failed|getLogs|SendTransactionError|custom program error|0x[0-9a-f]+|Program log|AnchorError|invoke \[/i;

describe("classifyTxFailure: plain language, never raw SDK text", () => {
  it("expired blockhash → 'This quote expired, please preview again'", () => {
    const f = classifyTxFailure(SIM_BLOCKHASH);
    expect(f.code).toBe("expired");
    expect(f.message).toMatch(/^This quote expired, please preview again/);
    expect(classifyTxFailure("TransactionExpiredBlockheightExceededError: Signature abc has expired: block height exceeded.").code).toBe("expired");
  });
  it("guard refusal with figures from the program logs", () => {
    const f = classifyTxFailure(SIM_GUARD, GUARD_LOGS);
    expect(f).toMatchObject({ code: "guard-refused", haircutBps: 1568, limitBps: 1000 });
    expect(f.message).toBe(
      "Refused by the guard: after this trade your position would lose 15.68% to exit within the window (limit 10.00%). The transaction was rejected before it landed; nothing moved.",
    );
  });
  it("guard refusal without the figures still says refused by the guard", () => {
    expect(classifyTxFailure("Error Code: ExitUnsafe").message).toMatch(/^Refused by the guard/);
  });
  it("guard refusal wins over the blockhash text when both appear", () => {
    expect(classifyTxFailure(SIM_GUARD, GUARD_LOGS).code).toBe("guard-refused");
  });
  it("window past close, slippage, closed market, size limits, funds, cancel, not confirmed", () => {
    expect(classifyTxFailure("Error Code: WindowPastExpiry").code).toBe("guard-window");
    expect(classifyTxFailure("", ["Program log: AnchorError … Error Code: SlippageExceeded."]).code).toBe("slippage");
    expect(classifyTxFailure("MarketExpired").code).toBe("market-closed");
    expect(classifyTxFailure("InsufficientLiquidity").code).toBe("too-large");
    expect(classifyTxFailure("InsufficientOutput").code).toBe("too-small");
    expect(classifyTxFailure("Simulation failed. Message: Transaction simulation failed: Attempt to debit an account but found no record of a prior credit.").code).toBe("insufficient-funds");
    expect(classifyTxFailure("", ["Program log: Error: insufficient funds"]).code).toBe("insufficient-funds");
    expect(classifyTxFailure("User rejected the request.").code).toBe("cancelled");
    expect(classifyTxFailure("was not confirmed in time").code).toBe("not-confirmed");
  });
  it("anything unknown → generic plain message", () => {
    const f = classifyTxFailure("Simulation failed. \nMessage: something new. Catch the `SendTransactionError` and call `getLogs()`");
    expect(f.code).toBe("rejected");
  });
  it("no message ever contains raw SDK/RPC text", () => {
    const inputs = [SIM_BLOCKHASH, SIM_GUARD, "custom program error: 0x1", "weird", "User rejected the request.", "InsufficientLiquidity"];
    for (const t of inputs) {
      expect(classifyTxFailure(t).message).not.toMatch(RAW);
      expect(classifyTxFailure(t, GUARD_LOGS).message).not.toMatch(RAW);
    }
  });
});

describe("userMessage", () => {
  it("passes plain errors through and classifies raw ones", () => {
    expect(userMessage(new PlainTxError(classifyTxFailure(SIM_BLOCKHASH)))).toMatch(/^This quote expired/);
    expect(userMessage(new Error(SIM_BLOCKHASH))).toMatch(/^This quote expired/);
    expect(userMessage("Blockhash not found")).not.toMatch(RAW);
  });
});

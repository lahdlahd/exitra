// The widgets rendered to HTML with injected data (no network): what a page would show.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { snapshotFromAccounts, exitClock } from "@exitra/sdk";
import fx from "../../sdk/test/fixtures/market.json" with { type: "json" };
import { ExitClock, RiskBadge, badgeText, clockSummary, dur, reportApiUrl, type ReportResponse } from "../src/index.tsx";

const b64 = (s: string) => Buffer.from(s, "base64");
const snap = snapshotFromAccounts(fx.market, fx.marketOwner, b64(fx.marketData), b64(fx.clockData));
const HOLDER = "94355982"; // the live run's holder: 94.355982 YES

describe("<ExitClock/>", () => {
  it("says when the live run's position stops being exitable at ≤10%", () => {
    const html = renderToStaticMarkup(<ExitClock market={fx.market} side="yes" tokensRaw={HOLDER} limit={0.1} snapshot={snap} />);
    expect(html).toMatch(/Exitable at ≤10% loss until [3-5] h \d+ m before close\./);
    expect(html).toContain("exact");
    expect(html).toContain("scenario");
    expect(html).toContain("<svg");
    expect(html).toContain(`/m/${fx.market}?network=devnet`);
  });
  it("says 'not exitable even now' when the limit is already exceeded", () => {
    const html = renderToStaticMarkup(<ExitClock market={fx.market} side="yes" tokensRaw={"5000000000"} limit={0.05} snapshot={snap} reportBase={null} />);
    expect(html).toContain("Not exitable at ≤5% loss even now.");
    expect(html).not.toContain("Full report");
  });
  it("summary matches the SDK's clock", () => {
    const c = exitClock(snap, { side: "yes", tokensRaw: BigInt(HOLDER), limit: 0.1 });
    const s = clockSummary(c, 0.1);
    expect(s.status).toBe("ok");
    expect(s.headline).toContain(dur(c.crossingSecsBeforeClose!));
    expect(s.now).toMatch(/^Exit now: \$\d+\.\d\d for a \$\d+\.\d\d position \(\d+\.\d% loss\)$/);
  });
});

const report = (over: Partial<ReportResponse["report"]["targets"][0]> = {}): ReportResponse => ({
  address: fx.market,
  name: "test",
  slot: 1,
  chainTime: 0,
  endTs: 0,
  report: {
    cells: [{ limit: 0.1, point: "now", basis: "exact", minUsd: 6.02 }],
    targets: [{ positionUsd: 100, limit: 0.1, windowSecs: 21600, met: false, windowPastClose: false, topUpUsd: 2401.04, ...over }],
  },
});

describe("<RiskBadge/>", () => {
  it("shows the exact figure and the scenario target, linked to the report", () => {
    const html = renderToStaticMarkup(<RiskBadge market={fx.market} report={report()} />);
    expect(html).toContain("Up to $6.02 can exit at ≤10% loss now");
    expect(html).toContain("$100.00 at ≤10% until 6 h 0 m before close: needs $2,401 more");
    expect(html).toContain(`/m/${fx.market}?network=devnet&amp;position=100&amp;limit=0.1&amp;window=6`);
  });
  it("words a met target and a target past its window", () => {
    expect(badgeText(report({ met: true, topUpUsd: 0 }), 0.1)).toMatchObject({ safe: true, target: "$100.00 at ≤10% until 6 h 0 m before close: met" });
    expect(badgeText(report({ windowPastClose: true, topUpUsd: null }), 0.1).target).toContain("past that point already");
  });
  it("an empty pool says 'no liquidity', not '$0 can exit'", () => {
    const r = report({ topUpUsd: null });
    r.report.noLiquidity = true;
    r.report.cells = [{ limit: 0.1, point: "now", basis: "exact", minUsd: 0 }];
    const b = badgeText(r, 0.1);
    expect(b.now).toBe("No liquidity: nothing can be exited");
    expect(b.safe).toBe(false);
    expect(b.target).toContain("needs more liquidity");
  });
  it("calls the report API with the target", () => {
    expect(reportApiUrl("https://x", "M", "devnet", 100, 0.1, 6)).toBe("https://x/api/report/M?network=devnet&position=100&limit=0.1&window=6");
  });
});

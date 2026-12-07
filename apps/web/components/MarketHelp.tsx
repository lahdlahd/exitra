/** Help text shared by the market risk report and the Exit Clock. */
export function MarketHelp() {
  return (
    <ul className="plain help-list">
      <li><b>Risk report:</b> how big a position can still exit at ≤5/10/20% loss, now and as the close approaches. <b>Exit Clock:</b> when <i>your</i> position stops being exitable at your loss limit.</li>
      <li><span className="badge exact">exact</span> read from the chain at the stamped slot, with the program&apos;s own maths. <span className="badge scenario">scenario</span> a projection with its assumptions stated (no withdrawals, no other trades, same price).</li>
      <li><b>To trade:</b> connect a devnet wallet, tap &quot;Get devnet SOL + mUSDC&quot;, then use the Trade panel on the Exit Clock. Test tokens only.</li>
      <li><b>Why a big trade gets refused:</b> with &quot;Guard this trade&quot; on, the guard program checks in the same transaction that your position could still exit within your limit for the next N hours. If not, the transaction fails and nothing moves.</li>
    </ul>
  );
}

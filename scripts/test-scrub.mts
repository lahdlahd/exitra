// Checks that scrub() removes env secrets and URLs from error text. Run: npx tsx scripts/test-scrub.mts
process.env.SOLANA_RPC_URL_MAINNET = "https://mainnet.example-rpc.test/?api-key=FAKEKEY123456";
process.env.EXITRA_DEVNET_SPONSOR_KEY = "[11,22,33,44,55,66,77,88]";
const { scrub } = await import("../apps/web/lib/scrub.ts");
const cases = [
  "request to https://mainnet.example-rpc.test/?api-key=FAKEKEY123456 failed, reason: ECONNRESET",
  "getaddrinfo ENOTFOUND mainnet.example-rpc.test",
  "bad api-key=FAKEKEY123456",
  "Unexpected token in JSON: [11,22,33,44,55,66,77,88]",
  "wss://other.host/x?token=abc failed",
];
let bad = 0;
for (const c of cases) {
  const out = scrub(c);
  const leak = /FAKEKEY|example-rpc|11,22,33|other\.host|token=abc/.test(out);
  if (leak) bad++;
  console.log(`${leak ? "LEAK" : "ok  "}  ${out}`);
}
console.log(bad ? `${bad} leak(s)` : "no leaks");
process.exit(bad ? 1 : 0);

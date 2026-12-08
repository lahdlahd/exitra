/** A Solana address from a query parameter, or null. */
export const marketParam = (v: string | undefined) => {
  const s = (v ?? "").trim();
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) ? s : null;
};

/**
 * Removes secrets from any text that may reach a user or a log: every env value whose name looks sensitive
 * (RPC URLs, keys, tokens), their hosts, and any URL at all (an RPC error can echo its endpoint, which may carry an API key).
 */
const SENSITIVE = /RPC|URL|KEY|SECRET|TOKEN|PASSWORD/i;

function secrets(): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(process.env)) {
    if (!v || v.length < 8 || !SENSITIVE.test(k) || k.startsWith("NEXT_PUBLIC_")) continue;
    out.push(v);
    try {
      const u = new URL(v);
      out.push(u.host);
      if (u.search) out.push(u.search.slice(1));
    } catch {
      /* not a URL */
    }
  }
  return out.sort((a, b) => b.length - a.length);
}

export function scrub(text: string): string {
  let s = String(text);
  for (const v of secrets()) s = s.split(v).join("[redacted]");
  s = s.replace(/\b(?:https?|wss?):\/\/[^\s"'<>)]+/gi, "[url]");
  s = s.replace(/(api[-_]?key|token|secret)=[^\s&"']+/gi, "$1=[redacted]");
  return s;
}

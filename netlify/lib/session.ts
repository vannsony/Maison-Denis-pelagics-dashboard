// Shared helpers: signed session cookie (HMAC-SHA256) holding the role and an expiry.
export const COOKIE = "pmi_session";
const enc = new TextEncoder();

export function env(name: string): string {
  // @ts-ignore Netlify global in edge functions
  return (globalThis.Netlify?.env?.get(name) ?? "") as string;
}

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
  let s = "";
  sig.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function makeToken(role: "admin" | "user", days = 30): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  const payload = `${role}.${exp}`;
  return `${payload}.${await hmac(env("SESSION_SECRET"), payload)}`;
}

export async function roleFrom(req: Request): Promise<"admin" | "user" | null> {
  const secret = env("SESSION_SECRET");
  if (!secret) return null;
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const parts = decodeURIComponent(m[1]).split(".");
  if (parts.length !== 3) return null;
  const [role, exp, sig] = parts;
  if ((role !== "admin" && role !== "user") || !(Number(exp) > Date.now() / 1000)) return null;
  return safeEqual(await hmac(secret, `${role}.${exp}`), sig) ? role : null;
}

export function cookieHeader(value: string, maxAge: number): string {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

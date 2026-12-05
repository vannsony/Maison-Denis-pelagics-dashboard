// POST /api/settings {collection, id, row} — admin only.
// Writes the change into site/data/settings.json in the GitHub repository (one commit per change);
// Netlify redeploys automatically, and the daily Claude review reads the same file.
import { env, roleFrom } from "../lib/session.ts";

const ALLOWED = new Set(["species_interest", "active_zones"]);
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}
function b64decode(s: string): string {
  const bin = atob(s.replace(/\n/g, ""));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export default async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if ((await roleFrom(req)) !== "admin") return json({ error: "admin_only" }, 403);
  const body = await req.json().catch(() => null) as { collection?: string; id?: string; row?: Record<string, unknown> } | null;
  if (!body || !ALLOWED.has(String(body.collection)) || !/^[A-Za-z0-9_.-]{1,80}$/.test(String(body.id)) || typeof body.row !== "object" || !body.row) return json({ error: "bad_request" }, 400);

  const token = env("GITHUB_TOKEN"), repo = env("GITHUB_REPO"), branch = env("GITHUB_BRANCH") || "main";
  if (!token || !repo) return json({ error: "github_not_configured" }, 500);
  const api = `https://api.github.com/repos/${repo}/contents/site/data/settings.json`;
  const gh = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "pelagics-dashboard" };

  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = await fetch(`${api}?ref=${branch}`, { headers: gh });
    if (!cur.ok) return json({ error: "github_read", status: cur.status }, 502);
    const file = await cur.json() as { sha: string; content: string };
    const settings = JSON.parse(b64decode(file.content));
    const coll = (settings[String(body.collection)] ||= {});
    // keep only simple fields
    const row: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body.row)) if (/^[a-z_]{1,30}$/.test(k) && ["string", "number", "boolean"].includes(typeof v)) row[k] = v;
    coll[String(body.id)] = row;
    settings.updated = new Date().toISOString();
    const put = await fetch(api, {
      method: "PUT", headers: { ...gh, "content-type": "application/json" },
      body: JSON.stringify({ message: `Settings: ${body.collection}/${body.id} (admin)`, content: b64encode(JSON.stringify(settings, null, 2) + "\n"), sha: file.sha, branch }),
    });
    if (put.ok) return json({ ok: true });
    if (put.status !== 409) return json({ error: "github_write", status: put.status }, 502);
  }
  return json({ error: "conflict" }, 409);
};

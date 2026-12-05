// Gate for every page, script and data file: a valid session cookie is required.
import { roleFrom } from "../lib/session.ts";

export default async (req: Request, context: { next: () => Promise<Response> }) => {
  const role = await roleFrom(req);
  if (role) return context.next();
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/data/")) {
    return new Response(JSON.stringify({ error: "not_signed_in" }), { status: 401, headers: { "content-type": "application/json" } });
  }
  return Response.redirect(new URL("/login.html", url), 302);
};

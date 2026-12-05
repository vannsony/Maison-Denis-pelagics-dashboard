import { roleFrom } from "../lib/session.ts";

export default async (req: Request) => {
  const role = await roleFrom(req);
  return new Response(JSON.stringify({ role }), { status: role ? 200 : 401, headers: { "content-type": "application/json", "cache-control": "no-store" } });
};

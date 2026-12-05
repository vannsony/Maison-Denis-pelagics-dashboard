// POST /api/login with form field "password": admin or viewer password -> signed cookie.
import { cookieHeader, env, makeToken, safeEqual } from "../lib/session.ts";

export default async (req: Request) => {
  const url = new URL(req.url);
  if (req.method !== "POST") return Response.redirect(new URL("/login.html", url), 302);
  const form = await req.formData().catch(() => null);
  const pw = String(form?.get("password") ?? "");
  const admin = env("ADMIN_PASSWORD"), viewer = env("USER_PASSWORD");
  let role: "admin" | "user" | null = null;
  if (admin && safeEqual(pw, admin)) role = "admin";
  else if (viewer && safeEqual(pw, viewer)) role = "user";
  if (!role || !env("SESSION_SECRET")) {
    await new Promise((r) => setTimeout(r, 900)); // slow down guessing
    return new Response(null, { status: 303, headers: { location: "/login.html?e=1" } });
  }
  return new Response(null, { status: 303, headers: { location: "/", "set-cookie": cookieHeader(await makeToken(role), 30 * 86400) } });
};

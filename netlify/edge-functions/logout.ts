import { cookieHeader } from "../lib/session.ts";

export default () => new Response(null, { status: 303, headers: { location: "/login.html", "set-cookie": cookieHeader("", 0) } });

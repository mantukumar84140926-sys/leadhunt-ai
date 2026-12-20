import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { createSessionToken, hashSessionToken, SESSION_COOKIE, SESSION_MAX_AGE, verifyPassword } from "@/lib/account-auth";
import { isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  if (!process.env.DATABASE_URL) return NextResponse.json({ error: "Account service is not configured." }, { status: 503 });
  try {
    const body = await request.json() as { email?: string; password?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length > 128) return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const emailHash = createHash("sha256").update(email).digest("hex");
    const ipHash = createHash("sha256").update(ip).digest("hex");
    const sql = getSql();
    const attempts = await sql`select count(*)::int as total from auth_login_attempts where email_hash=${emailHash} and ip_hash=${ipHash} and attempted_at > now()-interval '15 minutes'`;
    if (Number(attempts[0]?.total || 0) >= 8) return NextResponse.json({ error: "Too many sign-in attempts. Please wait 15 minutes and try again." }, { status: 429 });
    await sql`insert into auth_login_attempts (email_hash,ip_hash) values (${emailHash},${ipHash})`;
    const rows = await sql`select u.id,u.workspace_id,u.password_hash from workspace_users u where lower(u.email)=${email} limit 1`;
    const valid = rows.length > 0 && await verifyPassword(password, String(rows[0].password_hash));
    if (!valid) return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    const token = createSessionToken();
    const tokenHash = hashSessionToken(token);
    await sql`insert into workspace_sessions (workspace_id,user_id,token_hash,expires_at) values (${rows[0].workspace_id},${rows[0].id},${tokenHash},now()+interval '30 days')`;
    await sql`delete from auth_login_attempts where email_hash=${emailHash} and ip_hash=${ipHash}`;
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE });
    return response;
  } catch {
    return NextResponse.json({ error: "Sign in is temporarily unavailable. Please try again." }, { status: 500 });
  }
}

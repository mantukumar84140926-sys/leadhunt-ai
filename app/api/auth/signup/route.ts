import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { createSessionToken, hashPassword, hashSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/account-auth";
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
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    if (password.length < 10 || password.length > 128) return NextResponse.json({ error: "Use a password between 10 and 128 characters." }, { status: 400 });
    const sql = getSql();
    const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const signupBucket = createHash("sha256").update("leadhut-signup").digest("hex");
    const ipHash = createHash("sha256").update(ip).digest("hex");
    const attempts = await sql`select count(*)::int as total from auth_login_attempts where email_hash=${signupBucket} and ip_hash=${ipHash} and attempted_at > now()-interval '1 hour'`;
    if (Number(attempts[0]?.total || 0) >= 8) return NextResponse.json({ error: "Too many account creation attempts. Please try again later." }, { status: 429 });
    await sql`insert into auth_login_attempts (email_hash,ip_hash) values (${signupBucket},${ipHash})`;
    await sql`delete from auth_login_attempts where attempted_at < now()-interval '2 days'`;
    const existing = await sql`select id from workspace_users where lower(email)=${email} limit 1`;
    if (existing.length) return NextResponse.json({ error: "An account with this email already exists. Please sign in." }, { status: 409 });
    const passwordHash = await hashPassword(password);
    const token = createSessionToken();
    const tokenHash = hashSessionToken(token);
    const workspaceName = email.split("@")[0].slice(0, 60) + "'s LeadHut workspace";
    const rows = await sql`with w as (insert into workspaces (name) values (${workspaceName}) returning id), u as (insert into workspace_users (workspace_id,email,password_hash) select id,${email},${passwordHash} from w returning id,workspace_id), s as (insert into workspace_sessions (workspace_id,user_id,token_hash,expires_at) select workspace_id,id,${tokenHash},now()+interval '30 days' from u returning workspace_id) select workspace_id from s`;
    if (typeof rows[0]?.workspace_id !== "string") throw new Error("Account creation did not complete.");
    const response = NextResponse.json({ ok: true });
    response.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.toLowerCase().includes("workspace_users_email_lower_uidx") || message.toLowerCase().includes("duplicate key")) return NextResponse.json({ error: "An account with this email already exists. Please sign in." }, { status: 409 });
    console.error("[LeadHut signup] account creation failed", { name: error instanceof Error ? error.name : "UnknownError", message: error instanceof Error ? error.message : "Unknown failure" });
    return NextResponse.json({ error: "We couldn't create your account. Please try again.", code: "SIGNUP_FAILED" }, { status: 500 });
  }
}

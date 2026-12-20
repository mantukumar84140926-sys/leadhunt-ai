import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { createSessionToken, hashSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/account-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(request: Request, reason: string) {
  return NextResponse.redirect(new URL("/login?error=" + encodeURIComponent(reason), request.url));
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const cookieState = (request.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith("leadhut_google_state="))?.split("=").slice(1).join("=") || "";
  const state = decodeURIComponent(cookieState);
  if (!code || !returnedState || !state || returnedState !== state) return fail(request, "google_auth_failed");
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_AUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri || !process.env.DATABASE_URL) return fail(request, "google_not_configured");

  try {
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      cache: "no-store",
    });
    if (!tokenResponse.ok) return fail(request, "google_token_exchange_failed");
    const tokens = await tokenResponse.json() as { id_token?: string };
    if (!tokens.id_token) return fail(request, "google_identity_missing");

    const verifyResponse = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(tokens.id_token), { cache: "no-store" });
    if (!verifyResponse.ok) return fail(request, "google_identity_invalid");
    const profile = await verifyResponse.json() as { aud?: string; iss?: string; exp?: string; email?: string; email_verified?: string | boolean; name?: string };
    if (profile.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(profile.iss || "") ||
        Number(profile.exp || 0) * 1000 <= Date.now() || profile.email_verified !== true && profile.email_verified !== "true" ||
        !profile.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) {
      return fail(request, "google_identity_invalid");
    }

    const email = profile.email.trim().toLowerCase();
    const sql = getSql();
    const existing = await sql`select id, workspace_id from workspace_users where lower(email)=${email} limit 1`;
    let userId: string;
    let workspaceId: string;
    if (existing.length) {
      userId = String(existing[0].id);
      workspaceId = String(existing[0].workspace_id);
    } else {
      const workspaceName = (profile.name || email.split("@")[0]).slice(0, 60) + "'s LeadHut workspace";
      const placeholderPassword = "google$" + randomBytes(48).toString("hex");
      const rows = await sql`with w as (insert into workspaces (name) values (${workspaceName}) returning id), u as (insert into workspace_users (workspace_id,email,password_hash) select id,${email},${placeholderPassword} from w returning id,workspace_id) select id,workspace_id from u`;
      if (!rows[0]?.id || !rows[0]?.workspace_id) throw new Error("Workspace provisioning failed");
      userId = String(rows[0].id);
      workspaceId = String(rows[0].workspace_id);
    }

    const token = createSessionToken();
    await sql`insert into workspace_sessions (workspace_id,user_id,token_hash,expires_at) values (${workspaceId},${userId},${hashSessionToken(token)},now()+interval '30 days')`;
    const response = NextResponse.redirect(new URL("/dashboard", request.url));
    response.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_MAX_AGE });
    response.cookies.set("leadhut_google_state", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
    return response;
  } catch {
    return fail(request, "google_signin_unavailable");
  }
}

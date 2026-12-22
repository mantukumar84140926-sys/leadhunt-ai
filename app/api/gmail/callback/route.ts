import { NextResponse } from "next/server";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function baseUrl(request: Request) {
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

function oauthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const rawKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!clientId || !clientSecret || !rawKey) return null;
  const key = Buffer.from(rawKey, "base64");
  return key.length === 32 ? { clientId, clientSecret, key } : null;
}

function encryptTokens(value: unknown, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return JSON.stringify({ version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: encrypted.toString("base64") });
}

export async function GET(request: Request) {
  const base = baseUrl(request);
  const redirect = (result: string) => { const response = NextResponse.redirect(new URL("/dashboard?gmail=" + encodeURIComponent(result), base)); response.cookies.set("leadhut_gmail_oauth_state", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gmail/callback", maxAge: 0 }); return response; };
  const incoming = new URL(request.url);
  const state = incoming.searchParams.get("state");
  const cookieHeader = request.headers.get("cookie") || "";
  const cookiePair = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith("leadhut_gmail_oauth_state="));
  const cookieState = cookiePair ? decodeURIComponent(cookiePair.slice("leadhut_gmail_oauth_state=".length)) : "";
  if (!state || !cookieState || cookieState !== state) return redirect("invalid_state");
  const code = incoming.searchParams.get("code");
  const oauthError = incoming.searchParams.get("error");
  if (oauthError) {
    if (state && state.length <= 200) {
      try {
        const hash = createHash("sha256").update(state).digest("hex");
        await getSql()`delete from gmail_oauth_states where state_hash = ${hash}`;
      } catch {}
    }
    return redirect("authorization_cancelled");
  }
  if (!state || state.length > 200 || !code) return redirect("invalid_callback");
  const settings = oauthConfig();
  if (!settings) return redirect("configuration_missing");

  try {
    const sql = getSql();
    const stateHash = createHash("sha256").update(state).digest("hex");
    const stateRows = await sql`delete from gmail_oauth_states where state_hash = ${stateHash} and expires_at > now() returning workspace_id`;
    if (!stateRows.length) return redirect("state_expired");

    const redirectUri = process.env.GOOGLE_REDIRECT_URI || base + "/api/gmail/callback";
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
      signal: AbortSignal.timeout(15000),
    });
    const tokens = await tokenResponse.json() as { access_token?: string; refresh_token?: string; scope?: string; expires_in?: number; token_type?: string };
    if (!tokenResponse.ok || !tokens.access_token || !tokens.refresh_token) return redirect("token_exchange_failed");

    const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: "Bearer " + tokens.access_token },
      signal: AbortSignal.timeout(10000),
    });
    const profile = await profileResponse.json() as { email?: string; verified_email?: boolean };
    if (!profileResponse.ok || !profile.email || profile.verified_email !== true) return redirect("profile_lookup_failed");

    const encrypted = encryptTokens({ ...tokens, obtained_at: Date.now() }, settings.key);
    await sql`insert into workspace_gmail_connections (workspace_id, email, encrypted_tokens, scope, connected_at, updated_at) values (${stateRows[0].workspace_id}, ${profile.email}, ${encrypted}, ${tokens.scope || ""}, now(), now()) on conflict (workspace_id) do update set email=excluded.email, encrypted_tokens=excluded.encrypted_tokens, scope=excluded.scope, connected_at=now(), updated_at=now()`;
    await sql`insert into agent_events (workspace_id, agent_key, event_type, message, details) values (${stateRows[0].workspace_id}, 'outbound_delivery', 'integration_connected', 'Gmail mailbox connected. Approved email drafts can be sent only after the user confirms each send.', ${JSON.stringify({ email: profile.email, scopes: tokens.scope || "" })}::jsonb)`;
    return redirect("connected");
  } catch {
    return redirect("connection_failed");
  }
}

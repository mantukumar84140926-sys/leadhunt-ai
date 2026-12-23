import { NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { getSql } from "@/lib/db";
import { getWorkspaceId, isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const scopes = ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];

function config() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const encryptionKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!clientId || !clientSecret || !encryptionKey) return null;
  let key: Buffer;
  try { key = Buffer.from(encryptionKey, "base64"); } catch { return null; }
  if (key.length !== 32) return null;
  return { clientId, clientSecret };
}

async function authorize(request: Request) {
  if (!isSameOrigin(request)) return { response: NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 }) };
  if (!(process.env.LEADHUT_DATABASE_URL || process.env.DATABASE_URL)) return { response: NextResponse.json({ error: "Cloud database is not configured." }, { status: 503 }) };
  try {
    const workspaceId = await getWorkspaceId(request);
    if (!workspaceId) return { response: NextResponse.json({ error: "Workspace session is invalid or expired." }, { status: 401 }) };
    return { workspaceId };
  } catch {
    return { response: NextResponse.json({ error: "Workspace authorization failed." }, { status: 503 }) };
  }
}

function baseUrl(request: Request) {
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  try {
    const sql = getSql();
    const rows = await sql`select email, scope, connected_at from workspace_gmail_connections where workspace_id = ${auth.workspaceId} limit 1`;
    const row = rows[0];
    return NextResponse.json({ ok: true, connected: !!row, email: row?.email || null, scope: row?.scope || null, connectedAt: row?.connected_at || null });
  } catch {
    return NextResponse.json({ error: "Could not read Gmail connection status." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await authorize(request);
  if ("response" in auth) return auth.response;
  const settings = config();
  if (!settings) return NextResponse.json({ error: "Gmail connection needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and a base64 32-byte GOOGLE_TOKEN_ENCRYPTION_KEY in the LeadHut AI hosting environment." }, { status: 503 });
  try {
    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    const sql = getSql();
    await sql`delete from gmail_oauth_states where expires_at < now()`;
    await sql`insert into gmail_oauth_states (state_hash, workspace_id, expires_at) values (${stateHash}, ${auth.workspaceId}, now() + interval '10 minutes')`;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || baseUrl(request) + "/api/gmail/callback";
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", settings.clientId);
    url.searchParams.set("redirect_uri", redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scopes.join(" "));
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("state", state);
    const response = NextResponse.json({ ok: true, authorizationUrl: url.toString() });
    response.cookies.set("leadhut_gmail_oauth_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gmail/callback", maxAge: 600 });
    return response;
  } catch {
    return NextResponse.json({ error: "Could not start Google authorization." }, { status: 503 });
  }
}


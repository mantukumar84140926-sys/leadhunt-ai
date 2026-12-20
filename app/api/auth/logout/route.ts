import { NextResponse } from "next/server";
import { getSql } from "@/lib/db";
import { hashSessionToken, readCookie, SESSION_COOKIE } from "@/lib/account-auth";
import { isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  const token = readCookie(request, SESSION_COOKIE);
  if (token) {
    try { await getSql()`delete from workspace_sessions where token_hash=${hashSessionToken(token)} and user_id is not null`; } catch {}
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}

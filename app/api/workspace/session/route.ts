import { NextResponse } from "next/server";
import { readCookie, SESSION_COOKIE, getWorkspaceForSessionToken } from "@/lib/account-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = readCookie(request, SESSION_COOKIE);
    const session = await getWorkspaceForSessionToken(token);
    if (!session) return NextResponse.json({ authenticated: false }, { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } });
    return NextResponse.json({ authenticated: true, email: session.email, workspaceId: session.workspaceId }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Could not verify your session." }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}

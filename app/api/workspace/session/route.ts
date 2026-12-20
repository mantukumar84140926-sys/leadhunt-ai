import { NextResponse } from "next/server";
import { readCookie, SESSION_COOKIE, getWorkspaceForSessionToken } from "@/lib/account-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = readCookie(request, SESSION_COOKIE);
    const session = await getWorkspaceForSessionToken(token);
    if (!session) return NextResponse.json({ authenticated: false }, { status: 401 });
    return NextResponse.json({ authenticated: true, email: session.email, workspaceId: session.workspaceId });
  } catch {
    return NextResponse.json({ error: "Could not verify your session." }, { status: 503 });
  }
}

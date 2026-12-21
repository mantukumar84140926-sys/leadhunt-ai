import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = await getToken({ req: request as never, secret: process.env.NEXTAUTH_SECRET });
    const workspaceId = typeof token?.workspaceId === "string" ? token.workspaceId : "";
    if (!token?.email || !workspaceId) return NextResponse.json({ authenticated: false }, { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } });
    return NextResponse.json({ authenticated: true, email: token.email, workspaceId }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "Could not verify your session." }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}

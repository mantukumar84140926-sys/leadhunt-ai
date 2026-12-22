import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { getWorkspaceId } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const token = await getToken({ req: request as never, secret: process.env.NEXTAUTH_SECRET });
    const workspaceId = await getWorkspaceId(request);
    if (typeof token?.email !== "string" || !workspaceId) {
      return NextResponse.json({ authenticated: false }, { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    return NextResponse.json(
      { authenticated: true, email: token.email },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json({ error: "Could not verify your session." }, { status: 503, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}

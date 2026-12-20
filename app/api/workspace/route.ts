import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/workspace-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  return NextResponse.json({ error: "Anonymous workspaces are no longer available. Please create a free account or sign in." }, { status: 410 });
}

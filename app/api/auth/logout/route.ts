import { NextResponse } from "next/server";
import { isSameOrigin } from "@/lib/workspace-auth";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  return NextResponse.json({ error: "Use the secure Google session sign-out endpoint." }, { status: 410 });
}

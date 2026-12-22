import { NextResponse } from "next/server";
export async function POST() {
  return NextResponse.json({ error: "Password signup is disabled. Continue with Google." }, { status: 410 });
}

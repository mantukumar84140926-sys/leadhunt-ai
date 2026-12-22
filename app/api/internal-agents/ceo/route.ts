import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isWorkspaceMember } from "@/lib/workspace-auth";
import { executeCeoOrchestrator } from "@/lib/internal-agent-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store, max-age=0" };

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email?.trim().toLowerCase() || "";
    const ownerEmail = process.env.LEADHUT_ADMIN_EMAIL?.trim().toLowerCase() || "";
    const workspaceId = session?.user && "workspaceId" in session.user && typeof session.user.workspaceId === "string"
      ? session.user.workspaceId
      : "";

    if (!email || !workspaceId) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401, headers: noStore });
    }
    if (!ownerEmail || email !== ownerEmail) {
      return NextResponse.json({ error: "Owner access required." }, { status: 403, headers: noStore });
    }
    if (!(await isWorkspaceMember(email, workspaceId))) {
      return NextResponse.json({ error: "Workspace membership is invalid." }, { status: 403, headers: noStore });
    }

    const report = await executeCeoOrchestrator(workspaceId);
    return NextResponse.json({ ok: true, report }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "Could not generate the operations report." }, { status: 503, headers: noStore });
  }
}

import { getToken } from "next-auth/jwt";
import { getSql } from "@/lib/db";

export async function isWorkspaceMember(email: string, workspaceId: string): Promise<boolean> {
  if (!email || !workspaceId || !(process.env.LEADHUT_DATABASE_URL || process.env.DATABASE_URL)) return false;
  const sql = getSql();
  const rows = await sql`
    select 1
    from public.workspace_users
    where workspace_id = ${workspaceId}::uuid
      and lower(email) = ${email.trim().toLowerCase()}
    limit 1
  `;
  return rows.length > 0;
}

export async function getWorkspaceId(request: Request): Promise<string | null> {
  const token = await getToken({ req: request as never, secret: process.env.NEXTAUTH_SECRET });
  const email = typeof token?.email === "string" ? token.email : "";
  const workspaceId = typeof token?.workspaceId === "string" ? token.workspaceId : "";
  if (!email || !workspaceId) return null;
  return await isWorkspaceMember(email, workspaceId) ? workspaceId : null;
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

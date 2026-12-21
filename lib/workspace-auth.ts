import { getToken } from "next-auth/jwt";

export async function getWorkspaceId(request: Request): Promise<string | null> {
  const token = await getToken({ req: request as never, secret: process.env.NEXTAUTH_SECRET });
  return typeof token?.workspaceId === "string" ? token.workspaceId : null;
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { hashSessionToken, readCookie, SESSION_COOKIE } from "@/lib/account-auth";

export async function getWorkspaceId(request: Request): Promise<string | null> {
  const authorization = request.headers.get("authorization") || "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const token = /^[A-Za-z0-9_-]{40,60}$/.test(bearer) ? bearer : readCookie(request, SESSION_COOKIE);
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const sql = getSql();
  const tokenHash = hashSessionToken(token);
  const rows = await sql`select workspace_id from workspace_sessions where token_hash = ${tokenHash} and expires_at > now() and user_id is not null limit 1`;
  return typeof rows[0]?.workspace_id === "string" ? rows[0].workspace_id : null;
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

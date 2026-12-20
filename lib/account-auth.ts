import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { getSql } from "@/lib/db";

const scrypt = promisify(scryptCallback);
export const SESSION_COOKIE = "leadhut_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

export function createSessionToken() { return randomBytes(32).toString("base64url"); }
export function hashSessionToken(token: string) { return createHash("sha256").update(token).digest("hex"); }

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64) as Buffer;
  return "scrypt$" + salt + "$" + derived.toString("hex");
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, salt, expectedHex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !/^[a-f0-9]{128}$/i.test(expectedHex || "")) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = await scrypt(password, salt, expected.length) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function readCookie(request: Request, name: string) {
  const pair = (request.headers.get("cookie") || "").split(";").map(part => part.trim()).find(part => part.startsWith(name + "="));
  if (!pair) return "";
  try { return decodeURIComponent(pair.slice(name.length + 1)); } catch { return ""; }
}

export async function getWorkspaceForSessionToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const sql = getSql();
  const rows = await sql`select s.workspace_id, u.email from workspace_sessions s join workspace_users u on u.id=s.user_id where s.token_hash=${hashSessionToken(token)} and s.expires_at > now() limit 1`;
  if (typeof rows[0]?.workspace_id !== "string") return null;
  return { workspaceId: rows[0].workspace_id as string, email: rows[0].email as string };
}

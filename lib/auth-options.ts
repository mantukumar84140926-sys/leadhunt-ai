import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { getSql } from "@/lib/db";
import { randomBytes } from "node:crypto";

async function ensureWorkspace(email: string) {
  const sql = getSql();
  const existing = await sql`select workspace_id from workspace_users where lower(email)=${email} limit 1`;
  if (typeof existing[0]?.workspace_id === "string") return existing[0].workspace_id;
  const displayName = email.split("@")[0].slice(0, 60) + "'s LeadHut workspace";
  // OAuth-only users receive an unusable random credential value; no password is collected or stored.
  const unusablePasswordHash = "google-oauth$" + randomBytes(32).toString("hex");
  const rows = await sql`with w as (insert into workspaces (name) values (${displayName}) returning id), u as (insert into workspace_users (workspace_id,email,password_hash) select id,${email},${unusablePasswordHash} from w on conflict do nothing returning workspace_id) select workspace_id from u`;
  if (typeof rows[0]?.workspace_id === "string") return rows[0].workspace_id;
  const retry = await sql`select workspace_id from workspace_users where lower(email)=${email} limit 1`;
  if (typeof retry[0]?.workspace_id !== "string") throw new Error("Could not initialize the user's workspace.");
  return retry[0].workspace_id;
}

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      authorization: { params: { scope: "openid email profile", prompt: "select_account" } },
    }),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return false;
      const googleProfile = profile as { email_verified?: boolean } | undefined;
      return Boolean(user.email && googleProfile?.email_verified === true);
    },
    async jwt({ token, user }) {
      if (user?.email) token.workspaceId = await ensureWorkspace(user.email.trim().toLowerCase());
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as typeof session.user & { workspaceId?: string }).workspaceId =
          typeof token.workspaceId === "string" ? token.workspaceId : undefined;
      }
      return session;
    },
  },
};

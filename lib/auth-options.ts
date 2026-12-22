import type { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { getSql } from "@/lib/db";
import { randomBytes } from "node:crypto";

async function ensureWorkspace(email: string) {
  const sql = getSql();
  const normalizedEmail = email.trim().toLowerCase();
  const displayName = normalizedEmail.split("@")[0].slice(0, 60) + "'s LeadHut workspace";
  // Serialize first-time workspace creation for the same verified Google email.
  // This avoids orphan workspaces if two OAuth callbacks arrive concurrently.
  const rows = await sql`
    with email_lock as (
      select pg_advisory_xact_lock(hashtextextended(${normalizedEmail}, 0))
    ),
    existing as (
      select wu.workspace_id
      from public.workspace_users wu, email_lock
      where lower(wu.email) = ${normalizedEmail}
      limit 1
    ),
    new_workspace as (
      insert into public.workspaces (name)
      select ${displayName}
      from email_lock
      where not exists (select 1 from existing)
      returning id
    ),
    new_user as (
      insert into public.workspace_users (workspace_id, email, password_hash)
      select id, ${normalizedEmail}, ${"google-oauth$" + randomBytes(32).toString("hex")}
      from new_workspace
      on conflict do nothing
      returning workspace_id
    )
    select workspace_id from existing
    union all
    select workspace_id from new_user
    limit 1
  `;
  if (typeof rows[0]?.workspace_id !== "string") {
    throw new Error("Could not initialize the user's workspace.");
  }
  return rows[0].workspace_id;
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
      if (user?.email) {
        try {
          token.workspaceId = await ensureWorkspace(user.email);
        } catch (error) {
          // Keep logs useful without exposing the user's email, OAuth tokens, or SQL values.
          const diagnosticSql = getSql();
          const [dbInfo] = await diagnosticSql`
            select current_database() as database_name,
              current_schema() as schema_name,
              current_setting('search_path') as search_path,
              (to_regclass('public.workspace_users') is not null) as has_workspace_users,
              (to_regclass('public.workspaces') is not null) as has_workspaces
          `;
          const err = error as { name?: string; code?: string };
          console.error("[auth] workspace initialization failed", {
            errorName: err?.name ?? "UnknownError",
            errorCode: err?.code ?? "unknown",
            database: dbInfo?.database_name,
            schema: dbInfo?.schema_name,
            searchPath: dbInfo?.search_path,
            hasWorkspaceUsers: dbInfo?.has_workspace_users,
            hasWorkspaces: dbInfo?.has_workspaces,
          });
          throw error;
        }
      }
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

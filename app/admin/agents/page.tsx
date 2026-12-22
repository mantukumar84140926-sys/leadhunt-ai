import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getWorkspaceForSessionToken, SESSION_COOKIE } from "@/lib/account-auth";
import AdminAgentsClient from "./admin-agents-client";

export const dynamic = "force-dynamic";

export default async function AdminAgentsPage() {
  const jar = await cookies();
  const session = await getWorkspaceForSessionToken(jar.get(SESSION_COOKIE)?.value || "");
  const ownerEmail = process.env.LEADHUT_ADMIN_EMAIL?.trim().toLowerCase();
  if (!session) redirect("/login");
  if (!ownerEmail || session.email.toLowerCase() !== ownerEmail) redirect("/dashboard");
  return <AdminAgentsClient />;
}
